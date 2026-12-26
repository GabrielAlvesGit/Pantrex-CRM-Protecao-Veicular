// RF46 (26/12). O atendimento: a conversa entre o cliente e o consultor sobre um pedido, no lugar do
// WhatsApp. Aqui ficam as regras puras; o banco confere as mesmas (atendimentos e as funções dele).

import { dataBr, reais } from "@/lib/formato";
import { DIAS_DE_ARREPENDIMENTO, MOTIVOS_DO_CANCELAMENTO, type MotivoDoCancelamento } from "./cobranca";

export const MOTIVOS = {
  plano: "Dúvida sobre o plano",
  pagamento: "Pagamento",
  troca: "Troca de plano",
  cancelamento: "Cancelamento",
  veiculo: "Veículo",
  outro: "Outro",
} as const;
export type Motivo = keyof typeof MOTIVOS;
/** O assunto no meio da frase, como em "Pedido nº 18, sobre o plano." Outro assunto não entra na frase */
export const SOBRE_O_MOTIVO: Record<Motivo, string | null> = {
  plano: "sobre o plano",
  pagamento: "sobre o pagamento",
  troca: "sobre a troca de plano",
  cancelamento: "sobre o cancelamento",
  veiculo: "sobre o veículo",
  outro: null,
};
export const ehMotivo = (valor: unknown): valor is Motivo => typeof valor === "string" && Object.hasOwn(MOTIVOS, valor);

export const SITUACOES = { em_analise: "Em análise", resolvido: "Resolvido", concluido: "Concluído" } as const;
export type SituacaoDoAtendimento = keyof typeof SITUACOES;

/** Quem escreveu: o cliente, alguém da equipe ou o próprio sistema (o aviso do cancelamento, RF53) */
export type Lado = "cliente" | "equipe" | "sistema";

/** Os tamanhos, em caracteres, depois de tirar os espaços das pontas */
export const TAMANHOS = { titulo: [3, 80], mensagem: [1, 2000], resumo: [10, 500] } as const;

export interface Atendimento {
  id: string;
  numero: number;
  /** O número do pedido (a negociação) */
  pedido: number;
  motivo: Motivo;
  titulo: string;
  situacao: SituacaoDoAtendimento;
  resumo: string | null;
  aberto_por: Lado;
  criado_em: string;
  ultima_de: Lado;
  ultima_mensagem_em: string;
  /** A última vez que a equipe escreveu ou mudou a situação */
  novidade_em: string | null;
  lido_pelo_cliente_em: string | null;
  concluido_em: string | null;
}

export interface Mensagem {
  id: number;
  de: Lado;
  /** O primeiro nome de quem é da equipe; null para o cliente e o sistema */
  autor: string | null;
  texto: string;
  criada_em: string;
}

/** O atendimento aberto, como o banco devolve: com o pedido, o cliente e o primeiro nome de quem atende */
export interface AtendimentoCompleto extends Atendimento {
  negociacao_id: string;
  /** O primeiro nome de quem concluiu */
  concluido_por: string | null;
  cliente: string;
  vendedor: string;
  tem_conta: boolean;
}

export interface Conversa {
  atendimento: AtendimentoCompleto;
  /** As 300 mais novas, da mais antiga para a mais nova */
  mensagens: Mensagem[];
}

/** Uma linha da lista da equipe */
export interface AtendimentoDaEquipe extends Pick<Atendimento, "numero" | "pedido" | "motivo" | "titulo" | "situacao" | "aberto_por" | "criado_em" | "ultima_de" | "ultima_mensagem_em" | "concluido_em"> {
  negociacao_id: string;
  cliente: string;
  vendedor_id: string;
  vendedor: string;
  /** Em análise, com a última fala do cliente ou do sistema */
  espera: boolean;
}

/**
 * Os botões prontos da área do cliente, no lugar das frases do WhatsApp: o motivo, o título e a
 * primeira mensagem já escritos. O cliente confere e manda, ou muda o que quiser.
 */
export const ASSUNTOS = {
  veiculo_fora: { motivo: "veiculo", titulo: "Veículo fora da tabela", texto: "O meu veículo ficou fora da tabela. Pode conferir os dados comigo?" },
  proposta_nova: { motivo: "plano", titulo: "Proposta nova", texto: "A minha proposta venceu. Pode mandar uma nova?" },
  confirmar_plano: { motivo: "pagamento", titulo: "Confirmar o meu plano", texto: "Paguei a proposta e queria confirmar o meu plano." },
  link_mensalidade: { motivo: "pagamento", titulo: "Link da mensalidade", texto: "Quero pagar a mensalidade em aberto. Pode mandar o link?" },
  voltar: { motivo: "plano", titulo: "Quero voltar", texto: "Cancelei a minha proteção e quero voltar. Pode mandar uma proposta nova?" },
  trocar_plano: { motivo: "troca", titulo: "Trocar de plano", texto: "Quero trocar de plano. Pode mandar uma proposta nova?" },
} as const satisfies Record<string, { motivo: Motivo; titulo: string; texto: string }>;
export type Assunto = keyof typeof ASSUNTOS;
export const ehAssunto = (valor: unknown): valor is Assunto => typeof valor === "string" && Object.hasOwn(ASSUNTOS, valor);

/** A equipe deve uma resposta: o atendimento está em análise e a última fala é do cliente ou do sistema */
export const esperaAEquipe = (a: Pick<Atendimento, "situacao" | "ultima_de">) => a.situacao === "em_analise" && a.ultima_de !== "equipe";

/** O cliente tem novidade: a equipe escreveu ou mudou a situação depois da última vez que ele abriu */
export const temNovidadeParaOCliente = (a: Pick<Atendimento, "novidade_em" | "lido_pelo_cliente_em">) =>
  a.novidade_em !== null && (a.lido_pelo_cliente_em === null || Date.parse(a.lido_pelo_cliente_em) < Date.parse(a.novidade_em));

/** Concluído é o fim: ninguém escreve mais, e o cliente abre outro se precisar */
export const podeEscrever = (situacao: SituacaoDoAtendimento) => situacao !== "concluido";

/** A última fala é da equipe e o cliente já abriu depois dela: o "visto" do lado da equipe */
export const vistoPeloCliente = (a: Pick<Atendimento, "ultima_de" | "novidade_em" | "lido_pelo_cliente_em">) =>
  a.ultima_de === "equipe" && a.novidade_em !== null && a.lido_pelo_cliente_em !== null && Date.parse(a.lido_pelo_cliente_em) >= Date.parse(a.novidade_em);

export type AcaoDaEquipe = "resolver" | "reabrir" | "concluir";

/** O que a equipe pode fazer em cada situação. Concluir sempre pede o resumo. */
export function acoesDaEquipe(situacao: SituacaoDoAtendimento): AcaoDaEquipe[] {
  if (situacao === "em_analise") return ["resolver", "concluir"];
  if (situacao === "resolvido") return ["reabrir", "concluir"];
  return [];
}

export const SITUACAO_DEPOIS: Record<AcaoDaEquipe, SituacaoDoAtendimento> = { resolver: "resolvido", reabrir: "em_analise", concluir: "concluido" };

/** Na lista da equipe: primeiro quem espera resposta, depois a conversa mais recente */
export function ordenarParaAEquipe<T extends Pick<Atendimento, "situacao" | "ultima_de" | "ultima_mensagem_em">>(lista: T[]): T[] {
  return [...lista].sort((a, b) => Number(esperaAEquipe(b)) - Number(esperaAEquipe(a)) || b.ultima_mensagem_em.localeCompare(a.ultima_mensagem_em));
}

/** Na área do cliente: primeiro o que tem novidade, depois os abertos, e por último os concluídos */
export function ordenarParaOCliente<T extends Pick<Atendimento, "situacao" | "novidade_em" | "lido_pelo_cliente_em" | "ultima_mensagem_em">>(lista: T[]): T[] {
  const peso = (a: T) => (temNovidadeParaOCliente(a) ? 2 : 0) + (podeEscrever(a.situacao) ? 1 : 0);
  return [...lista].sort((a, b) => peso(b) - peso(a) || b.ultima_mensagem_em.localeCompare(a.ultima_mensagem_em));
}

/** O atendimento aberto do pedido com esse motivo: abrir de novo leva a ele (um por pedido e motivo) */
export function abertoComOMotivo<T extends Pick<Atendimento, "pedido" | "motivo" | "situacao">>(lista: T[], pedido: number, motivo: Motivo): T | undefined {
  return lista.find((a) => a.pedido === pedido && a.motivo === motivo && podeEscrever(a.situacao));
}

/** Quantos atendimentos do pedido têm novidade para o cliente: o aviso no cartão do pedido */
export const novidadesDoPedido = (lista: Pick<Atendimento, "pedido" | "novidade_em" | "lido_pelo_cliente_em">[], pedido: number) =>
  lista.filter((a) => a.pedido === pedido && temNovidadeParaOCliente(a)).length;

/**
 * RF53. A mensagem automática quando o cliente cancela pela área: o consultor fica sabendo na hora, e o
 * cliente vê o mesmo registro no atendimento de Cancelamento do pedido.
 */
export function avisoDoCancelamento(c: {
  motivo: MotivoDoCancelamento;
  detalhe: string;
  vale_ate: string;
  reembolso: { valor_centavos: number; ja_devolvido: boolean } | null;
}): string {
  const partes = [`Proteção cancelada pela área do cliente. Motivo: ${MOTIVOS_DO_CANCELAMENTO[c.motivo]}.`];
  const detalhe = c.detalhe.trim();
  if (detalhe) partes.push(`Detalhe: “${detalhe}”.`);
  if (!c.reembolso) partes.push(`A proteção vale até ${dataBr(c.vale_ate)}, e nada mais é cobrado.`);
  else if (c.reembolso.ja_devolvido) partes.push(`Os ${reais(c.reembolso.valor_centavos)} do primeiro pagamento já tinham sido devolvidos.`);
  else partes.push(`Cancelada em até ${DIAS_DE_ARREPENDIMENTO} dias: os ${reais(c.reembolso.valor_centavos)} do primeiro pagamento voltam pelo mesmo meio do pagamento.`);
  return partes.join(" ");
}

/** Lê o detalhe do evento "atendimento" no histórico da negociação. Null: outra coisa. */
export type AtendimentoNoHistorico =
  | { acao: "aberto"; numero: number; motivo: Motivo; quem: Lado }
  | { acao: "concluido"; numero: number; resumo: string };

export function lerAtendimentoDoHistorico(detalhe: string | null): AtendimentoNoHistorico | null {
  if (!detalhe) return null;
  try {
    const v: unknown = JSON.parse(detalhe);
    if (typeof v !== "object" || v === null) return null;
    const a = v as Record<string, unknown>;
    if (!Number.isSafeInteger(a.numero) || (a.numero as number) < 1) return null;
    if (a.acao === "aberto" && ehMotivo(a.motivo) && (a.quem === "cliente" || a.quem === "equipe" || a.quem === "sistema")) {
      return { acao: "aberto", numero: a.numero as number, motivo: a.motivo, quem: a.quem };
    }
    if (a.acao === "concluido" && typeof a.resumo === "string") return { acao: "concluido", numero: a.numero as number, resumo: a.resumo };
    return null;
  } catch {
    return null;
  }
}

/** A frase do histórico do vendedor */
export function contarAtendimento(a: AtendimentoNoHistorico): string {
  if (a.acao === "concluido") return `Atendimento nº ${a.numero} concluído: ${a.resumo}`;
  const quem = { cliente: "pelo cliente", equipe: "pela equipe", sistema: "pelo sistema" }[a.quem];
  return `Atendimento nº ${a.numero} aberto ${quem}: ${MOTIVOS[a.motivo]}`;
}
