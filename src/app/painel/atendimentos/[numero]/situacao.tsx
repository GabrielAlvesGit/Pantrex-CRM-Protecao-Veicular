"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Botao } from "@/components/ui/botao";
import { AreaDeTexto } from "@/components/ui/campo";
import { Dialogo } from "@/components/ui/dialogo";
import { avisar, fecharErros, tentar } from "@/components/ui/toast";
import { acoesDaEquipe, TAMANHOS, type AcaoDaEquipe, type SituacaoDoAtendimento } from "@/domain/atendimento";
import type { Retorno } from "@/lib/formulario";

type Mudanca = { acao: Exclude<AcaoDaEquipe, "concluir"> } | { acao: "concluir"; resumo: string };

/**
 * RF46. Os botões da situação do atendimento. Resolver e reabrir são um toque; concluir pede o resumo,
 * que vai para o histórico da negociação, e encerra a conversa para os dois lados.
 */
export function MudarSituacao({ situacao, cliente, mudar }: {
  situacao: SituacaoDoAtendimento;
  /** O primeiro nome do cliente, para os textos */
  cliente: string;
  mudar: (mudanca: Mudanca) => Promise<Retorno>;
}) {
  const [concluindo, setConcluindo] = useState(false);
  const [ocupado, iniciar] = useTransition();
  const acoes = acoesDaEquipe(situacao);
  if (acoes.length === 0) return null;

  const simples = (acao: Exclude<AcaoDaEquipe, "concluir">) =>
    iniciar(async () => {
      fecharErros();
      const r = await tentar(() => mudar({ acao }));
      if (r.erro) avisar(r.erro);
      else if (r.ok) avisar(r.ok, "sucesso");
    });

  return (
    <>
      <div data-tutorial="situacao" className="flex flex-wrap items-center gap-3">
        {acoes.includes("resolver") && (
          <Botao estilo="secundario" icone="visto" ocupado={ocupado} onClick={() => simples("resolver")}>
            Marcar como resolvido
          </Botao>
        )}
        {acoes.includes("reabrir") && (
          <Botao estilo="secundario" icone="voltar" ocupado={ocupado} onClick={() => simples("reabrir")}>
            Voltar para análise
          </Botao>
        )}
        <Botao estilo="principal" icone="conferencia" disabled={ocupado} onClick={() => setConcluindo(true)}>
          Concluir
        </Botao>
      </div>
      <Dialogo aberto={concluindo} titulo="Concluir o atendimento" aoFechar={() => setConcluindo(false)}>
        <Concluir cliente={cliente} mudar={mudar} aoFechar={() => setConcluindo(false)} />
      </Dialogo>
    </>
  );
}

function Concluir({ cliente, mudar, aoFechar }: { cliente: string; mudar: (mudanca: Mudanca) => Promise<Retorno>; aoFechar: () => void }) {
  const [resumo, setResumo] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, iniciar] = useTransition();

  function enviar(e: FormEvent) {
    e.preventDefault();
    if ([...resumo.trim()].length < TAMANHOS.resumo[0]) return setErro("Escreva em uma frase o que foi feito, com pelo menos 10 letras.");
    setErro("");
    fecharErros();
    iniciar(async () => {
      const r = await tentar(() => mudar({ acao: "concluir", resumo }));
      if (r.erro) return setErro(r.erro);
      if (r.ok) avisar(r.ok, "sucesso");
      aoFechar();
    });
  }

  return (
    <form onSubmit={enviar} noValidate className="space-y-5">
      <p className="text-grafite">
        Concluído é o fim: ninguém escreve mais neste atendimento. Se {cliente} precisar de outra coisa, abre um novo pelo pedido.
      </p>
      <AreaDeTexto
        rotulo="Resumo do que foi feito"
        name="resumo"
        rows={3}
        value={resumo}
        onChange={(e) => {
          setResumo(e.target.value);
          if (erro) setErro("");
        }}
        maxLength={TAMANHOS.resumo[1] * 4}
        erro={erro || undefined}
        ajuda={`Vai para o histórico da negociação e aparece para ${cliente}. Por exemplo: “Link da mensalidade de janeiro enviado e pago.”`}
      />
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Botao estilo="discreto" disabled={ocupado} onClick={aoFechar}>
          Voltar
        </Botao>
        <Botao type="submit" icone="conferencia" ocupado={ocupado}>
          {ocupado ? "Concluindo…" : "Concluir o atendimento"}
        </Botao>
      </div>
    </form>
  );
}
