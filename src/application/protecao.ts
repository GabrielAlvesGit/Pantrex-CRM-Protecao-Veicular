import {
  DETALHE_DO_CANCELAMENTO,
  mensalidadeVencida,
  motivosDoCancelamento,
  primeiraCobranca,
  reembolsoSeCancelar,
  vencidaNaTroca,
  type Assinatura,
  type Cobranca,
  type MotivoDoCancelamento,
  type PagamentoDaVenda,
  type QuemCancelou,
} from "@/domain/cobranca";
import type { Cotacao } from "@/domain/negociacao";
import { comReserva, insistir, type Asaas, type ReservaNoAsaas } from "./cobranca";

/**
 * O que o cancelamento e a troca de plano gravam. A implementação chama as funções do banco com a
 * chave do servidor. Cada gravação leva a reserva da venda: sem ela, o banco recusa.
 */
export interface BancoDaProtecao extends ReservaNoAsaas {
  assinaturaDaVenda(negociacao: string): Promise<Assinatura | null>;
  /** O pagamento que fechou a venda (a primeira cobrança paga, ou já devolvida), para o reembolso em até 7 dias */
  pagamentoDaVenda(negociacao: string): Promise<PagamentoDaVenda | null>;
  /** RF50. As mensalidades vencidas da venda: a troca confere antes de mudar o valor no Asaas */
  mensalidadesVencidas(negociacao: string): Promise<Pick<Cobranca, "tipo" | "status" | "valor_centavos" | "plano_nome" | "vencimento">[]>;
  cancelarProtecao(p: {
    negociacao_id: string;
    reserva: string;
    quem: QuemCancelou;
    autor: string | null;
    motivo: MotivoDoCancelamento;
    detalhe: string;
    /** O que voltou para o cliente. Com ele, a proteção acaba hoje */
    reembolso_centavos: number | null;
  }): Promise<{ vale_ate: string } | "ja_cancelada" | "sem_assinatura">;
  /**
   * pedida: vale quando a primeira mensalidade no valor novo for paga. desfeita: era o plano de
   * hoje, e a troca pedida saiu. igual: nada a mudar. em_atraso: há outra mensalidade vencida, e a
   * troca nova espera o pagamento dela.
   */
  trocarPlano(p: {
    negociacao_id: string;
    reserva: string;
    cotacao_id: string;
    plano: string;
    plano_nome: string;
    valor_centavos: number;
    quem: QuemCancelou;
    autor: string | null;
  }): Promise<"pedida" | "desfeita" | "igual" | "antiga" | "cancelada" | "sem_assinatura" | "vencida_na_troca" | "em_atraso">;
  /**
   * sem_troca: não havia troca pedida, ou ela já vale (a mensalidade nova foi paga no meio).
   * vencida_na_troca: há mensalidade vencida no valor da troca pedida; pagá-la põe o plano novo em vigor.
   */
  desfazerTroca(p: {
    negociacao_id: string;
    reserva: string;
    quem: QuemCancelou;
    autor: string | null;
  }): Promise<"desfeita" | "sem_troca" | "cancelada" | "sem_assinatura" | "vencida_na_troca">;
}

type Deps = {
  asaas: Pick<Asaas, "apagarAssinatura" | "mudarValorDaAssinatura" | "assinaturasDaVenda" | "devolverPagamento">;
  banco: BancoDaProtecao;
};

const descricao = (plano: string, numero: number) => `Pantrex, mensalidade do plano ${plano} (pedido ${numero})`;

/**
 * ocupada: outra operação desta venda está no Asaas agora. devolvido_sem_cancelar: o dinheiro voltou
 * para o cliente, e o passo seguinte falhou; repetir termina o cancelamento sem devolver de novo.
 * devolucao_sem_confirmacao: o Asaas não confirmou a devolução; nada foi cancelado, e repetir não
 * devolve duas vezes.
 */
export type Cancelamento =
  | { situacao: "cancelada"; vale_ate: string; reembolso: { valor_centavos: number; ja_devolvido: boolean } | null }
  | {
      situacao: "erro";
      motivo: "sem_assinatura" | "ja_cancelada" | "motivo" | "ocupada" | "devolvido_sem_cancelar" | "devolucao_sem_confirmacao";
    };

/**
 * RF49. O cliente, na área dele, ou a equipe, no painel, cancela a proteção. Quem chama confere
 * antes que o pedido é de quem pede. Em até 7 dias do primeiro pagamento, ele volta inteiro para o
 * cliente, antes de tudo: se o Asaas recusar, nada muda. Depois a assinatura sai do Asaas, com
 * qualquer outra que uma tentativa antiga tenha deixado lá: com ela, o cliente seguiria pagando
 * por uma proteção cancelada. Repetir depois de uma falha no meio é seguro.
 */
export async function cancelarProtecao(
  deps: Deps,
  pedido: { negociacao: string; quem: QuemCancelou; autor: string | null; motivo: MotivoDoCancelamento; detalhe: string; hoje: string },
): Promise<Cancelamento> {
  const erro = (motivo: Extract<Cancelamento, { situacao: "erro" }>["motivo"]): Cancelamento => ({ situacao: "erro", motivo });
  if (!motivosDoCancelamento(pedido.quem).includes(pedido.motivo)) return erro("motivo");
  if (pedido.quem === "equipe" && !pedido.autor) throw new Error("cancelar pela equipe: falta quem cancelou");

  const feito = await comReserva(deps.banco, pedido.negociacao, "cancelar", async (reserva): Promise<Cancelamento> => {
    const [a, pago] = await Promise.all([deps.banco.assinaturaDaVenda(pedido.negociacao), deps.banco.pagamentoDaVenda(pedido.negociacao)]);
    if (!a) return erro("sem_assinatura");
    if (a.cancelada_em) return erro("ja_cancelada");

    const reembolso = reembolsoSeCancelar(pago, pedido.hoje);
    const devolveAgora = pago !== null && reembolso !== null && !reembolso.ja_devolvido;
    // Se o Asaas recusar a devolução, nada mudou: o erro sobe como está. Sem a confirmação dele, o
    // dinheiro pode ter voltado ou não: nada é cancelado, e a próxima tentativa vê o que aconteceu
    if (devolveAgora) {
      const devolucao = await deps.asaas.devolverPagamento(pago.asaas_id, "Pantrex: proteção cancelada em até 7 dias do pagamento");
      if (devolucao === "sem_confirmacao") return erro("devolucao_sem_confirmacao");
    }

    try {
      await deps.asaas.apagarAssinatura(a.asaas_id);
      // A assinatura principal já saiu. Uma sobra de tentativa antiga é rara: se não der para ver, fica no log
      await insistir("apagar as sobras de assinatura da venda cancelada", async () => {
        for (const sobra of await deps.asaas.assinaturasDaVenda(pedido.negociacao)) {
          if (sobra !== a.asaas_id) await deps.asaas.apagarAssinatura(sobra);
        }
      });

      const r = await deps.banco.cancelarProtecao({
        negociacao_id: pedido.negociacao,
        reserva,
        quem: pedido.quem,
        autor: pedido.quem === "equipe" ? pedido.autor : null,
        motivo: pedido.motivo,
        detalhe: pedido.detalhe.trim().slice(0, DETALHE_DO_CANCELAMENTO),
        reembolso_centavos: reembolso?.valor_centavos ?? null,
      });
      if (typeof r === "string") return erro(r);
      return { situacao: "cancelada", vale_ate: r.vale_ate, reembolso };
    } catch (e) {
      if (!devolveAgora) throw e;
      // O dinheiro já voltou: dizer que nada mudou seria falso. Repetir termina sem devolver de novo
      console.error("Cancelamento depois da devolução:", e instanceof Error ? e.message : e);
      return erro("devolvido_sem_cancelar");
    }
  });
  return feito === "ocupada" ? erro("ocupada") : feito;
}

/**
 * vencida: a proposta mais recente venceu. vencida_na_troca: há mensalidade vencida no valor da
 * troca pedida, e a troca não muda nem sai até ela ser paga (o Asaas pode não mudar o valor dela).
 * em_atraso: há outra mensalidade vencida, e a troca nova espera o pagamento dela.
 */
export type SemTroca = "sem_assinatura" | "cancelada" | "sem_plano" | "antiga" | "vencida" | "vencida_na_troca" | "em_atraso" | "ocupada";

/** pedida: vale quando a primeira mensalidade no valor novo for paga. desfeita: voltou ao plano de hoje */
export type Troca =
  | { situacao: "pedida" | "desfeita"; plano_nome: string; valor_centavos: number }
  | { situacao: "igual" }
  | { situacao: "erro"; motivo: SemTroca };

/**
 * RF50. O cliente troca de plano entre os da proposta mais recente da venda, ainda válida. O valor
 * sai do retrato da cotação, aqui no servidor: quem pede manda só o plano. A troca fica pedida e
 * vale quando a primeira mensalidade no valor novo for paga, sem outra adesão. Um pedido novo
 * substitui o anterior; o plano de hoje desfaz a troca. O Asaas muda primeiro; se o banco recusar
 * depois, o valor de antes volta lá.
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
  // A proposta primeiro: sem plano para trocar, a venda nem é reservada
  const resultado = cotacao.retrato.resultado;
  if (cotacao.status !== "ok" || resultado.status !== "ok") return erro("sem_plano");
  if (!pedido.ultima) return erro("antiga");
  if (resultado.valida_ate < pedido.hoje) return erro("vencida");
  const novo = primeiraCobranca(resultado, pedido.plano);
  if (!novo) return erro("sem_plano");

  const feito = await comReserva(deps.banco, negociacao.id, "trocar", async (reserva): Promise<Troca> => {
    const a = await deps.banco.assinaturaDaVenda(negociacao.id);
    if (!a) return erro("sem_assinatura");
    if (a.cancelada_em) return erro("cancelada");
    const troca = a.troca_valor_centavos;
    const ehAPedida = troca !== null && a.troca_plano === novo.plano && troca === novo.mensalidade_centavos;
    const ehADeHoje = a.plano === novo.plano && a.valor_centavos === novo.mensalidade_centavos;
    if (ehAPedida || (ehADeHoje && troca === null)) return { situacao: "igual" };
    // A vencida no valor da troca pedida trava a troca, e outra vencida faz a troca nova esperar o
    // pagamento dela. Conferido antes de mudar o Asaas, que pode mudar o valor da vencida junto com
    // as pendentes. Desistir da troca pedida continua valendo. O banco confere de novo (PX006 e PX007)
    const vencidas = await deps.banco.mensalidadesVencidas(negociacao.id);
    if (vencidaNaTroca(a, vencidas)) return erro("vencida_na_troca");
    if (!ehADeHoje && mensalidadeVencida(vencidas)) return erro("em_atraso");

    // O valor que está no Asaas agora: o da troca pedida, se houver, ou o do plano de hoje
    const noAsaas = troca !== null ? { valor: troca, plano: a.troca_plano_nome ?? a.plano_nome } : { valor: a.valor_centavos, plano: a.plano_nome };
    const voltar = () =>
      insistir("voltar o valor da mensalidade no Asaas", () => deps.asaas.mudarValorDaAssinatura(a.asaas_id, noAsaas.valor, descricao(noAsaas.plano, negociacao.numero)));
    await deps.asaas.mudarValorDaAssinatura(a.asaas_id, novo.mensalidade_centavos, descricao(novo.plano_nome, negociacao.numero));
    let r: Awaited<ReturnType<BancoDaProtecao["trocarPlano"]>>;
    try {
      r = await deps.banco.trocarPlano({
        negociacao_id: negociacao.id,
        reserva,
        cotacao_id: cotacao.id,
        plano: novo.plano,
        plano_nome: novo.plano_nome,
        valor_centavos: novo.mensalidade_centavos,
        quem: pedido.quem,
        autor: pedido.quem === "equipe" ? pedido.autor : null,
      });
    } catch (e) {
      await voltar();
      throw e;
    }
    if (r === "pedida" || r === "desfeita") return { situacao: r, plano_nome: novo.plano_nome, valor_centavos: novo.mensalidade_centavos };
    // O valor no Asaas já é o que o banco tem
    if (r === "igual") return { situacao: "igual" };
    // A proteção foi cancelada, chegou uma cotação mais nova ou uma mensalidade venceu no meio
    await voltar();
    return erro(r);
  });
  return feito === "ocupada" ? erro("ocupada") : feito;
}

export type Desistencia =
  | { situacao: "desfeita"; plano_nome: string; valor_centavos: number }
  | { situacao: "erro"; motivo: "sem_assinatura" | "cancelada" | "sem_troca" | "vencida_na_troca" | "ocupada" };

/**
 * RF50. Desistir da troca pedida antes de ela valer: fica o plano de hoje. O Asaas volta primeiro
 * ao valor dele; se o banco recusar depois, o valor da troca volta lá. Se a mensalidade no valor
 * novo foi paga no meio, a troca já vale e não há o que desfazer.
 */
export async function desfazerTroca(
  deps: Deps,
  pedido: { negociacao: { id: string; numero: number }; quem: QuemCancelou; autor: string | null },
): Promise<Desistencia> {
  const erro = (motivo: Extract<Desistencia, { situacao: "erro" }>["motivo"]): Desistencia => ({ situacao: "erro", motivo });
  const { negociacao } = pedido;
  const feito = await comReserva(deps.banco, negociacao.id, "desfazer", async (reserva): Promise<Desistencia> => {
    const a = await deps.banco.assinaturaDaVenda(negociacao.id);
    if (!a) return erro("sem_assinatura");
    if (a.cancelada_em) return erro("cancelada");
    const troca = a.troca_valor_centavos;
    if (troca === null) return erro("sem_troca");
    // Com a vencida no valor da troca pedida, a troca não sai, e o Asaas nem muda. O banco confere de novo (PX006)
    if (vencidaNaTroca(a, await deps.banco.mensalidadesVencidas(negociacao.id))) return erro("vencida_na_troca");

    const voltar = () =>
      insistir("voltar o valor da troca pedida no Asaas", () =>
        deps.asaas.mudarValorDaAssinatura(a.asaas_id, troca, descricao(a.troca_plano_nome ?? a.plano_nome, negociacao.numero)),
      );
    await deps.asaas.mudarValorDaAssinatura(a.asaas_id, a.valor_centavos, descricao(a.plano_nome, negociacao.numero));
    let r: Awaited<ReturnType<BancoDaProtecao["desfazerTroca"]>>;
    try {
      r = await deps.banco.desfazerTroca({
        negociacao_id: negociacao.id,
        reserva,
        quem: pedido.quem,
        autor: pedido.quem === "equipe" ? pedido.autor : null,
      });
    } catch (e) {
      await voltar();
      throw e;
    }
    if (r === "desfeita") return { situacao: "desfeita", plano_nome: a.plano_nome, valor_centavos: a.valor_centavos };
    // A troca já vale, a proteção saiu ou há mensalidade vencida no valor dela: o valor da troca volta ao Asaas
    await voltar();
    return erro(r);
  });
  return feito === "ocupada" ? erro("ocupada") : feito;
}
