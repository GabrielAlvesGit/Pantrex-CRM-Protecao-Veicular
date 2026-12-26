import { hojeEmSaoPaulo } from "@/lib/formato";
import { somarDias } from "./motor/basico";
import type { ResultadoOk } from "./tipos";

// ------------------------------------------------------------------ cobranças (RF44 e RF45)
/** primeira: a adesão e a 1ª mensalidade, da cotação. mensalidade: as que o Asaas cria todo mês. */
export type TipoDeCobranca = "primeira" | "mensalidade";

export type SituacaoDaCobranca = "pendente" | "paga" | "vencida" | "cancelada" | "estornada";

/**
 * RF48 e RF57. No cartão, o cliente digita os dados na Pantrex, e o servidor manda direto ao Asaas:
 * o cartão não é gravado em lugar nenhum. Do cartão, ficam só a bandeira e os 4 últimos números
 */
export type FormaDePagamento = "pix" | "cartao";

export const FORMAS_DE_PAGAMENTO: readonly FormaDePagamento[] = ["pix", "cartao"];

/**
 * Por que um pagamento do Pix da venda não fechou a venda sozinho. dobro: outro Pix já tinha
 * fechado. cancelado: o Pix tinha saído do Asaas. antigo: havia uma proposta mais nova.
 * fora_da_validade: pago depois da validade da proposta. O vendedor aceita ou devolve.
 */
export type MotivoParaConferir = "dobro" | "cancelado" | "antigo" | "fora_da_validade";

export interface Cobranca {
  id: string;
  negociacao_id: string;
  /** RF45: o caso de inadimplência em que a mensalidade vencida entrou */
  caso_id: string | null;
  tipo: TipoDeCobranca;
  forma: FormaDePagamento;
  cotacao_id: string | null;
  plano: string | null;
  plano_nome: string | null;
  /** Na primeira: a mensalidade que o Asaas passa a cobrar depois do pagamento */
  mensalidade_centavos: number | null;
  asaas_id: string;
  valor_centavos: number;
  vencimento: string;
  status: SituacaoDaCobranca;
  /** Pago, mas a venda não fechou sozinha: o vendedor confere. Null: nada a conferir. */
  conferir: MotivoParaConferir | null;
  pix_copia_e_cola: string | null;
  /** O QR Code em PNG, em base64, como o Asaas manda */
  pix_imagem: string | null;
  /** A página de pagamento do Asaas. Fica só no banco: o cliente paga na Pantrex (RF57) */
  link: string | null;
  /** Do cartão, só a bandeira (VISA) e os 4 últimos números: "Visa final 2220" */
  cartao_bandeira: string | null;
  cartao_final: string | null;
  /** O comprovante do Asaas, quando a cobrança é paga */
  comprovante: string | null;
  /**
   * O cliente pediu ao banco do cartão para desfazer o pagamento (RF48). Continua marcado se o banco
   * der razão ao cliente e o dinheiro voltar; sai se der razão à Pantrex. Null: nenhuma contestação.
   */
  contestada_em: string | null;
  /**
   * Na mensalidade paga com um valor diferente do esperado, fora da troca pedida: o que ela devia
   * ter. Aí valor_centavos é o que foi pago, e a equipe confere a diferença. Null: pago o esperado.
   */
  valor_esperado_centavos: number | null;
  /** RF52: a equipe combinou a diferença com o cliente. Aí a mensalidade deixa de ser pendência do caso */
  diferenca_acertada_em: string | null;
  paga_em: string | null;
  criada_em: string;
}

/** A mensalidade programada no Asaas depois do primeiro pagamento */
export interface Assinatura {
  negociacao_id: string;
  asaas_id: string;
  /** O plano e a cotação de onde vem o valor. Null nas programadas antes da troca de plano */
  plano: string | null;
  cotacao_id: string | null;
  plano_nome: string;
  valor_centavos: number;
  primeiro_vencimento: string;
  forma: FormaDePagamento;
  cartao_bandeira: string | null;
  cartao_final: string | null;
  /** O Asaas cobra o cartão sozinho todo mês. false: cada mensalidade chega com o link */
  automatica: boolean;
  cancelada_em: string | null;
  quem_cancelou: QuemCancelou | null;
  cancelada_por: string | null;
  motivo_do_cancelamento: MotivoDoCancelamento | null;
  detalhe_do_cancelamento: string | null;
  /** O último dia que a proteção cobre, depois do cancelamento */
  vale_ate: string | null;
  /** RF49: o que voltou para o cliente, no cancelamento em até 7 dias do pagamento */
  reembolso_centavos: number | null;
  /**
   * RF50: a troca pedida, que vale quando a primeira mensalidade no valor novo for paga. Até lá, vale
   * o plano de hoje. Null: nenhuma troca pedida.
   */
  troca_plano: string | null;
  troca_plano_nome: string | null;
  troca_valor_centavos: number | null;
  troca_cotacao_id: string | null;
  troca_pedida_em: string | null;
  troca_quem: QuemCancelou | null;
  troca_autor: string | null;
  criada_em: string;
}

// ------------------------------------------------------------------ o cartão (RF48)
const BANDEIRAS: Record<string, string> = {
  VISA: "Visa",
  MASTERCARD: "Mastercard",
  ELO: "Elo",
  AMEX: "American Express",
  DINERS: "Diners",
  DISCOVER: "Discover",
  HIPERCARD: "Hipercard",
  JCB: "JCB",
};

/** "Visa final 2220", sem o "Cartão" na frente. Vazio quando o Asaas não contou qual. */
function qualCartao(bandeira: string | null, final: string | null): string {
  const marca = bandeira && bandeira !== "UNKNOWN" ? (BANDEIRAS[bandeira] ?? bandeira.charAt(0) + bandeira.slice(1).toLowerCase()) : null;
  return [marca, final ? `final ${final}` : null].filter(Boolean).join(" ");
}

/** "Cartão Visa final 2220", ou só "Cartão" quando o Asaas não contou qual */
export function nomeDoCartao(bandeira: string | null, final: string | null): string {
  const qual = qualCartao(bandeira, final);
  return qual ? `Cartão ${qual}` : "Cartão";
}

/** Como a cobrança foi ou vai ser paga, do jeito que a tela mostra: "Pix" ou "Cartão Visa final 2220" */
export function nomeDaForma(c: Pick<Cobranca, "forma" | "cartao_bandeira" | "cartao_final">): string {
  return c.forma === "cartao" ? nomeDoCartao(c.cartao_bandeira, c.cartao_final) : "Pix";
}

/** O mesmo, no meio da frase: "pago no Pix", "pago no cartão Visa final 2220" */
export function noMeioDaFrase(c: Pick<Cobranca, "forma" | "cartao_bandeira" | "cartao_final">): string {
  if (c.forma !== "cartao") return "no Pix";
  const qual = qualCartao(c.cartao_bandeira, c.cartao_final);
  return qual ? `no cartão ${qual}` : "no cartão";
}

// ------------------------------------------------------------------ o cancelamento (RF49)
export type QuemCancelou = "cliente" | "equipe";

export const MOTIVOS_DO_CANCELAMENTO = {
  preco: "Ficou caro",
  vendeu: "Vendi o veículo",
  outra_protecao: "Contratei outra proteção ou um seguro",
  nao_usa: "Não uso mais o veículo",
  atendimento: "Não gostei do atendimento",
  inadimplencia: "Mensalidades em aberto",
  outro: "Outro motivo",
} as const;

export type MotivoDoCancelamento = keyof typeof MOTIVOS_DO_CANCELAMENTO;

/** Os motivos que cada um escolhe. Só a equipe cancela por mensalidade em aberto. */
export function motivosDoCancelamento(quem: QuemCancelou): MotivoDoCancelamento[] {
  const todos = Object.keys(MOTIVOS_DO_CANCELAMENTO) as MotivoDoCancelamento[];
  return quem === "cliente" ? todos.filter((m) => m !== "inadimplencia") : todos;
}

export const ehMotivoDoCancelamento = (m: unknown): m is MotivoDoCancelamento =>
  typeof m === "string" && Object.hasOwn(MOTIVOS_DO_CANCELAMENTO, m);

/** O detalhe que a pessoa escreveu: sem espaços nas pontas, até 500 caracteres */
export const DETALHE_DO_CANCELAMENTO = 500;

/**
 * Até quando a proteção vale se for cancelada hoje, sem dinheiro devolvido: a adesão e a 1ª
 * mensalidade cobrem até a véspera do primeiro vencimento da assinatura; cada mensalidade paga, até
 * a véspera do vencimento do mês seguinte. O pagamento contestado no cartão não conta, porque o
 * dinheiro pode voltar para o cliente; sem nada pago que valha, acaba hoje. É a mesma conta do banco
 * (cancelar_protecao), que grava a data de verdade.
 */
export function valeAteSeCancelar(
  primeiroVencimento: string,
  cobrancas: Pick<Cobranca, "tipo" | "status" | "conferir" | "contestada_em" | "vencimento">[],
  hoje: string,
): string {
  const valem = cobrancas.filter((c) => c.status === "paga" && !c.contestada_em);
  const fins = valem.filter((c) => c.tipo === "mensalidade").map((c) => somarDias(mesQueVem(c.vencimento), -1));
  if (valem.some((c) => c.tipo === "primeira" && !c.conferir)) fins.push(somarDias(primeiroVencimento, -1));
  return fins.length ? fins.reduce((maior, d) => (d > maior ? d : maior)) : hoje;
}

/**
 * A contestação no cartão encurta a proteção cancelada hoje: sem ela, valeria até mais tarde. Se o
 * banco do cartão der razão à Pantrex, o banco estende a data até o fim do que o pagamento cobre.
 */
export function contestacaoEncurta(
  primeiroVencimento: string,
  cobrancas: Pick<Cobranca, "tipo" | "status" | "conferir" | "contestada_em" | "vencimento">[],
  hoje: string,
): boolean {
  const semContestacao = cobrancas.map((c) => ({ ...c, contestada_em: null }));
  return valeAteSeCancelar(primeiroVencimento, semContestacao, hoje) > valeAteSeCancelar(primeiroVencimento, cobrancas, hoje);
}

/**
 * Até a primeira mensalidade chegar do Asaas, a tela diz quando ela vence. Depois, a lista mostra cada
 * mensalidade com a data dela: paga adiantada, a primeira já não "vence em".
 */
export const primeiraAindaPorVir = (primeiroVencimento: string, cobrancas: Pick<Cobranca, "tipo" | "vencimento">[], hoje: string) =>
  primeiroVencimento >= hoje && !cobrancas.some((c) => c.tipo === "mensalidade" && c.vencimento >= primeiroVencimento);

/**
 * RF50. A mensalidade vencida que já tem o valor da troca pedida: pagá-la põe o plano novo em vigor,
 * e até lá a troca não muda nem sai. A mesma regra do banco (sem_vencida_na_troca).
 */
export function vencidaNaTroca<T extends Pick<Cobranca, "tipo" | "status" | "valor_centavos" | "plano_nome">>(
  a: Pick<Assinatura, "troca_valor_centavos" | "troca_plano_nome">,
  cobrancas: T[],
): T | null {
  if (a.troca_valor_centavos === null) return null;
  return (
    cobrancas.find(
      (c) => c.tipo === "mensalidade" && c.status === "vencida" && c.valor_centavos === a.troca_valor_centavos && c.plano_nome === a.troca_plano_nome,
    ) ?? null
  );
}

/**
 * RF50. A mensalidade vencida mais antiga. Com ela em aberto, a troca nova espera o pagamento dela:
 * o Asaas pode mudar o valor da vencida junto com as pendentes, e o cliente pagaria um mês do plano
 * de hoje pelo preço do outro. Desistir da troca pedida continua valendo. A mesma regra do banco
 * (trocar_plano, PX007).
 */
export function mensalidadeVencida<T extends Pick<Cobranca, "tipo" | "status" | "vencimento">>(cobrancas: T[]): T | null {
  const vencidas = cobrancas.filter((c) => c.tipo === "mensalidade" && c.status === "vencida");
  return vencidas.sort((a, b) => a.vencimento.localeCompare(b.vencimento))[0] ?? null;
}

/** Cancelada em até 7 dias do primeiro pagamento, a proteção acaba no dia e o pagamento volta inteiro */
export const DIAS_DE_ARREPENDIMENTO = 7;

/** O pagamento que fechou a venda (a adesão e a 1ª mensalidade), como o reembolso precisa */
export type PagamentoDaVenda = Pick<Cobranca, "asaas_id" | "forma" | "valor_centavos" | "paga_em" | "status" | "contestada_em">;

/** O último dia para cancelar com o dinheiro de volta. Conta no calendário de São Paulo: pago em 25/12, vai até 01/01 */
export const ultimoDiaDoArrependimento = (pagaEm: string) => somarDias(hojeEmSaoPaulo(new Date(pagaEm)), DIAS_DE_ARREPENDIMENTO);

/**
 * RF49. O que volta para o cliente se ele cancelar hoje. Null: nada volta, e a proteção vale até o
 * último dia pago. Contestado no cartão, quem devolve é o banco do cartão. Já devolvido (uma
 * tentativa anterior caiu no meio, ou a equipe devolveu no Asaas), não sai de novo.
 */
export function reembolsoSeCancelar(
  pago: Pick<PagamentoDaVenda, "valor_centavos" | "paga_em" | "status" | "contestada_em"> | null | undefined,
  hoje: string,
): { valor_centavos: number; ja_devolvido: boolean } | null {
  if (!pago?.paga_em || pago.contestada_em) return null;
  if (pago.status === "estornada") return { valor_centavos: pago.valor_centavos, ja_devolvido: true };
  if (pago.status !== "paga" || hoje > ultimoDiaDoArrependimento(pago.paga_em)) return null;
  return { valor_centavos: pago.valor_centavos, ja_devolvido: false };
}

/** O que a tela do cancelamento conta: quanto volta, por onde e se já voltou */
export interface Reembolso {
  valor_centavos: number;
  forma: FormaDePagamento;
  /** Já devolvido antes: o cancelamento não devolve de novo, e a proteção acaba no dia */
  ja_devolvido: boolean;
}

/**
 * O pagamento que fechou a venda (a adesão e a 1ª mensalidade), sem nada a conferir: o pago que
 * vale hoje, o mais antigo; sem ele, o último já devolvido. Uma devolução antiga não esconde o
 * pagamento que vale. A tela e o servidor usam esta mesma regra.
 */
export function pagamentoQueFechou<T extends Pick<Cobranca, "tipo" | "status" | "conferir" | "paga_em">>(cobrancas: T[]): T | null {
  const da = (status: "paga" | "estornada") =>
    cobrancas
      .filter((c) => c.tipo === "primeira" && c.status === status && c.paga_em !== null && !c.conferir)
      .sort((a, b) => (a.paga_em ?? "").localeCompare(b.paga_em ?? ""));
  const devolvidos = da("estornada");
  return da("paga")[0] ?? devolvidos[devolvidos.length - 1] ?? null;
}

/** RF49. O reembolso se cancelar hoje, a partir das cobranças da venda e pela mesma regra do servidor */
export function reembolsoDaVenda(
  cobrancas: Pick<Cobranca, "tipo" | "status" | "conferir" | "paga_em" | "valor_centavos" | "forma" | "contestada_em">[],
  hoje: string,
): Reembolso | null {
  const pago = pagamentoQueFechou(cobrancas);
  const volta = reembolsoSeCancelar(pago, hoje);
  return volta && pago ? { ...volta, forma: pago.forma } : null;
}

/** O CPF só com os números, conferido pelos dois dígitos do fim. Null: não é um CPF. */
export function lerCpf(texto: string): string | null {
  const n = texto.replace(/\D/g, "");
  if (n.length !== 11 || /^(\d)\1{10}$/.test(n)) return null;
  const digito = (ate: number) => {
    let soma = 0;
    for (let i = 0; i < ate; i++) soma += Number(n[i]) * (ate + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  return digito(9) === Number(n[9]) && digito(10) === Number(n[10]) ? n : null;
}

export interface PrimeiraCobranca {
  plano: string;
  plano_nome: string;
  adesao_centavos: number;
  mensalidade_centavos: number;
  total_centavos: number;
}

/** A adesão e a 1ª mensalidade do plano, como estão no retrato da cotação. Null: o plano não está nela. */
export function primeiraCobranca(resultado: Pick<ResultadoOk, "planos">, plano: string): PrimeiraCobranca | null {
  const p = resultado.planos.find((x) => x.plano === plano);
  if (!p) return null;
  return {
    plano: p.plano,
    plano_nome: p.nome,
    adesao_centavos: p.adesao_final_centavos,
    mensalidade_centavos: p.mensalidade_final_centavos,
    total_centavos: p.adesao_final_centavos + p.mensalidade_final_centavos,
  };
}

// ------------------------------------------------------------------ o Pix pelo painel
/** Um plano da última cotação, com o que o Pix cobra. As contas chegam prontas do servidor. */
export interface PlanoParaCobrar extends PrimeiraCobranca {
  escolhido: boolean;
}

/** O que a janela "Cobrar pelo Pix" precisa saber antes de abrir */
export type PreparoDoPix =
  | {
      pronto: true;
      planos: PlanoParaCobrar[];
      /** O Asaas ainda não conhece o cliente: o vendedor informa o CPF */
      pedeCpf: boolean;
      /** Uma cobrança desta cotação já espera pagamento: o Pix do mesmo plano é reaproveitado; o cartão, cancelado */
      pendente: { plano: string; plano_nome: string; forma: FormaDePagamento; valor_centavos: number; vencimento: string } | null;
    }
  | { pronto: false; motivo: string };

export interface PixFeito {
  plano_nome: string;
  valor_centavos: number;
  vencimento: string;
  copia_e_cola: string | null;
  /** O WhatsApp do cliente com a mensagem pronta e o link da proposta, onde o Pix aparece */
  whatsapp: string;
  /** false: o Pix pendente do mesmo plano foi reaproveitado */
  novo: boolean;
  /** O Pix saiu, mas a negociação não mudou de etapa */
  aviso?: string;
}

/** O Pix vence em 2 dias, sem passar da validade da proposta: o preço só vale até lá. */
export function vencimentoDoPix(hoje: string, validaAte: string): string {
  const emDoisDias = somarDias(hoje, 2);
  return validaAte < emDoisDias ? validaAte : emDoisDias;
}

/** O mesmo dia no mês seguinte. Sem esse dia (31 de janeiro), o último do mês (28 de fevereiro). */
export function mesQueVem(data: string): string {
  const [ano, mes, dia] = data.split("-").map(Number) as [number, number, number];
  const [a, m] = mes === 12 ? [ano + 1, 1] : [ano, mes + 1];
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${a}-${String(m).padStart(2, "0")}-${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
}

/** O Asaas recebe o valor em reais, com duas casas. Montado pelos dígitos, sem conta com quebrado. */
export function reaisParaOAsaas(centavos: number): number {
  if (!Number.isSafeInteger(centavos) || centavos <= 0) throw new RangeError(`valor inválido para o Asaas: ${centavos}`);
  const digitos = String(centavos).padStart(3, "0");
  return Number(`${digitos.slice(0, -2)}.${digitos.slice(-2)}`);
}

export const diasDeAtraso = (vencimento: string, hoje: string) =>
  Math.max(0, Math.round((Date.parse(hoje) - Date.parse(vencimento)) / 86_400_000));

// ------------------------------------------------------------------ o selo do card
export type SeloDoPagamento =
  | { tipo: "aguardando"; vencimento: string }
  | { tipo: "pago"; em: string }
  | { tipo: "conferir" }
  | { tipo: "vencido" }
  | { tipo: "atrasado"; dias: number; total_centavos: number; quantas: number }
  /** RF48: pagamento contestado no banco do cartão. devolvido: o banco deu razão ao cliente */
  | { tipo: "contestado"; total_centavos: number; devolvido: boolean };

export type CobrancaNoCard = Pick<
  Cobranca,
  "tipo" | "status" | "conferir" | "vencimento" | "valor_centavos" | "paga_em" | "criada_em" | "contestada_em"
>;

type PixPago = Pick<Cobranca, "tipo" | "status" | "conferir" | "paga_em">;

const pagoPeloPix = (c: PixPago) => c.tipo === "primeira" && c.status === "paga" && c.paga_em !== null;
const peloPagamento = (a: PixPago, b: PixPago) => (a.paga_em ?? "").localeCompare(b.paga_em ?? "");

/**
 * O Pix que fechou a venda: o primeiro pago sem nada a conferir. Um pago depois dele veio a mais.
 * Vale mesmo que um Pix mais novo tenha saído do Asaas depois.
 */
export function pixQueFechou<T extends PixPago>(cobrancas: T[]): T | undefined {
  return cobrancas.filter((c) => pagoPeloPix(c) && !c.conferir).sort(peloPagamento)[0];
}

/** Os pagamentos do Pix que não fecharam a venda sozinhos, do mais antigo para o mais novo */
export function pagosAConferir<T extends PixPago>(cobrancas: T[]): T[] {
  return cobrancas.filter((c) => pagoPeloPix(c) && c.conferir).sort(peloPagamento);
}

/**
 * O que o card do funil mostra. Mensalidade vencida vem antes de tudo: na venda, as dela; no caso
 * de inadimplência, as que entraram nele. Sem isso, a situação do Pix mais recente da venda.
 */
export function seloDoPagamento(cobrancas: CobrancaNoCard[], hoje: string): SeloDoPagamento | null {
  const vencidas = cobrancas.filter((c) => c.tipo === "mensalidade" && c.status === "vencida");
  if (vencidas.length) {
    const primeira = vencidas.reduce((a, b) => (b.vencimento < a.vencimento ? b : a));
    return {
      tipo: "atrasado",
      dias: diasDeAtraso(primeira.vencimento, hoje),
      total_centavos: vencidas.reduce((soma, c) => soma + c.valor_centavos, 0),
      quantas: vencidas.length,
    };
  }
  // RF48: o banco do cartão pode tirar o dinheiro. Vem antes do pago, que ele desmente
  const contestadas = cobrancas.filter((c) => c.contestada_em !== null && (c.status === "paga" || c.status === "estornada"));
  if (contestadas.length) {
    return {
      tipo: "contestado",
      total_centavos: contestadas.reduce((soma, c) => soma + c.valor_centavos, 0),
      devolvido: contestadas.some((c) => c.status === "estornada"),
    };
  }
  const fechou = pixQueFechou(cobrancas);
  if (fechou?.paga_em) return { tipo: "pago", em: fechou.paga_em };
  // O dinheiro chegou, mas a venda espera o vendedor: aceitar ou devolver
  if (pagosAConferir(cobrancas).length) return { tipo: "conferir" };
  const pix = cobrancas.filter((c) => c.tipo === "primeira").sort((a, b) => b.criada_em.localeCompare(a.criada_em))[0];
  if (!pix) return null;
  // O aviso de vencido do Asaas chega um pouco depois da data: o card não espera por ele
  if (pix.status === "vencida" || (pix.status === "pendente" && pix.vencimento < hoje)) return { tipo: "vencido" };
  if (pix.status === "pendente") return { tipo: "aguardando", vencimento: pix.vencimento };
  return null;
}

// ------------------------------------------------------------------ o histórico
export const ACOES_DO_PAGAMENTO = [
  "gerado",
  "pago",
  "aceito",
  "recusado",
  "vencido",
  "cancelado",
  "estornado",
  "programada",
  "aberto",
  "regularizado",
  "cancelada",
  "troca_pedida",
  "troca_desfeita",
  "plano_trocado",
  "contestado",
  "contestacao_revertida",
  "devolucao_negada",
  "diferenca_acertada",
] as const;

export type AcaoDoPagamento = (typeof ACOES_DO_PAGAMENTO)[number];

/** O que o banco grava no detalhe de cada evento de pagamento (um JSON pequeno) */
export interface PagamentoNoHistorico {
  acao: AcaoDoPagamento;
  tipo?: TipoDeCobranca;
  /** Sem forma: gravado antes do cartão, então foi Pix */
  forma?: FormaDePagamento;
  /** No cartão aprovado: a bandeira e os 4 últimos números */
  cartao?: string;
  final?: string;
  valor?: number;
  plano?: string;
  vencimento?: string;
  /** No caso de inadimplência: o número do pedido da venda */
  venda?: number;
  /** Pago, mas a venda não fechou sozinha */
  conferir?: MotivoParaConferir;
  /** A mensalidade no cartão que o Asaas cobra sozinho */
  automatica?: boolean;
  /** No cancelamento e na troca de plano: quem pediu */
  quem?: QuemCancelou;
  /** No cancelamento, o motivo escolhido. No caso aberto, "contestado": abriu por contestação do cartão */
  motivo?: string;
  abertas?: number;
  /** No cancelamento em até 7 dias: o que voltou para o cliente */
  reembolso?: number;
  /** Na troca de plano: o plano de antes. Na troca desfeita: o plano que tinha sido pedido */
  de?: string;
  /** Na mensalidade paga com outro valor: o que ela devia ter (valor é o que foi pago) */
  esperado?: number;
  /** Na contestação revertida: até quando a proteção cancelada durante ela passa a valer */
  vale_ate?: string;
  /** No caso regularizado: o que faltava era uma diferença, acertada no painel (RF52) */
  acerto?: boolean;
}

/** Quem pediu a troca de plano, no meio da frase */
const QUEM_PEDIU: Record<QuemCancelou, string> = { cliente: " pelo cliente, na área do cliente", equipe: " no painel" };

/** O pagamento que chegou e não fechou a venda, como o histórico conta. "pelo": "pelo Pix" ou "no cartão" */
const CHEGOU_A_CONFERIR: Record<MotivoParaConferir, (valor: string, pelo: string, cartao: boolean) => string> = {
  dobro: (valor, pelo) => `Chegou outro pagamento de ${valor} ${pelo}, com a venda já paga`,
  cancelado: (valor, pelo, cartao) =>
    `Chegou um pagamento de ${valor} ${cartao ? `${pelo}, por uma cobrança cancelada` : "por um Pix cancelado"}. A venda não fechou sozinha`,
  antigo: (valor, pelo) => `Chegou um pagamento de ${valor} ${pelo} de uma proposta antiga. A venda não fechou sozinha`,
  fora_da_validade: (valor, pelo) => `Chegou um pagamento de ${valor} ${pelo} depois da validade da proposta. A venda não fechou sozinha`,
};

/** Onde a proteção foi cancelada, no meio da frase */
export const QUEM_CANCELOU: Record<QuemCancelou, string> = { cliente: "pelo cliente, na área do cliente", equipe: "no painel" };

export function lerPagamentoDoHistorico(detalhe: string | null): PagamentoNoHistorico | null {
  if (!detalhe) return null;
  try {
    const lido: unknown = JSON.parse(detalhe);
    if (typeof lido !== "object" || lido === null) return null;
    const p = lido as PagamentoNoHistorico;
    return ACOES_DO_PAGAMENTO.includes(p.acao) ? p : null;
  } catch {
    return null;
  }
}

/**
 * A frase do histórico. "porAlguem": quem gerou a cobrança foi alguém do painel; sem autor, foi o
 * cliente, pela proposta. As funções de formato vêm de fora, como em explicarForaDaTabela.
 */
export function contarPagamento(
  p: PagamentoNoHistorico,
  porAlguem: boolean,
  emReais: (centavos: number) => string,
  emData: (data: string) => string,
): string {
  const valor = p.valor ? emReais(p.valor) : "";
  const mensalidade = p.tipo === "mensalidade";
  const cartao = p.forma === "cartao";
  const qual = cartao ? qualCartao(p.cartao ?? null, p.final ?? null) : "";
  // "pelo Pix", "no cartão" ou "no cartão Visa final 2220"
  const pelo = cartao ? `no cartão${qual ? ` ${qual}` : ""}` : "pelo Pix";
  switch (p.acao) {
    case "gerado":
      return `${cartao ? `Cobrança no cartão de ${valor} gerada` : `Pix de ${valor} gerado`} ${porAlguem ? "no painel" : "pelo cliente, na proposta"}${
        p.plano ? `, plano ${p.plano}` : ""
      }${p.vencimento ? `. Vence em ${emData(p.vencimento)}` : ""}`;
    case "pago":
      if (p.conferir && Object.hasOwn(CHEGOU_A_CONFERIR, p.conferir)) {
        return CHEGOU_A_CONFERIR[p.conferir](valor, pelo, cartao);
      }
      if (mensalidade && p.esperado) {
        return `Mensalidade de ${valor} paga ${pelo}, diferente dos ${emReais(p.esperado)} esperados. Combine a diferença com o cliente`;
      }
      return mensalidade ? `Mensalidade de ${valor} paga ${pelo}` : `Pagamento de ${valor} recebido ${pelo}`;
    case "aceito":
      return `Pagamento de ${valor} aceito como a venda`;
    case "recusado":
      return `${mensalidade ? "Mensalidade" : "Pagamento"} de ${valor}: o cartão foi recusado. Dá para tentar outro cartão no mesmo link`;
    case "vencido":
      if (mensalidade) return `Mensalidade de ${valor} venceu${p.vencimento ? ` em ${emData(p.vencimento)}` : ""} sem pagamento`;
      return cartao ? `A cobrança no cartão de ${valor} venceu sem pagamento` : `O Pix de ${valor} venceu sem pagamento`;
    case "cancelado":
      if (mensalidade) return `Mensalidade de ${valor} cancelada no Asaas`;
      return cartao ? `Cobrança no cartão de ${valor} cancelada` : `Pix de ${valor} cancelado`;
    case "estornado":
      // Devolvido depois do cancelamento, o mês deixa de contar para até quando a proteção vale
      return `Pagamento de ${valor} devolvido ao cliente${p.vale_ate ? `. A proteção cancelada passa a valer só até ${emData(p.vale_ate)}` : ""}`;
    case "programada":
      return `Mensalidade de ${valor} programada no Asaas${
        cartao ? (p.automatica ? ", cobrada no cartão todo mês" : ", paga no cartão pelo link de cada mês") : ""
      }${p.vencimento ? `: a primeira vence em ${emData(p.vencimento)}` : ""}`;
    case "aberto":
      if (p.motivo === "contestado") {
        return `Entrou na inadimplência: ${mensalidade ? "mensalidade" : "pagamento"} de ${valor}${p.venda ? ` do pedido ${p.venda}` : ""} ${
          mensalidade ? "contestada" : "contestado"
        } no banco do cartão`;
      }
      return `Entrou na inadimplência: mensalidade de ${valor}${p.venda ? ` do pedido ${p.venda}` : ""}${
        p.vencimento ? ` venceu em ${emData(p.vencimento)}` : " venceu"
      }`;
    case "regularizado":
      return p.acerto ? "Mensalidades em dia de novo, com a diferença acertada no painel" : "Mensalidades em dia de novo";
    case "cancelada": {
      const motivo = ehMotivoDoCancelamento(p.motivo) ? MOTIVOS_DO_CANCELAMENTO[p.motivo] : null;
      const devolvido = p.reembolso ? `. Cancelada em até ${DIAS_DE_ARREPENDIMENTO} dias do pagamento: ${emReais(p.reembolso)} devolvidos ao cliente` : "";
      return `Proteção cancelada ${QUEM_CANCELOU[p.quem === "cliente" ? "cliente" : "equipe"]}${motivo ? `. Motivo: ${motivo}` : ""}${devolvido}${
        p.vencimento ? `. Vale até ${emData(p.vencimento)}` : ""
      }`;
    }
    case "troca_pedida":
      return `Troca de plano pedida${QUEM_PEDIU[p.quem === "equipe" ? "equipe" : "cliente"]}${p.de ? `: de ${p.de}` : ":"} para ${p.plano ?? "outro"}${
        valor ? `, ${valor} por mês` : ""
      }. Vale quando a primeira mensalidade no valor novo for paga`;
    case "troca_desfeita":
      return `Troca${p.de ? ` para o ${p.de}` : " de plano"} desfeita${QUEM_PEDIU[p.quem === "equipe" ? "equipe" : "cliente"]}. Continua o plano ${p.plano ?? "de hoje"}${
        valor ? `, ${valor} por mês` : ""
      }`;
    case "plano_trocado":
      return `Plano trocado${p.de ? ` de ${p.de}` : ""} para ${p.plano ?? "outro"}: ${
        valor ? `a primeira mensalidade de ${valor} foi paga` : "a primeira mensalidade no valor novo foi paga"
      }`;
    case "contestado":
      return `${mensalidade ? "Mensalidade" : "Pagamento"} de ${valor}${qual ? ` (cartão ${qual})` : ""} ${
        mensalidade ? "contestada" : "contestado"
      } pelo cliente no banco do cartão. O dinheiro pode voltar para ele${
        p.vale_ate ? `. A proteção cancelada passa a valer só até ${emData(p.vale_ate)}` : ""
      }`;
    case "contestacao_revertida":
      return `O banco do cartão deu razão à Pantrex: ${mensalidade ? "a mensalidade" : "o pagamento"} de ${valor} continua ${mensalidade ? "paga" : "pago"}${
        p.vale_ate ? `. A proteção cancelada vale até ${emData(p.vale_ate)}` : ""
      }`;
    case "devolucao_negada":
      return `O Asaas não conseguiu devolver o pagamento de ${valor}. Devolva ao cliente por outro meio`;
    case "diferenca_acertada":
      return `Diferença acertada com o cliente: a mensalidade${p.vencimento ? ` de ${emData(p.vencimento)}` : ""} foi paga com ${valor}${
        p.esperado ? `, e era de ${emReais(p.esperado)}` : ""
      }`;
  }
}
