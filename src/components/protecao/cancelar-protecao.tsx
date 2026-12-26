"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Botao } from "@/components/ui/botao";
import { AreaDeTexto } from "@/components/ui/campo";
import { Dialogo } from "@/components/ui/dialogo";
import { avisar, fecharErros, tentar } from "@/components/ui/toast";
import {
  DETALHE_DO_CANCELAMENTO,
  DIAS_DE_ARREPENDIMENTO,
  MOTIVOS_DO_CANCELAMENTO,
  motivosDoCancelamento,
  type FormaDePagamento,
  type QuemCancelou,
  type Reembolso,
} from "@/domain/cobranca";
import { dataBr, reais } from "@/lib/formato";
import type { Retorno } from "@/lib/formulario";

/**
 * RF49. Cancelar a proteção: o motivo, um detalhe se a pessoa quiser e a confirmação, com a data
 * até quando ela vale ou, em até 7 dias do pagamento, o que volta para o cliente. O cliente cancela
 * na área dele; a equipe, no painel. A ação vem de quem monta.
 */
export function CancelarProtecao({ quem, acao, valeAte, contestado, reembolso, de }: {
  quem: QuemCancelou;
  acao: (motivo: string, detalhe: string) => Promise<Retorno>;
  /** Até quando vale se cancelar hoje (o banco grava a data de verdade) */
  valeAte: string;
  /** Há um pagamento contestado no banco do cartão, que não conta para o valeAte */
  contestado: boolean;
  /** Cancelada hoje, em até 7 dias do pagamento: o que volta, e a proteção acaba no dia (o servidor confere de novo) */
  reembolso: Reembolso | null;
  /** "do Chevrolet Onix" para o cliente, "de Juliana Prado" para a equipe */
  de: string;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Botao estilo="perigo" icone="perdida" onClick={() => setAberto(true)}>
        Cancelar a proteção
      </Botao>
      <Dialogo aberto={aberto} titulo="Cancelar a proteção" aoFechar={() => setAberto(false)}>
        <Formulario quem={quem} acao={acao} valeAte={valeAte} contestado={contestado} reembolso={reembolso} de={de} aoFechar={() => setAberto(false)} />
      </Dialogo>
    </>
  );
}

/** Para onde o dinheiro volta, no meio da frase */
const VOLTA: Record<FormaDePagamento, string> = {
  pix: "para a conta que fez o Pix",
  cartao: "no cartão, como estorno na fatura, que pode levar até 10 dias úteis para aparecer",
};

function Formulario({ quem, acao, valeAte, contestado, reembolso, de, aoFechar }: Parameters<typeof CancelarProtecao>[0] & { aoFechar: () => void }) {
  const [motivo, setMotivo] = useState("");
  const [detalhe, setDetalhe] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, iniciar] = useTransition();
  const cliente = quem === "cliente";

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (!motivo) return setErro("Escolha o motivo do cancelamento.");
    setErro("");
    fecharErros();
    iniciar(async () => {
      const r = await tentar(() => acao(motivo, detalhe));
      if (r.erro) return setErro(r.erro);
      if (r.ok) avisar(r.ok, "sucesso");
      aoFechar();
    });
  }

  return (
    <form onSubmit={enviar} noValidate className="space-y-5">
      {reembolso ? (
        <p className="text-grafite">
          {reembolso.ja_devolvido ? (
            <>
              O primeiro pagamento, de <strong className="dinheiro text-noite">{reais(reembolso.valor_centavos)}</strong>, já voltou{" "}
              {cliente ? "para você" : "ao cliente"}.
            </>
          ) : (
            <>
              Ainda está no prazo de {DIAS_DE_ARREPENDIMENTO} dias do primeiro pagamento: os{" "}
              <strong className="dinheiro text-noite">{reais(reembolso.valor_centavos)}</strong> voltam inteiros{" "}
              {cliente ? VOLTA[reembolso.forma] : `ao cliente pelo Asaas, ${VOLTA[reembolso.forma]}`}.
            </>
          )}{" "}
          A proteção {de} acaba hoje.{" "}
          {cliente
            ? "As mensalidades em aberto são canceladas, e nada mais é cobrado."
            : "As mensalidades em aberto saem do Asaas, e o caso de inadimplência aberto, se houver, vai para a etapa perdida."}
        </p>
      ) : (
        <p className="text-grafite">
          A proteção {de} vale até <strong className="dinheiro text-noite">{dataBr(valeAte)}</strong>
          {contestado ? ", sem contar o pagamento contestado no banco do cartão" : ", o último dia já pago"}.{" "}
          {cliente
            ? "Depois disso, o veículo fica sem cobertura. As mensalidades em aberto são canceladas, e nada mais é cobrado."
            : "As mensalidades em aberto saem do Asaas, e o caso de inadimplência aberto, se houver, vai para a etapa perdida."}
          {contestado ? " Se o banco do cartão der razão à Pantrex, a proteção passa a valer até o fim do que esse pagamento cobre." : ""}
        </p>
      )}
      <fieldset>
        <legend className="mb-2 font-medium">{cliente ? "Por que você quer cancelar?" : "Motivo do cliente"}</legend>
        <div className="space-y-2">
          {motivosDoCancelamento(quem).map((m) => (
            <label
              key={m}
              className="suave flex min-h-11 cursor-pointer items-center gap-3 rounded-campo border border-linha px-3 py-2 hover:border-indigo has-checked:border-indigo-forte has-checked:bg-ceu-claro has-focus-visible:outline-3 has-focus-visible:outline-sol"
            >
              <input type="radio" name="motivo" value={m} checked={motivo === m} onChange={() => setMotivo(m)} className="size-4 accent-indigo-forte" />
              {MOTIVOS_DO_CANCELAMENTO[m]}
            </label>
          ))}
        </div>
      </fieldset>
      <AreaDeTexto
        rotulo={cliente ? "Quer contar mais?" : "Detalhe"}
        opcional
        name="detalhe"
        rows={3}
        maxLength={DETALHE_DO_CANCELAMENTO}
        value={detalhe}
        onChange={(e) => setDetalhe(e.target.value)}
        ajuda={cliente ? "Ajuda a Pantrex a melhorar. Só a equipe lê." : undefined}
      />
      {erro && (
        <p role="alert" className="font-medium text-perigo">
          {erro}
        </p>
      )}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Botao estilo="secundario" disabled={ocupado} onClick={aoFechar}>
          Manter a proteção
        </Botao>
        <Botao type="submit" estilo="perigo" icone="perdida" ocupado={ocupado}>
          {ocupado ? "Cancelando…" : "Cancelar a proteção"}
        </Botao>
      </div>
    </form>
  );
}
