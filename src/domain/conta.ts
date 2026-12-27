import { reembolsoDaVenda, seloDoPagamento, valeAteSeCancelar, type CobrancaNoCard, type FormaDePagamento, type QuemCancelou, type Reembolso } from "./cobranca";
import { celularBr } from "@/lib/formato";
import type { Leitura } from "./conversa";
import type { ResultadoOk, TipoDeVeiculo } from "./tipos";

// ------------------------------------------------------------------ a senha (RF47)
/** Senhas que qualquer um tenta primeiro. A lista é curta de propósito: pega o óbvio, sem irritar. */
const OBVIAS = new Set(["12345678", "123456789", "1234567890", "87654321", "senha123", "senha1234", "password", "password1", "qwerty123", "abcd1234", "pantrex123", "mudar123"]);

/**
 * A senha da conta do cliente: de 8 a 72 bytes, que é o que o Supabase Auth aceita guardar.
 * Não tira os espaços: o que a pessoa digitou é a senha. A tela e o servidor usam a mesma regra.
 */
export function lerSenha(texto: string): Leitura {
  if (!texto.trim()) return { erro: "Crie uma senha com pelo menos 8 caracteres." };
  if ([...texto].length < 8) return { erro: "Use pelo menos 8 caracteres." };
  if (new TextEncoder().encode(texto).length > 72) return { erro: "Use até 72 caracteres." };
  if (/^(.)\1+$/u.test(texto) || OBVIAS.has(texto.toLowerCase())) return { erro: "Essa senha é fácil de adivinhar. Misture letras e números." };
  return { valor: texto };
}

// ------------------------------------------------------------------ a área do cliente (RF47)
/**
 * Para onde o login leva quando o link pede: as conversas de um pedido, um atendimento, o pagamento
 * de uma cobrança (RF57) ou a área com o aviso do pagamento que acabou de cair, e nada mais
 */
const DESTINOS =
  /^\/conta(?:\?pago=[1-9]\d{0,14}|\/(?:pedidos\/[1-9]\d{0,14}\/(?:atendimentos(?:\?assunto=[a-z_]{1,30})?|pagar\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})|atendimentos\/[1-9]\d{0,14}))$/;

/**
 * RF51. A proposta leva quem tem área à conversa com o consultor, passando pelo login. Só um endereço
 * da própria área serve: qualquer outro é ignorado, e o login abre a área no começo.
 */
export function destinoDaArea(para: unknown): string | null {
  return typeof para === "string" && DESTINOS.test(para) ? para : null;
}

/** RF57. Onde o cliente paga uma cobrança na Pantrex, no Pix ou no cartão, sem ir para o Asaas */
export const caminhoDoPagamento = (numero: number, cobranca: string) => `/conta/pedidos/${numero}/pagar/${cobranca}`;

/** RF57. A área do cliente com o aviso do pagamento que caiu com a proposta ou a cobrança aberta */
export const areaDepoisDePagar = (numero: number) => `/conta?pago=${numero}`;

export type TipoDaEtapa = "aberta" | "ganha" | "perdida";

/** Uma cobrança como a área do cliente recebe: sem os dados do Pix. Paga-se na Pantrex (RF57) */
export interface CobrancaDoCliente extends CobrancaNoCard {
  id: string;
  forma: FormaDePagamento;
  plano_nome: string | null;
  mensalidade_centavos: number | null;
  /** RF48: do cartão, só a bandeira e os 4 últimos números */
  cartao_bandeira: string | null;
  cartao_final: string | null;
  /** O comprovante do Asaas, só nas pagas */
  comprovante: string | null;
  /** O cliente contestou o pagamento no banco do cartão */
  contestada_em: string | null;
}

/** A mensalidade programada, como a área do cliente recebe */
export interface AssinaturaDoCliente {
  plano: string | null;
  plano_nome: string;
  valor_centavos: number;
  primeiro_vencimento: string;
  forma: FormaDePagamento;
  /** O Asaas cobra o cartão sozinho todo mês */
  automatica: boolean;
  cartao_bandeira: string | null;
  cartao_final: string | null;
  cancelada_em: string | null;
  quem_cancelou: QuemCancelou | null;
  vale_ate: string | null;
  /** O que voltou para ele no cancelamento em até 7 dias */
  reembolso_centavos: number | null;
  /** A troca pedida, que vale quando a primeira mensalidade no valor novo for paga */
  troca_plano: string | null;
  troca_plano_nome: string | null;
  troca_valor_centavos: number | null;
}

/** Um pedido na área do cliente: o que é dele, sem o histórico nem as anotações da equipe */
export interface PedidoDoCliente {
  id: string;
  numero: number;
  criado_em: string;
  tipo: TipoDeVeiculo | null;
  marca: string | null;
  modelo: string | null;
  ano_modelo: number | null;
  uf: string | null;
  etapa_tipo: TipoDaEtapa;
  /** O primeiro nome de quem atende */
  vendedor: string;
  whatsapp: string | null;
  /** A cotação mais recente */
  cotacao: { token: string; valida_ate: string | null; status: string } | null;
  cobrancas: CobrancaDoCliente[];
  assinatura: AssinaturaDoCliente | null;
}

export type SituacaoDoPedido =
  | { tipo: "em_analise" }
  /** A última cotação não achou plano para o veículo: o consultor confere os dados com o cliente */
  | { tipo: "fora_da_tabela" }
  | { tipo: "proposta_pronta"; ate: string }
  | { tipo: "proposta_vencida" }
  | { tipo: "pix_vencido" }
  | { tipo: "aguardando"; vencimento: string }
  | { tipo: "em_conferencia" }
  | {
      tipo: "ativa";
      plano: string | null;
      desde: string | null;
      proxima: CobrancaDoCliente | null;
      /** Como a mensalidade é paga, quando já está programada */
      forma: FormaDePagamento | null;
      automatica: boolean;
    }
  /** cobranca: a mensalidade em aberto mais antiga, a primeira a pagar */
  | { tipo: "em_aberto"; dias: number; total_centavos: number; quantas: number; cobranca: string | null; forma: FormaDePagamento }
  | { tipo: "cancelada"; plano: string; vale_ate: string; vigente: boolean }
  | { tipo: "encerrado" };

/**
 * Em que pé está o pedido, do ponto de vista do cliente, e o que ele pode fazer. Usa o mesmo selo
 * do card do funil (seloDoPagamento): o cliente e o vendedor nunca veem situações diferentes.
 * Mensalidade em aberto vem antes de tudo; depois, o que o dinheiro diz; por fim, a proposta.
 */
export function situacaoDoPedido(
  pedido: Pick<PedidoDoCliente, "etapa_tipo" | "cotacao" | "cobrancas"> & { assinatura?: AssinaturaDoCliente | null },
  hoje: string,
): SituacaoDoPedido {
  const { cobrancas, cotacao, assinatura } = pedido;
  // RF49: cancelada, vale até o último dia pago, e mais nada se cobra
  if (assinatura?.cancelada_em && assinatura.vale_ate) {
    return { tipo: "cancelada", plano: assinatura.plano_nome, vale_ate: assinatura.vale_ate, vigente: assinatura.vale_ate >= hoje };
  }
  const selo = seloDoPagamento(cobrancas, hoje);
  const maisAntiga = (lista: CobrancaDoCliente[]) => lista.reduce<CobrancaDoCliente | null>((a, b) => (!a || b.vencimento < a.vencimento ? b : a), null);
  const daMensalidade = { forma: assinatura?.forma ?? null, automatica: assinatura?.automatica ?? false };

  if (selo?.tipo === "atrasado") {
    const vencida = maisAntiga(cobrancas.filter((c) => c.tipo === "mensalidade" && c.status === "vencida"));
    return {
      tipo: "em_aberto",
      dias: selo.dias,
      total_centavos: selo.total_centavos,
      quantas: selo.quantas,
      cobranca: vencida?.id ?? null,
      forma: vencida?.forma ?? "pix",
    };
  }
  if (selo?.tipo === "pago" || (pedido.etapa_tipo === "ganha" && selo?.tipo !== "conferir")) {
    const paga = cobrancas.filter((c) => c.tipo === "primeira" && c.status === "paga" && !c.conferir).sort((a, b) => (a.paga_em ?? "").localeCompare(b.paga_em ?? ""))[0];
    // Depois de uma troca de plano (RF50), vale o plano da mensalidade
    return {
      tipo: "ativa",
      plano: assinatura?.plano_nome ?? paga?.plano_nome ?? null,
      desde: selo?.tipo === "pago" ? selo.em : null,
      proxima: proximaMensalidade(cobrancas),
      ...daMensalidade,
    };
  }
  if (selo?.tipo === "conferir") return { tipo: "em_conferencia" };
  if (pedido.etapa_tipo === "perdida") return { tipo: "encerrado" };
  if (selo?.tipo === "aguardando") return { tipo: "aguardando", vencimento: selo.vencimento };
  if (cotacao?.status === "fora_da_tabela") return { tipo: "fora_da_tabela" };
  if (!cotacao || cotacao.status !== "ok" || !cotacao.valida_ate) return { tipo: "em_analise" };
  if (cotacao.valida_ate < hoje) return { tipo: "proposta_vencida" };
  if (selo?.tipo === "vencido") return { tipo: "pix_vencido" };
  return { tipo: "proposta_pronta", ate: cotacao.valida_ate };
}

/**
 * RF56. O cliente monta o plano pela área dele, como o consultor faz na cotação, antes de qualquer
 * dinheiro: com a proposta pronta ou vencida, com o Pix vencido ou esperando o pagamento. Depois que a
 * proteção começa, a troca de plano é pela página do pedido (RF50).
 */
export const podeMontarPlano = (s: SituacaoDoPedido) =>
  s.tipo === "proposta_pronta" || s.tipo === "proposta_vencida" || s.tipo === "pix_vencido" || s.tipo === "aguardando";

/** Como o veículo aparece no pedido: "Chevrolet Onix, 2022", ou nada quando o consultor completa */
export function veiculoDoPedido(p: Pick<PedidoDoCliente, "marca" | "modelo" | "ano_modelo">): string | null {
  if (!p.marca || !p.modelo) return null;
  return p.ano_modelo ? `${p.marca} ${p.modelo}, ${p.ano_modelo}` : `${p.marca} ${p.modelo}`;
}

/**
 * RF47 (26/12). Se o cliente mexe no veículo pela área dele: corrige, quando a cotação saiu fora da
 * tabela, ou informa, quando o pedido chegou sem veículo. Só numa etapa aberta e antes de qualquer
 * dinheiro: sem mensalidade e só com cobranças canceladas. O banco confere de novo, com as mesmas
 * regras (corrigir_veiculo_do_cliente).
 */
export function correcaoDoVeiculo(
  pedido: Pick<PedidoDoCliente, "etapa_tipo" | "marca" | "cotacao" | "cobrancas" | "assinatura">,
): "corrigir" | "informar" | null {
  if (pedido.etapa_tipo !== "aberta" || pedido.assinatura || pedido.cobrancas.some((c) => c.status !== "cancelada")) return null;
  // Com proposta, ou com o veículo esperando a cotação do consultor, o resto é com ele
  if (pedido.cotacao?.status !== "fora_da_tabela" && (pedido.cotacao || pedido.marca)) return null;
  return pedido.marca ? "corrigir" : "informar";
}

type VeiculoGravado = Pick<PedidoDoCliente, "marca" | "modelo" | "ano_modelo">;

/** O que o banco grava no histórico quando o cliente mexe no veículo. "de" é null quando ele informou. */
export interface VeiculoNoHistorico {
  quem: "cliente";
  acao: "veiculo";
  de: VeiculoGravado | null;
  para: VeiculoGravado;
}

const ehVeiculo = (v: unknown): v is VeiculoGravado =>
  typeof v === "object" && v !== null && typeof (v as VeiculoGravado).marca === "string" && typeof (v as VeiculoGravado).modelo === "string";

/** Lê o detalhe do evento "editada". Null: foi a edição pelo painel, que não tem detalhe, ou outra coisa. */
export function lerVeiculoDoHistorico(detalhe: string | null): VeiculoNoHistorico | null {
  if (!detalhe) return null;
  try {
    const lido: unknown = JSON.parse(detalhe);
    if (typeof lido !== "object" || lido === null) return null;
    const v = lido as VeiculoNoHistorico;
    if (v.quem !== "cliente" || v.acao !== "veiculo" || !ehVeiculo(v.para) || (v.de !== null && !ehVeiculo(v.de))) return null;
    return v;
  } catch {
    return null;
  }
}

/** A frase do histórico do vendedor */
export function contarVeiculo(v: VeiculoNoHistorico): string {
  const para = veiculoDoPedido(v.para);
  const de = v.de && veiculoDoPedido(v.de);
  return de ? `O cliente corrigiu o veículo pela área do cliente: de ${de} para ${para}` : `O cliente informou o veículo pela área do cliente: ${para}`;
}

// ------------------------------------------------------------------ os dados da conta (RF58)
export type DadoDaConta = "nome" | "celular" | "email";

/** O evento "editada" que o banco grava quando o cliente muda os próprios dados pela área */
export interface DadosNoHistorico {
  quem: "cliente";
  acao: "dados";
  /** Como estava no pedido: o e-mail pode não existir */
  de: Partial<Record<DadoDaConta, string | null>>;
  para: Partial<Record<DadoDaConta, string>>;
}

const DADOS: { campo: DadoDaConta; nome: string }[] = [
  { campo: "nome", nome: "nome" },
  { campo: "celular", nome: "celular" },
  { campo: "email", nome: "e-mail" },
];

/** Lê o detalhe do evento "editada". Null: foi outra edição */
export function lerDadosDoHistorico(detalhe: string | null): DadosNoHistorico | null {
  if (!detalhe) return null;
  try {
    const lido: unknown = JSON.parse(detalhe);
    if (typeof lido !== "object" || lido === null) return null;
    const d = lido as DadosNoHistorico;
    if (d.quem !== "cliente" || d.acao !== "dados" || typeof d.de !== "object" || d.de === null || typeof d.para !== "object" || d.para === null) return null;
    const mudou = DADOS.filter(({ campo }) => typeof d.para[campo] === "string");
    if (!mudou.length || mudou.some(({ campo }) => d.de[campo] !== null && typeof d.de[campo] !== "string")) return null;
    return d;
  } catch {
    return null;
  }
}

/** A frase do histórico do vendedor: cada dado que mudou, de quê para quê */
export function contarDados(d: DadosNoHistorico): string {
  const mostrar = (campo: DadoDaConta, valor: string) => (campo === "celular" ? celularBr(valor) : valor);
  const partes = DADOS.flatMap(({ campo, nome }) => {
    const para = d.para[campo];
    if (typeof para !== "string") return [];
    const de = d.de[campo];
    return [de ? `${nome} de ${mostrar(campo, de)} para ${mostrar(campo, para)}` : `${nome} ${mostrar(campo, para)}, que o pedido não tinha`];
  });
  return `O cliente atualizou os dados pela área do cliente: ${partes.join("; ")}`;
}

// ------------------------------------------------------------------ a página do pedido (RF48 a RF50)
/**
 * O histórico de pagamentos que o cliente vê, do vencimento mais novo ao mais antigo. Da adesão,
 * fica a paga; sem ela, só a tentativa mais recente em aberto: as que ele trocou por outra (outro
 * plano ou outra forma) não interessam a ele.
 */
export function pagamentosDoCliente(cobrancas: CobrancaDoCliente[]): CobrancaDoCliente[] {
  const primeiras = cobrancas.filter((c) => c.tipo === "primeira");
  const pagas = primeiras.filter((c) => c.status === "paga" || c.status === "estornada");
  const daVenda = pagas.length
    ? pagas
    : primeiras.filter((c) => c.status === "pendente" || c.status === "vencida").sort((a, b) => b.criada_em.localeCompare(a.criada_em)).slice(0, 1);
  return [...daVenda, ...cobrancas.filter((c) => c.tipo === "mensalidade")].sort(
    (a, b) => b.vencimento.localeCompare(a.vencimento) || b.criada_em.localeCompare(a.criada_em),
  );
}

/** A próxima mensalidade que espera pagamento, se o Asaas já criou */
export function proximaMensalidade(cobrancas: CobrancaDoCliente[]): CobrancaDoCliente | null {
  return cobrancas
    .filter((c) => c.tipo === "mensalidade" && c.status === "pendente")
    .reduce<CobrancaDoCliente | null>((a, b) => (!a || b.vencimento < a.vencimento ? b : a), null);
}

/** Até quando a proteção vale se o cliente cancelar hoje, pela mesma conta do servidor */
export function valeAteSeCancelarHoje(pedido: Pick<PedidoDoCliente, "assinatura" | "cobrancas">, hoje: string): string | null {
  const a = pedido.assinatura;
  if (!a || a.cancelada_em) return null;
  return valeAteSeCancelar(a.primeiro_vencimento, pedido.cobrancas, hoje);
}

/**
 * RF49. O que volta para o cliente se ele cancelar hoje, pela mesma regra do servidor: o pagamento
 * que fechou a venda, em até 7 dias. Null: nada volta.
 */
export function reembolsoSeCancelarHoje(pedido: Pick<PedidoDoCliente, "assinatura" | "cobrancas">, hoje: string): Reembolso | null {
  if (!pedido.assinatura || pedido.assinatura.cancelada_em) return null;
  return reembolsoDaVenda(pedido.cobrancas, hoje);
}

/** Um plano da proposta mais recente, na troca. Os valores saem do servidor; a tela só mostra. */
export interface PlanoParaTrocar {
  plano: string;
  nome: string;
  mensalidade_centavos: number;
  /** O plano que o cliente tem hoje, com o valor que já paga: não há o que trocar */
  atual: boolean;
  /** O mesmo plano de hoje, mas com o valor da proposta nova */
  seu: boolean;
  /** A troca que ele já pediu: vale quando a primeira mensalidade no valor novo for paga */
  pedido: boolean;
}

/** Os planos da proposta mais recente, para trocar, com o mesmo valor que o servidor cobra (primeiraCobranca) */
export function planosParaTrocar(
  resultado: Pick<ResultadoOk, "planos">,
  hoje: Pick<AssinaturaDoCliente, "plano" | "plano_nome" | "valor_centavos" | "troca_plano" | "troca_valor_centavos">,
): PlanoParaTrocar[] {
  return resultado.planos.map((p) => {
    // Assinatura antiga, de antes de guardar o plano: vale o nome
    const seu = hoje.plano ? p.plano === hoje.plano : p.nome === hoje.plano_nome;
    const atual = seu && p.mensalidade_final_centavos === hoje.valor_centavos;
    const pedido = hoje.troca_valor_centavos !== null && p.plano === hoje.troca_plano && p.mensalidade_final_centavos === hoje.troca_valor_centavos;
    return { plano: p.plano, nome: p.nome, mensalidade_centavos: p.mensalidade_final_centavos, atual, seu: seu && !atual, pedido };
  });
}
