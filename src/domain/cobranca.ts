import { somarDias } from "./motor/basico";
import type { ResultadoOk } from "./tipos";

// ------------------------------------------------------------------ cobranças (RF44 e RF45)
/** primeira: a adesão e a 1ª mensalidade, da cotação. mensalidade: as que o Asaas cria todo mês. */
export type TipoDeCobranca = "primeira" | "mensalidade";

export type SituacaoDaCobranca = "pendente" | "paga" | "vencida" | "cancelada" | "estornada";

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
  /** A página de pagamento do Asaas, que também mostra o Pix */
  link: string | null;
  paga_em: string | null;
  criada_em: string;
}

/** A mensalidade programada no Asaas depois do primeiro pagamento */
export interface Assinatura {
  negociacao_id: string;
  asaas_id: string;
  plano_nome: string;
  valor_centavos: number;
  primeiro_vencimento: string;
  criada_em: string;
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
      /** Um Pix desta cotação já espera pagamento: gerar de novo, no mesmo plano, reaproveita */
      pendente: { plano: string; plano_nome: string; valor_centavos: number; vencimento: string } | null;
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
export const ACOES_DO_PAGAMENTO = ["gerado", "pago", "aceito", "vencido", "cancelado", "estornado", "programada", "aberto", "regularizado"] as const;

export type AcaoDoPagamento = (typeof ACOES_DO_PAGAMENTO)[number];

/** O que o banco grava no detalhe de cada evento de pagamento (um JSON pequeno) */
export interface PagamentoNoHistorico {
  acao: AcaoDoPagamento;
  tipo?: TipoDeCobranca;
  valor?: number;
  plano?: string;
  vencimento?: string;
  /** No caso de inadimplência: o número do pedido da venda */
  venda?: number;
  /** Pago, mas a venda não fechou sozinha */
  conferir?: MotivoParaConferir;
}

/** O pagamento que chegou e não fechou a venda, como o histórico conta */
const CHEGOU_A_CONFERIR: Record<MotivoParaConferir, (valor: string) => string> = {
  dobro: (valor) => `Chegou outro pagamento de ${valor} pelo Pix, com a venda já paga`,
  cancelado: (valor) => `Chegou um pagamento de ${valor} por um Pix cancelado. A venda não fechou sozinha`,
  antigo: (valor) => `Chegou um pagamento de ${valor} pelo Pix de uma proposta antiga. A venda não fechou sozinha`,
  fora_da_validade: (valor) => `Chegou um pagamento de ${valor} pelo Pix depois da validade da proposta. A venda não fechou sozinha`,
};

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
 * A frase do histórico. "porAlguem": quem gerou o Pix foi alguém do painel; sem autor, foi o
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
  switch (p.acao) {
    case "gerado":
      return `Pix de ${valor} gerado ${porAlguem ? "no painel" : "pelo cliente, na proposta"}${p.plano ? `, plano ${p.plano}` : ""}${
        p.vencimento ? `. Vence em ${emData(p.vencimento)}` : ""
      }`;
    case "pago":
      if (p.conferir && Object.hasOwn(CHEGOU_A_CONFERIR, p.conferir)) return CHEGOU_A_CONFERIR[p.conferir](valor);
      return mensalidade ? `Mensalidade de ${valor} paga` : `Pagamento de ${valor} recebido pelo Pix`;
    case "aceito":
      return `Pagamento de ${valor} aceito como a venda`;
    case "vencido":
      return mensalidade
        ? `Mensalidade de ${valor} venceu${p.vencimento ? ` em ${emData(p.vencimento)}` : ""} sem pagamento`
        : `O Pix de ${valor} venceu sem pagamento`;
    case "cancelado":
      return mensalidade ? `Mensalidade de ${valor} cancelada no Asaas` : `Pix de ${valor} cancelado`;
    case "estornado":
      return `Pagamento de ${valor} devolvido ao cliente`;
    case "programada":
      return `Mensalidade de ${valor} programada no Asaas${p.vencimento ? `: a primeira vence em ${emData(p.vencimento)}` : ""}`;
    case "aberto":
      return `Entrou na inadimplência: mensalidade de ${valor}${p.venda ? ` do pedido ${p.venda}` : ""}${
        p.vencimento ? ` venceu em ${emData(p.vencimento)}` : " venceu"
      }`;
    case "regularizado":
      return "Mensalidades em dia de novo";
  }
}
