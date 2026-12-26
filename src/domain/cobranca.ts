import { somarDias } from "./motor/basico";
import type { ResultadoOk } from "./tipos";

// ------------------------------------------------------------------ cobranças (RF44 e RF45)
/** primeira: a adesão e a 1ª mensalidade, da cotação. mensalidade: as que o Asaas cria todo mês. */
export type TipoDeCobranca = "primeira" | "mensalidade";

export type SituacaoDaCobranca = "pendente" | "paga" | "vencida" | "cancelada" | "estornada";

/** RF48. No cartão, o cliente digita os dados na página segura do Asaas, nunca no sistema */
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
  /** A página de pagamento do Asaas: mostra o Pix ou recebe o cartão */
  link: string | null;
  /** Do cartão, só a bandeira (VISA) e os 4 últimos números: "Visa final 2220" */
  cartao_bandeira: string | null;
  cartao_final: string | null;
  /** O comprovante do Asaas, quando a cobrança é paga */
  comprovante: string | null;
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
 * Até quando a proteção vale se for cancelada hoje: a adesão e a 1ª mensalidade cobrem até a véspera
 * do primeiro vencimento da assinatura; cada mensalidade paga, até a véspera do vencimento do mês
 * seguinte. É a mesma conta do banco (cancelar_protecao), que grava a data de verdade.
 */
export function valeAteSeCancelar(primeiroVencimento: string, mensalidadesPagas: string[]): string {
  const fim = mensalidadesPagas.map(mesQueVem).reduce((maior, d) => (d > maior ? d : maior), primeiroVencimento);
  return somarDias(fim, -1);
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
  | { tipo: "atrasado"; dias: number; total_centavos: number; quantas: number };

export type CobrancaNoCard = Pick<Cobranca, "tipo" | "status" | "conferir" | "vencimento" | "valor_centavos" | "paga_em" | "criada_em">;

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
  "plano_trocado",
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
  /** No cancelamento */
  quem?: QuemCancelou;
  motivo?: string;
  abertas?: number;
  /** Na troca de plano: o plano de antes */
  de?: string;
}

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
      return `Pagamento de ${valor} devolvido ao cliente`;
    case "programada":
      return `Mensalidade de ${valor} programada no Asaas${
        cartao ? (p.automatica ? ", cobrada no cartão todo mês" : ", paga no cartão pelo link de cada mês") : ""
      }${p.vencimento ? `: a primeira vence em ${emData(p.vencimento)}` : ""}`;
    case "aberto":
      return `Entrou na inadimplência: mensalidade de ${valor}${p.venda ? ` do pedido ${p.venda}` : ""}${
        p.vencimento ? ` venceu em ${emData(p.vencimento)}` : " venceu"
      }`;
    case "regularizado":
      return "Mensalidades em dia de novo";
    case "cancelada": {
      const motivo = ehMotivoDoCancelamento(p.motivo) ? MOTIVOS_DO_CANCELAMENTO[p.motivo] : null;
      return `Proteção cancelada ${QUEM_CANCELOU[p.quem === "cliente" ? "cliente" : "equipe"]}${motivo ? `. Motivo: ${motivo}` : ""}${
        p.vencimento ? `. Vale até ${emData(p.vencimento)}` : ""
      }`;
    }
    case "plano_trocado":
      return `Plano trocado${p.de ? ` de ${p.de}` : ""} para ${p.plano ?? "outro"}${p.quem === "cliente" ? " pelo cliente, na área do cliente" : ""}. ${
        valor ? `Mensalidade de ${valor}` : "A mensalidade nova vale"
      } a partir da próxima cobrança`;
  }
}
