"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Botao } from "@/components/ui/botao";
import { Dialogo } from "@/components/ui/dialogo";
import { avisar, fecharErros, tentar } from "@/components/ui/toast";
import type { PlanoParaTrocar } from "@/domain/conta";
import { dataBr, reais } from "@/lib/formato";
import type { Retorno } from "@/lib/formulario";

type Plano = { nome: string; valor_centavos: number };

/**
 * RF50. Pedir a troca de plano entre os da proposta mais recente, ainda válida. Os valores chegam
 * prontos do servidor; daqui sai só o plano escolhido. O plano novo vale quando a primeira
 * mensalidade no valor novo for paga; um pedido novo substitui o anterior.
 */
export function TrocarDePlano({ opcoes, acao, proxima, hoje, pedida }: {
  opcoes: PlanoParaTrocar[];
  acao: (plano: string) => Promise<Retorno>;
  /** O vencimento da próxima mensalidade, se o Asaas já criou */
  proxima: string | null;
  /** O plano e o valor de hoje */
  hoje: Plano;
  /** A troca já pedida, que ainda não vale */
  pedida: Plano | null;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Botao estilo="secundario" icone="planos" onClick={() => setAberto(true)}>
        {pedida ? "Pedir outro plano" : "Trocar de plano"}
      </Botao>
      <Dialogo aberto={aberto} titulo="Trocar de plano" aoFechar={() => setAberto(false)}>
        <Formulario opcoes={opcoes} acao={acao} proxima={proxima} hoje={hoje} pedida={pedida} aoFechar={() => setAberto(false)} />
      </Dialogo>
    </>
  );
}

function Formulario({ opcoes, acao, proxima, hoje, pedida, aoFechar }: Parameters<typeof TrocarDePlano>[0] & { aoFechar: () => void }) {
  const [plano, setPlano] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, iniciar] = useTransition();
  const escolhido = opcoes.find((o) => o.plano === plano);

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (!escolhido) return setErro("Escolha o plano novo.");
    setErro("");
    fecharErros();
    iniciar(async () => {
      const r = await tentar(() => acao(escolhido.plano));
      if (r.erro) return setErro(r.erro);
      if (r.ok) avisar(r.ok, "sucesso");
      aoFechar();
    });
  }

  return (
    <form onSubmit={enviar} noValidate className="space-y-5">
      <div className="space-y-2 text-grafite">
        <p>
          Hoje: plano <strong className="text-noite">{hoje.nome}</strong>, <span className="dinheiro">{reais(hoje.valor_centavos)}</span> por mês.
          {pedida && (
            <>
              {" "}
              Você já pediu o <strong className="text-noite">{pedida.nome}</strong>: escolher outro substitui o pedido.
            </>
          )}
        </p>
        <p>
          O plano novo começa a valer quando a primeira mensalidade no valor novo for paga
          {proxima ? `, a que vence em ${dataBr(proxima)}` : ""}. Até lá, vale o de hoje. Não tem adesão de novo, e o que você já pagou continua
          valendo.
        </p>
      </div>
      <fieldset>
        <legend className="mb-2 font-medium">Plano</legend>
        <div className="space-y-2">
          {opcoes.map((o) => (
            <label
              key={o.plano}
              className="suave flex min-h-11 cursor-pointer items-center justify-between gap-4 rounded-campo border border-linha px-3 py-2 hover:border-indigo has-checked:border-indigo-forte has-checked:bg-ceu-claro has-disabled:cursor-default has-disabled:opacity-70 has-focus-visible:outline-3 has-focus-visible:outline-sol"
            >
              <span className="flex items-center gap-3">
                <input
                  type="radio"
                  name="plano"
                  value={o.plano}
                  checked={plano === o.plano}
                  disabled={o.atual || o.pedido}
                  onChange={() => setPlano(o.plano)}
                  className="size-4 accent-indigo-forte"
                />
                <span>
                  <strong>{o.nome}</strong>
                  {o.atual && <span className="block text-sm text-grafite">o seu plano hoje</span>}
                  {o.pedido && <span className="block text-sm text-grafite">a troca que você já pediu</span>}
                  {o.seu && !o.pedido && <span className="block text-sm text-grafite">o seu plano, no valor da proposta nova</span>}
                </span>
              </span>
              <span className="dinheiro whitespace-nowrap">{reais(o.mensalidade_centavos)} por mês</span>
            </label>
          ))}
        </div>
      </fieldset>
      {erro && (
        <p role="alert" className="font-medium text-perigo">
          {erro}
        </p>
      )}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Botao estilo="secundario" disabled={ocupado} onClick={aoFechar}>
          Agora não
        </Botao>
        <Botao type="submit" icone="visto" ocupado={ocupado}>
          {ocupado ? "Pedindo…" : escolhido ? `Pedir o ${escolhido.nome}` : "Pedir a troca"}
        </Botao>
      </div>
    </form>
  );
}

/** RF50. Desistir da troca pedida, antes de ela valer: continua o plano de hoje, no valor de hoje */
export function ManterOPlano({ acao, plano }: { acao: () => Promise<Retorno>; plano: string }) {
  const [ocupado, iniciar] = useTransition();
  return (
    <Botao
      estilo="secundario"
      icone="voltar"
      ocupado={ocupado}
      onClick={() =>
        iniciar(async () => {
          fecharErros();
          const r = await tentar(acao);
          if (r.erro) avisar(r.erro);
          else if (r.ok) avisar(r.ok, "sucesso");
        })
      }
    >
      {ocupado ? "Mantendo…" : `Manter o plano ${plano}`}
    </Botao>
  );
}
