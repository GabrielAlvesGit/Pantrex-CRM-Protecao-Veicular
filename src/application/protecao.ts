import {
  DETALHE_DO_CANCELAMENTO,
  motivosDoCancelamento,
  primeiraCobranca,
  type Assinatura,
  type MotivoDoCancelamento,
  type QuemCancelou,
} from "@/domain/cobranca";
import type { Cotacao } from "@/domain/negociacao";
import type { Asaas } from "./cobranca";

/** O que o cancelamento e a troca de plano gravam. A implementação chama as funções do banco com a chave do servidor. */
export interface BancoDaProtecao {
  assinaturaDaVenda(negociacao: string): Promise<Assinatura | null>;
  cancelarProtecao(p: {
    negociacao_id: string;
    quem: QuemCancelou;
    autor: string | null;
    motivo: MotivoDoCancelamento;
    detalhe: string;
  }): Promise<{ vale_ate: string } | "ja_cancelada" | "sem_assinatura">;
  trocarPlano(p: {
    negociacao_id: string;
    cotacao_id: string;
    plano: string;
    plano_nome: string;
    valor_centavos: number;
    quem: QuemCancelou;
    autor: string | null;
  }): Promise<"trocado" | "igual" | "antiga" | "cancelada" | "sem_assinatura">;
}

type Deps = { asaas: Pick<Asaas, "apagarAssinatura" | "mudarValorDaAssinatura">; banco: BancoDaProtecao };

export type Cancelamento =
  | { situacao: "cancelada"; vale_ate: string }
  | { situacao: "erro"; motivo: "sem_assinatura" | "ja_cancelada" | "motivo" };

/**
 * RF49. O cliente, na área dele, ou a equipe, no painel, cancela a proteção. Quem chama confere
 * antes que o pedido é de quem pede. A assinatura sai do Asaas primeiro: com ela lá, o cliente
 * seguiria pagando por uma proteção cancelada. Repetir depois de uma falha no meio é seguro.
 */
export async function cancelarProtecao(
  deps: Deps,
  pedido: { negociacao: string; quem: QuemCancelou; autor: string | null; motivo: MotivoDoCancelamento; detalhe: string },
): Promise<Cancelamento> {
  const erro = (motivo: "sem_assinatura" | "ja_cancelada" | "motivo"): Cancelamento => ({ situacao: "erro", motivo });
  if (!motivosDoCancelamento(pedido.quem).includes(pedido.motivo)) return erro("motivo");
  if (pedido.quem === "equipe" && !pedido.autor) throw new Error("cancelar pela equipe: falta quem cancelou");

  const a = await deps.banco.assinaturaDaVenda(pedido.negociacao);
  if (!a) return erro("sem_assinatura");
  if (a.cancelada_em) return erro("ja_cancelada");

  await deps.asaas.apagarAssinatura(a.asaas_id);
  const r = await deps.banco.cancelarProtecao({
    negociacao_id: pedido.negociacao,
    quem: pedido.quem,
    autor: pedido.quem === "equipe" ? pedido.autor : null,
    motivo: pedido.motivo,
    detalhe: pedido.detalhe.trim().slice(0, DETALHE_DO_CANCELAMENTO),
  });
  // Dois pedidos ao mesmo tempo: o outro cancelou primeiro
  if (typeof r === "string") return erro(r);
  return { situacao: "cancelada", vale_ate: r.vale_ate };
}

export type SemTroca = "sem_assinatura" | "cancelada" | "sem_plano" | "antiga" | "vencida";

export type Troca =
  | { situacao: "trocado"; plano_nome: string; valor_centavos: number }
  | { situacao: "igual" }
  | { situacao: "erro"; motivo: SemTroca };

/**
 * RF50. O cliente troca de plano entre os da proposta mais recente da venda, ainda válida. O valor
 * sai do retrato da cotação, aqui no servidor: quem pede manda só o plano. A mensalidade nova vale
 * a partir da próxima cobrança, sem outra adesão. O Asaas muda primeiro; se o banco recusar
 * depois, o valor antigo volta lá.
 */
export async function trocarPlano(
  deps: Deps,
  pedido: {
    negociacao: { id: string; numero: number };
    cotacao: Pick<Cotacao, "id" | "status" | "retrato">;
    /** Só a cotação mais recente da venda serve */
    ultima: boolean;
    plano: string;
    hoje: string;
    quem: QuemCancelou;
    autor: string | null;
  },
): Promise<Troca> {
  const erro = (motivo: SemTroca): Troca => ({ situacao: "erro", motivo });
  const { negociacao, cotacao } = pedido;
  const a = await deps.banco.assinaturaDaVenda(negociacao.id);
  if (!a) return erro("sem_assinatura");
  if (a.cancelada_em) return erro("cancelada");
  const resultado = cotacao.retrato.resultado;
  if (cotacao.status !== "ok" || resultado.status !== "ok") return erro("sem_plano");
  if (!pedido.ultima) return erro("antiga");
  if (resultado.valida_ate < pedido.hoje) return erro("vencida");
  const novo = primeiraCobranca(resultado, pedido.plano);
  if (!novo) return erro("sem_plano");
  if (a.plano === novo.plano && a.valor_centavos === novo.mensalidade_centavos) return { situacao: "igual" };

  const descricao = (plano: string) => `Pantrex, mensalidade do plano ${plano} (pedido ${negociacao.numero})`;
  await deps.asaas.mudarValorDaAssinatura(a.asaas_id, novo.mensalidade_centavos, descricao(novo.plano_nome));
  let r: Awaited<ReturnType<BancoDaProtecao["trocarPlano"]>>;
  try {
    r = await deps.banco.trocarPlano({
      negociacao_id: negociacao.id,
      cotacao_id: cotacao.id,
      plano: novo.plano,
      plano_nome: novo.plano_nome,
      valor_centavos: novo.mensalidade_centavos,
      quem: pedido.quem,
      autor: pedido.quem === "equipe" ? pedido.autor : null,
    });
  } catch (e) {
    await deps.asaas.mudarValorDaAssinatura(a.asaas_id, a.valor_centavos, descricao(a.plano_nome)).catch(() => {});
    throw e;
  }
  if (r === "trocado") return { situacao: "trocado", plano_nome: novo.plano_nome, valor_centavos: novo.mensalidade_centavos };
  if (r === "igual") return { situacao: "igual" };
  // Entre a leitura e a gravação, a proteção foi cancelada ou chegou uma cotação mais nova
  await deps.asaas.mudarValorDaAssinatura(a.asaas_id, a.valor_centavos, descricao(a.plano_nome)).catch(() => {});
  return erro(r);
}
