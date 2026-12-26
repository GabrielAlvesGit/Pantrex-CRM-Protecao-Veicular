import type {
  CodigoDeErro,
  EntradaDaCotacao,
  ResultadoForaDaTabela,
  ResultadoOk,
  TipoDeVeiculo,
} from "./tipos";
import type { OrigemDoPedido } from "./origem";

// ------------------------------------------------------------------ pipelines
/** RF30. Aberta: a conversa segue. Ganha e perdida encerram; a perdida guarda o motivo. */
export type TipoDeEtapa = "aberta" | "ganha" | "perdida";

export const TIPOS_DE_ETAPA: Record<TipoDeEtapa, string> = { aberta: "Aberta", ganha: "Ganha", perdida: "Perdida" };

export interface Etapa {
  id: string;
  pipeline_id: string;
  nome: string;
  tipo: TipoDeEtapa;
  ordem: number;
}

export interface Pipeline {
  id: string;
  nome: string;
  ordem: number;
  arquivada: boolean;
  /** RF32: para onde a negociação vai sozinha ao gerar a cotação e ao enviar a proposta */
  etapa_ao_cotar: string | null;
  etapa_ao_enviar: string | null;
  /** RF44: gerar o Pix leva para esta etapa, e levar o card para ela gera o Pix */
  etapa_ao_cobrar: string | null;
  /** RF44 e RF45: para onde vai quando o pagamento chega */
  etapa_ao_pagar: string | null;
  /** RF45: onde nasce o caso quando uma mensalidade vence. Só uma pipeline tem */
  etapa_ao_vencer: string | null;
  /** Na ordem do funil */
  etapas: Etapa[];
}

export const pipelinesAtivas = (pipelines: Pipeline[]) => pipelines.filter((p) => !p.arquivada);

export function acharEtapa(pipelines: Pipeline[], id: string): { pipeline: Pipeline; etapa: Etapa } | null {
  for (const pipeline of pipelines) {
    const etapa = pipeline.etapas.find((e) => e.id === id);
    if (etapa) return { pipeline, etapa };
  }
  return null;
}

/** As etapas de um tipo, em todas as pipelines (inclusive as arquivadas, que ainda podem ter negociações) */
export const etapasDoTipo = (pipelines: Pipeline[], tipo: TipoDeEtapa) =>
  pipelines.flatMap((p) => p.etapas.filter((e) => e.tipo === tipo).map((e) => e.id));

/** Pipeline de venda é a que cota ou envia proposta: a etapa ganha dela é venda (as de reunião não são). */
export const ehDeVenda = (p: Pipeline) => p.etapa_ao_cotar !== null || p.etapa_ao_enviar !== null;

/** Etapas onde uma negociação pode começar: abertas, de pipelines ativas */
export const etapasDeEntrada = (pipelines: Pipeline[]) =>
  pipelinesAtivas(pipelines).map((p) => ({ ...p, etapas: p.etapas.filter((e) => e.tipo === "aberta") }));

/** O que o "Mover" mostra: as etapas de cada pipeline ativa, com a da negociação primeiro */
export interface GrupoDeEtapas {
  id: string;
  nome: string;
  /** pix: levar o card para esta etapa gera o Pix (RF44) */
  etapas: (Pick<Etapa, "id" | "nome" | "tipo"> & { pix?: true })[];
}

export function gruposParaMover(pipelines: Pipeline[], atual: string): GrupoDeEtapas[] {
  const ativas = pipelinesAtivas(pipelines);
  return [...ativas.filter((p) => p.id === atual), ...ativas.filter((p) => p.id !== atual)].map(({ id, nome, etapas, etapa_ao_cobrar }) => ({
    id,
    nome,
    etapas: etapas.map(({ id, nome, tipo }) => ({ id, nome, tipo, ...(id === etapa_ao_cobrar ? { pix: true as const } : {}) })),
  }));
}

/** A negociação ainda está antes da etapa de "proposta enviada" da pipeline dela */
export function antesDoEnvio(pipelines: Pipeline[], etapaId: string): boolean {
  const achada = acharEtapa(pipelines, etapaId);
  const envio = achada?.pipeline.etapas.find((e) => e.id === achada.pipeline.etapa_ao_enviar);
  return Boolean(achada && envio && achada.etapa.tipo === "aberta" && achada.etapa.ordem < envio.ordem);
}

// ------------------------------------------------------------------ negociação
export const TIPOS_DE_VEICULO: Record<TipoDeVeiculo, string> = { carro: "Carro", moto: "Moto", caminhao: "Caminhão" };

export interface Negociacao {
  id: string;
  /** O número do pedido, que o cliente vê */
  numero: number;
  vendedor_id: string;
  pipeline_id: string;
  etapa_id: string;
  /** Quando entrou na etapa atual */
  etapa_desde: string;
  motivo_perda: string | null;
  /** Por qual formulário o cliente chegou, se chegou por um */
  formulario_id: string | null;
  /** RF43: de onde veio, copiado da conversa do site. Nulo no cadastro pelo painel */
  origem: OrigemDoPedido | null;
  /** RF44: o cliente no Asaas, onde fica o CPF. O CRM não guarda o CPF */
  asaas_cliente: string | null;
  /** RF45: num caso de inadimplência, a venda de onde ele veio */
  venda_id: string | null;
  /** RF47: a conta do cliente que fez o pedido pela conversa do site, se ele criou uma */
  conta_id: string | null;
  cliente_nome: string;
  cliente_celular: string;
  cliente_email: string | null;
  placa: string | null;
  /** RF33: o veículo é opcional, mas vem inteiro (tipo, marca, modelo e valor juntos) */
  tipo: TipoDeVeiculo | null;
  marca: string | null;
  modelo: string | null;
  ano_modelo: number | null;
  valor_fipe_centavos: number | null;
  uf: string | null;
  criado_em: string;
  atualizado_em: string;
}

/** Com veículo e estado: dá para cotar */
export type NegociacaoCotavel = Negociacao & {
  tipo: TipoDeVeiculo;
  marca: string;
  modelo: string;
  valor_fipe_centavos: number;
  uf: string;
};

export const podeCotar = <T extends Negociacao>(n: T): n is T & NegociacaoCotavel =>
  n.tipo !== null && n.marca !== null && n.modelo !== null && n.valor_fipe_centavos !== null && n.uf !== null;

export const nomeDoVeiculo = (n: Pick<Negociacao, "marca" | "modelo">) => (n.marca && n.modelo ? `${n.marca} ${n.modelo}` : "Sem veículo");

/** O que o vendedor decide na cotação. O veículo vem da negociação, e o preço, da tabela. */
export interface Ajustes {
  data: string;
  base: string;
  plano: string | null;
  adicionais: Record<string, string[]>;
  adesoes: Record<string, number>;
  cupom_pct: number | null;
}

/** RF56. O que o cliente escolhe quando monta o plano pela área dele. O resto vem da proposta, no servidor. */
export type EscolhaDoCliente = Pick<Ajustes, "plano" | "adicionais">;

interface ComNome {
  id: string;
  nome: string;
}

/** R26: tudo o que a cotação precisa para ser lida no futuro, mesmo que o cadastro mude. */
export interface Retrato {
  versao: 1;
  vendedor: { nome: string; whatsapp: string };
  base: ComNome;
  cliente: { nome: string };
  veiculo: Pick<NegociacaoCotavel, "tipo" | "marca" | "modelo" | "ano_modelo" | "placa" | "valor_fipe_centavos" | "uf">;
  entrada: EntradaDaCotacao;
  regional: ComNome;
  tabela: ComNome;
  categoria: ComNome | null;
  resultado: ResultadoOk | ResultadoForaDaTabela;
}

export interface Cotacao {
  id: string;
  numero: number;
  token: string;
  negociacao_id: string;
  criado_em: string;
  status: "ok" | "fora_da_tabela";
  data: string;
  valida_ate: string | null;
  mensalidade_centavos: number | null;
  retrato: Retrato;
}

export const MENSAGEM_DE_ERRO: Record<CodigoDeErro, string> = {
  entrada_invalida: "Confira a data, o valor FIPE, o cupom e a adesão: algum deles não é válido.",
  base_inexistente: "Essa base não existe mais. Escolha outra base.",
  uf_sem_regional: "Nenhuma regional atende esse estado. O administrador pode incluí-lo em Configuração, Regionais.",
  uf_obrigatoria: "Escolha o estado onde o veículo circula.",
  regional_fora_da_base: "A sua base não atende o estado desse veículo. Escolha outra base ou fale com o administrador.",
  sem_tabela_vigente: "Não há tabela de preços valendo nessa data para o estado do veículo. Escolha outra data.",
  sem_plano_na_faixa: "Nenhum plano tem preço para esse valor FIPE. Fale com o administrador.",
  plano_indisponivel: "O plano escolhido não está disponível para esse veículo. Escolha outro.",
  adicionais_conflitantes: "Esses adicionais não podem ir juntos no mesmo plano. Desmarque um deles.",
};

export function explicarForaDaTabela(
  r: Pick<ResultadoForaDaTabela, "motivo" | "teto_centavos" | "cobre_desde">,
  categoria: string | null,
  emReais: (centavos: number) => string,
): string {
  const tipo = categoria ? `na categoria ${categoria}` : "nessa categoria";
  switch (r.motivo) {
    case "nao_coberto":
      return "Não há plano para esse veículo. Se você digitou o modelo à mão, confira se está escrito como na tabela FIPE.";
    case "ano_nao_coberto":
      return `Esse veículo é mais antigo do que a gente cobre. Para essa marca, a cobertura começa no ano ${r.cobre_desde}.`;
    case "sem_faixa":
      return `Ainda não há preço para veículos ${tipo}.`;
    case "acima_do_teto":
      return `O valor FIPE passa do limite de ${emReais(r.teto_centavos ?? 0)} ${tipo}.`;
  }
}

/** O motivo de não haver plano, dito para o cliente: sem o nome da categoria, que é coisa da tabela */
function porQueFicouFora(r: Pick<ResultadoForaDaTabela, "motivo" | "teto_centavos" | "cobre_desde">, emReais: (centavos: number) => string): string {
  switch (r.motivo) {
    case "nao_coberto":
      return "esse modelo não está na nossa tabela de preços";
    case "ano_nao_coberto":
      return `para essa marca, a nossa cobertura começa no ano ${r.cobre_desde}`;
    case "sem_faixa":
      return "ainda não temos preço para esse tipo de veículo";
    case "acima_do_teto":
      return `o valor FIPE dele passa do limite de ${emReais(r.teto_centavos ?? 0)} que a gente cobre`;
  }
}

/** A mensagem do vendedor no WhatsApp quando o veículo fica fora da tabela, com o pedido para conferir os dados */
export function foraDaTabelaParaOCliente(
  r: Pick<ResultadoForaDaTabela, "motivo" | "teto_centavos" | "cobre_desde">,
  quem: { cliente: string; vendedor: string; veiculo: string },
  emReais: (centavos: number) => string,
): string {
  return [
    `Olá, ${quem.cliente.trim().split(/\s+/)[0]}! Aqui é ${quem.vendedor}, da Pantrex.`,
    `Conferi a cotação do ${quem.veiculo} e, por enquanto, não consigo fazer a proteção: ${porQueFicouFora(r, emReais)}.`,
    "Se algum dado estiver diferente do documento do veículo, como o modelo, a versão ou o ano, me conta aqui que eu refaço a cotação.",
  ].join("\n\n");
}
