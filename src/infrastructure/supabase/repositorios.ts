import "server-only";
import { cache } from "react";
import type { FontesDePreco, GravadorDeCotacao } from "@/application/cotacao";
import type { Resposta as RespostaDaConversa } from "@/application/conversa";
import type { DadosDaNegociacao } from "@/application/negociacao";
import type { CobrancaNoCard } from "@/domain/cobranca";
import type { ConversasDoDia, EtapaDaConversa } from "@/domain/conversa";
import { normalizar } from "@/domain/motor/basico";
import { ehDeVenda, etapasDoTipo, type Cotacao, type Negociacao, type Pipeline } from "@/domain/negociacao";
import type { ConversasDaCampanha, ConversasDoCanal, Origem } from "@/domain/origem";
import type { FilaDoRodizio } from "@/domain/rodizio";
import type { Configuracao, MarcaDaLista } from "@/domain/tipos";
import { clienteDaSessao, clienteSecreto } from "./clientes";

interface Resposta<T> {
  data: T | null;
  error: { message: string; code?: string } | null;
}

/** Guarda o código do Postgres, para a tela explicar o que houve. */
export class ErroDoBanco extends Error {
  constructor(public codigo: string, public mensagemDoBanco: string) {
    super(`banco: ${codigo} ${mensagemDoBanco}`);
  }

  /** P0001 é a regra do banco explicando o que houve, já em português para quem usa */
  get explicacao(): string | null {
    return this.codigo === "P0001" ? this.mensagemDoBanco : null;
  }
}

export function dados<T>({ data, error }: Resposta<T>): T {
  if (error) throw new ErroDoBanco(error.code ?? "", error.message);
  return data as T;
}

export async function lerConfiguracao(): Promise<Configuracao> {
  const banco = await clienteDaSessao();
  return dados(await banco.rpc("ler_configuracao"));
}

async function veiculosDaMarca(banco: Awaited<ReturnType<typeof clienteDaSessao>> | ReturnType<typeof clienteSecreto>, marca: string) {
  return dados<MarcaDaLista[]>(
    await banco
      .from("veiculo_marcas")
      .select("lista, categoria:categoria_id, marca, ano_minimo, familias, versoes")
      .eq("marca_normalizada", normalizar(marca))
      .returns<MarcaDaLista[]>(),
  );
}

export const fontesDePreco: FontesDePreco = {
  lerConfiguracao,
  lerVeiculosDaMarca: async (marca) => veiculosDaMarca(await clienteDaSessao(), marca),
};

/** RF41: a conversa do site cota sem ninguém logado. Só o servidor usa, depois de receber o pedido. */
export const fontesDoServidor: FontesDePreco = {
  lerConfiguracao: async () => dados(await clienteSecreto().rpc("ler_configuracao")),
  lerVeiculosDaMarca: (marca) => veiculosDaMarca(clienteSecreto(), marca),
};

export const gravadorDeCotacao: GravadorDeCotacao = {
  async gravar(p) {
    const linhas = dados<{ id: string; numero: number; token: string }[]>(
      await clienteSecreto().rpc("gravar_cotacao", { p }),
    );
    if (!linhas[0]) throw new Error("banco: a cotação não foi gravada");
    return linhas[0];
  },
};

/** Nomes de marca conhecidos, para sugerir na digitação à mão. */
export async function lerNomesDeMarcas(): Promise<string[]> {
  const banco = await clienteDaSessao();
  const linhas = dados(await banco.from("veiculo_marcas").select("marca"));
  return [...new Set(linhas.map((l) => l.marca as string))].sort((a, b) => a.localeCompare(b));
}

// --------------------------------------------------------------- pipelines
/** Todas, inclusive as arquivadas (as negociações delas ainda aparecem no histórico). Uma leitura por página. */
export const lerPipelines = cache(async (): Promise<Pipeline[]> => {
  const banco = await clienteDaSessao();
  return dados(
    await banco
      .from("pipelines")
      // Há várias ligações entre as tabelas (as etapas e as marcas automáticas): esta é a das etapas
      .select(
        "id, nome, ordem, arquivada, etapa_ao_cotar, etapa_ao_enviar, etapa_ao_cobrar, etapa_ao_pagar, etapa_ao_vencer, etapas!etapas_pipeline_id_fkey(id, pipeline_id, nome, tipo, ordem)",
      )
      .order("ordem")
      .order("criada_em")
      .order("ordem", { referencedTable: "etapas" })
      .returns<Pipeline[]>(),
  );
});

export async function salvarPipeline(p: unknown): Promise<string> {
  const banco = await clienteDaSessao();
  return dados(await banco.rpc("salvar_pipeline", { p }));
}

export async function moverPipeline(pipeline: string, paraCima: boolean) {
  const banco = await clienteDaSessao();
  dados(await banco.rpc("mover_pipeline", { pipeline, para_cima: paraCima }));
}

// ------------------------------------------------------------- negociações
export type NegociacaoNaLista = Negociacao & {
  vendedor: { nome: string } | null;
  /** plano_nome: o plano escolhido na cotação, calculado pelo banco a partir do retrato */
  cotacoes: (Pick<Cotacao, "id" | "numero" | "token" | "status" | "valida_ate" | "mensalidade_centavos"> & { plano_nome: string | null })[];
  /** RF44 e RF48: os Pix da venda e as cobranças dela que venceram ou foram contestadas no cartão */
  pix: CobrancaNoCard[];
  /** RF45 e RF48: num caso de inadimplência, as cobranças vencidas ou contestadas que entraram nele */
  atrasadas: CobrancaNoCard[];
};

const NO_CARD = "tipo, status, conferir, vencimento, valor_centavos, paga_em, criada_em, contestada_em";
const COM_RESUMO =
  "*, vendedor:perfis(nome), cotacoes(id, numero, token, status, valida_ate, mensalidade_centavos, plano_nome), " +
  `pix:cobrancas!cobrancas_negociacao_id_fkey(${NO_CARD}), atrasadas:cobrancas!cobrancas_caso_id_fkey(${NO_CARD})`;

/** As mais recentes das etapas pedidas (ids). Sem etapa, nenhuma. */
export async function listarNegociacoes(etapas: string[], limite: number): Promise<NegociacaoNaLista[]> {
  if (!etapas.length) return [];
  const banco = await clienteDaSessao();
  return dados(
    await banco
      .from("negociacoes")
      .select(COM_RESUMO)
      .in("etapa_id", etapas)
      .order("atualizado_em", { ascending: false })
      .order("numero", { referencedTable: "cotacoes", ascending: false })
      // A venda pode ter anos de mensalidades: no card, só o Pix, as vencidas e as contestadas contam
      .or("tipo.eq.primeira,status.eq.vencida,contestada_em.not.is.null", { referencedTable: "pix" })
      .order("criada_em", { referencedTable: "pix", ascending: false })
      .limit(20, { referencedTable: "pix" })
      .or("status.eq.vencida,contestada_em.not.is.null", { referencedTable: "atrasadas" })
      .limit(20, { referencedTable: "atrasadas" })
      .limit(limite)
      .returns<NegociacaoNaLista[]>(),
  );
}

export async function lerNegociacao(id: string): Promise<(Negociacao & { vendedor: { nome: string } | null }) | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const banco = await clienteDaSessao();
  return dados(await banco.from("negociacoes").select("*, vendedor:perfis(nome)").eq("id", id).maybeSingle());
}

export async function lerCotacoesDaNegociacao(id: string): Promise<Cotacao[]> {
  const banco = await clienteDaSessao();
  return dados(
    await banco.from("cotacoes").select("*").eq("negociacao_id", id).order("numero", { ascending: false }).returns<Cotacao[]>(),
  );
}

export async function salvarNegociacao(p: DadosDaNegociacao): Promise<string> {
  const banco = await clienteDaSessao();
  return dados(await banco.rpc("salvar_negociacao", { p }));
}

/** A etapa pode ser de outra pipeline: a negociação vai junto (RF31). */
export async function moverNegociacao(negociacao: string, etapa: string, motivo?: string) {
  const banco = await clienteDaSessao();
  dados(await banco.rpc("mover_negociacao", { negociacao, etapa, motivo }));
}

export async function registrarEnvio(cotacao: string, meio: "whatsapp" | "link") {
  const banco = await clienteDaSessao();
  dados(await banco.rpc("registrar_envio", { cotacao, meio }));
}

/** RF47. Escreve no histórico que alguém da equipe pediu o link de nova senha e devolve a conta do cliente */
export async function registrarLinkDeSenha(negociacao: string): Promise<string> {
  const banco = await clienteDaSessao();
  return dados(await banco.rpc("registrar_link_de_senha", { p_negociacao: negociacao }));
}

export interface Evento {
  id: number;
  tipo: "criada" | "editada" | "cotacao" | "envio" | "etapa" | "pipeline" | "visualizacao" | "pagamento" | "conta" | "atendimento";
  detalhe: string | null;
  /** Null: foi o sistema, o cliente pela proposta ou o aviso do Asaas */
  autor_id: string | null;
  criado_em: string;
  cotacao: { numero: number } | null;
}

export async function lerEventos(negociacao: string): Promise<Evento[]> {
  const banco = await clienteDaSessao();
  return dados(
    await banco
      .from("negociacao_eventos")
      .select("id, tipo, detalhe, autor_id, criado_em, cotacao:cotacoes(numero)")
      .eq("negociacao_id", negociacao)
      .order("id", { ascending: false })
      .limit(50)
      .returns<Evento[]>(),
  );
}

export type CotacaoNoHistorico = Cotacao & {
  negociacao: Pick<Negociacao, "id" | "cliente_nome" | "placa"> & { vendedor: { nome: string } | null };
};

export const COTACOES_POR_PAGINA = 20;

async function lerEnviadasDesde(desde: string): Promise<string[]> {
  const banco = await clienteDaSessao();
  const eventos = dados<{ cotacao_id: string }[]>(
    await banco.from("negociacao_eventos").select("cotacao_id").eq("tipo", "envio").gte("criado_em", desde).order("id", { ascending: false }).limit(1000),
  );
  return [...new Set(eventos.map((e) => e.cotacao_id))];
}

export async function buscarCotacoes({ busca, pagina, enviadasDesde }: { busca: string; pagina: number; enviadasDesde: string | null }) {
  const banco = await clienteDaSessao();
  let consulta = banco
    .from("cotacoes")
    .select("*, negociacao:negociacoes!inner(id, cliente_nome, placa, vendedor:perfis(nome))", { count: "exact" })
    .order("numero", { ascending: false })
    .range((pagina - 1) * COTACOES_POR_PAGINA, pagina * COTACOES_POR_PAGINA - 1);

  if (enviadasDesde) consulta = consulta.in("id", await lerEnviadasDesde(enviadasDesde));

  const termo = busca.trim();
  if (/^\d{1,9}$/.test(termo)) {
    consulta = consulta.eq("numero", Number(termo));
  } else if (termo) {
    // Tira o que tem significado no filtro do PostgREST e no LIKE
    const seguro = termo.replace(/[%_,()"'\\*]/g, " ").trim();
    const placa = termo.toUpperCase().replace(/[^A-Z0-9]/g, "");
    consulta = consulta.or(`cliente_nome.ilike."%${seguro}%",placa.eq."${placa}"`, { referencedTable: "negociacao" });
  }
  const { data, error, count } = await consulta.returns<CotacaoNoHistorico[]>();
  // Página além do fim não é falha
  if (error && error.code !== "PGRST103") throw new ErroDoBanco(error.code, error.message);
  return { itens: data ?? [], total: count ?? 0 };
}

/**
 * RF16. "Enviada" é a cotação com envio no histórico. Venda é a negociação que está numa etapa ganha
 * de uma pipeline de venda e entrou nela no período (etapa_desde).
 */
/** RF55. A fila do rodízio dos formulários, só para o administrador: o banco recusa os outros */
export async function lerFilaDoRodizio(): Promise<FilaDoRodizio> {
  const banco = await clienteDaSessao();
  return dados(await banco.rpc("fila_do_rodizio"));
}

export async function lerNumerosDoInicio(desde: string, pipelines: Pipeline[]) {
  const banco = await clienteDaSessao();
  const abertas = etapasDoTipo(pipelines, "aberta");
  const ganhas = etapasDoTipo(pipelines.filter(ehDeVenda), "ganha");
  const contar = async (etapas: string[], desdeQuando?: string) => {
    if (!etapas.length) return 0;
    let consulta = banco.from("negociacoes").select("*", { count: "exact", head: true }).in("etapa_id", etapas);
    if (desdeQuando) consulta = consulta.gte("etapa_desde", desdeQuando);
    const { count, error } = await consulta;
    if (error) throw new ErroDoBanco(error.code, error.message);
    return count ?? 0;
  };
  const [abertasAgora, vendas, enviadas] = await Promise.all([contar(abertas), contar(ganhas, desde), lerEnviadasDesde(desde)]);
  return { abertas: abertasAgora, vendas, enviadas: enviadas.length };
}

// ------------------------------------------------------- proposta pública
/** Lê pelo link, sem login. Quem mostra escolhe os campos: nunca repasse o objeto inteiro ao navegador. */
export async function lerCotacaoPeloToken(token: string): Promise<Cotacao | null> {
  if (!/^[\w-]{22,64}$/.test(token)) return null;
  return dados(
    await clienteSecreto().from("cotacoes").select("*").eq("token", token).eq("status", "ok").maybeSingle<Cotacao>(),
  );
}

/** Uma visualização por hora basta para o vendedor saber que o cliente abriu. */
export async function registrarVisualizacao(cotacao: Pick<Cotacao, "id" | "negociacao_id">) {
  const banco = clienteSecreto();
  const umaHoraAtras = new Date(Date.now() - 3_600_000).toISOString();
  const { count } = await banco
    .from("negociacao_eventos")
    .select("*", { count: "exact", head: true })
    .eq("cotacao_id", cotacao.id)
    .eq("tipo", "visualizacao")
    .gte("criado_em", umaHoraAtras);
  if (count) return;
  await banco.from("negociacao_eventos").insert({ negociacao_id: cotacao.negociacao_id, cotacao_id: cotacao.id, tipo: "visualizacao" });
}

/** Quantas negociações há em cada etapa pedida. Uma contagem por etapa: são poucas por pipeline. */
export async function contarNasEtapas(etapas: string[]): Promise<Record<string, number>> {
  const banco = await clienteDaSessao();
  const contagens = await Promise.all(
    etapas.map(async (etapa) => {
      const { count, error } = await banco.from("negociacoes").select("id", { count: "exact", head: true }).eq("etapa_id", etapa);
      if (error) throw new ErroDoBanco(error.code ?? "", error.message);
      return [etapa, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(contagens);
}

// ------------------------------------------------------------- formulários
export interface Formulario {
  id: string;
  endereco: string;
  nome: string;
  titulo: string;
  texto: string;
  pipeline_id: string;
  etapa_id: string;
  vendedor_id: string | null;
  base_id: string | null;
  pede_veiculo: boolean;
  ativo: boolean;
  criado_em: string;
}

export async function listarFormularios(): Promise<Formulario[]> {
  const banco = await clienteDaSessao();
  return dados(await banco.from("formularios").select("*").order("criado_em").returns<Formulario[]>());
}

/** RF34. O administrador grava direto: a política da tabela só deixa ele. */
export async function salvarFormulario({ id, ...f }: Omit<Formulario, "id" | "criado_em"> & { id: string | null }): Promise<void> {
  const banco = await clienteDaSessao();
  if (id) dados(await banco.from("formularios").update(f).eq("id", id).select("id").single());
  else dados(await banco.from("formularios").insert(f).select("id").single());
}

export async function mudarFormularioAtivo(id: string, ativo: boolean) {
  const banco = await clienteDaSessao();
  dados(await banco.from("formularios").update({ ativo }).eq("id", id).select("id").single());
}

/** Quantos pedidos chegaram por formulário */
export async function contarPedidos(formularios: string[]): Promise<Record<string, number>> {
  const banco = await clienteDaSessao();
  const contagens = await Promise.all(
    formularios.map(async (f) => {
      const { count, error } = await banco.from("negociacoes").select("id", { count: "exact", head: true }).eq("formulario_id", f);
      if (error) throw new ErroDoBanco(error.code ?? "", error.message);
      return [f, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(contagens);
}

export interface FormularioPublico {
  endereco: string;
  titulo: string;
  texto: string;
  pede_veiculo: boolean;
}

/**
 * RF35. O que a página pública mostra, sem login: por isso lê com a chave do servidor e devolve só
 * o texto. Desligado, de pipeline arquivada ou numa etapa que não recebe: null, como se não existisse.
 */
export async function lerFormularioPublico(endereco: string): Promise<FormularioPublico | null> {
  const { data, error } = await clienteSecreto()
    .from("formularios")
    .select("endereco, titulo, texto, pede_veiculo, pipeline:pipelines!formularios_pipeline_id_fkey(arquivada), etapa:etapas!etapa_da_pipeline(tipo)")
    .eq("endereco", endereco)
    .eq("ativo", true)
    .maybeSingle<FormularioPublico & { pipeline: { arquivada: boolean } | null; etapa: { tipo: string } | null }>();
  if (error) throw new ErroDoBanco(error.code ?? "", error.message);
  if (!data || data.pipeline?.arquivada !== false || data.etapa?.tipo !== "aberta") return null;
  return { endereco: data.endereco, titulo: data.titulo, texto: data.texto, pede_veiculo: data.pede_veiculo };
}

export interface PedidoRecebido {
  numero: number;
  /** O primeiro nome de quem vai atender */
  vendedor: string;
  whatsapp: string | null;
  /** Só para o servidor gerar a cotação: nunca vai para a tela */
  negociacao: Negociacao;
  autor: { id: string; nome: string; whatsapp: string; base_id: string };
}

/**
 * P0002: o formulário saiu do ar ou não há vendedor para receber. P0003: a conversa já foi enviada
 * ou ficou aberta mais de um dia. P0004: sem o de acordo, ou rápido demais para uma pessoa.
 */
export async function receberFormulario(p: Record<string, unknown>): Promise<PedidoRecebido> {
  return dados(await clienteSecreto().rpc("receber_formulario", { p }));
}

// ------------------------------------------------------------ conversa do site (RF41 e RF42)
/** P0002: o formulário não está recebendo pedidos. A origem (RF43) já vem lida e classificada pelo domínio */
export async function iniciarConversa(endereco: string, origem: Origem | null): Promise<string> {
  return dados<string>(await clienteSecreto().rpc("iniciar_conversa", { p_endereco: endereco, p_origem: origem }));
}

/** P0003: a conversa acabou. 22023: resposta fora da ordem das perguntas. */
export async function registrarEtapa(r: RespostaDaConversa): Promise<void> {
  const { conversa, pergunta, ...dadosDaResposta } = r;
  dados(await clienteSecreto().rpc("registrar_etapa", { p: { conversa, etapa: pergunta, ...dadosDaResposta } }));
}

export interface ConversaParada {
  id: string;
  cliente_nome: string;
  cliente_celular: string | null;
  etapa: EtapaDaConversa;
  atualizada_em: string;
}

export interface FunilDasConversas {
  /** Hoje no calendário de São Paulo, "aaaa-mm-dd": o último dia do período */
  hoje: string;
  por_etapa: Partial<Record<EtapaDaConversa, number>>;
  /** Só os dias com conversa, do mais antigo ao mais novo */
  por_dia: ConversasDoDia[];
  /** RF43: todos os canais do período, do que mais trouxe conversas ao que menos trouxe */
  por_canal: ConversasDoCanal[];
  /** RF43: as 50 fontes e campanhas que mais trouxeram conversas */
  por_campanha: ConversasDaCampanha[];
  sem_veiculo: number;
  pararam_total: number;
  /** As 50 mais recentes */
  pararam: ConversaParada[];
}

/** Com o cliente da sessão: o banco recusa (42501) quem não é administrador */
export async function lerFunilDasConversas(formulario: string, dias: number): Promise<FunilDasConversas> {
  const banco = await clienteDaSessao();
  return dados(await banco.rpc("funil_das_conversas", { p_formulario: formulario, p_dias: dias }));
}
