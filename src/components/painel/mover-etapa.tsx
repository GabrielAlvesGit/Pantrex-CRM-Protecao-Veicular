"use client";

import { useState, useTransition } from "react";
import { Botao } from "@/components/ui/botao";
import { AreaDeTexto } from "@/components/ui/campo";
import { Dialogo } from "@/components/ui/dialogo";
import { Icone } from "@/components/ui/icone";
import { fazer, tentar } from "@/components/ui/toast";
import type { GrupoDeEtapas } from "@/domain/negociacao";
import type { Retorno } from "@/lib/formulario";
import { CobrarPeloPix, type AcoesDoPix } from "./cobrar-pelo-pix";

/** "para" é a etapa de destino, que pode ser de outra pipeline */
export type AcaoDeMover = (negociacao: string, para: string, motivo?: string) => Promise<Retorno>;

/** Onde a etapa está e como contar a mudança: "foi para Cotação" ou "foi para No-show, Tentando remarcar" */
export function destinoNosGrupos(grupos: GrupoDeEtapas[], etapa: string, pipelineAtual: string) {
  for (const grupo of grupos) {
    const achada = grupo.etapas.find((e) => e.id === etapa);
    if (achada) return { ...achada, texto: grupo.id === pipelineAtual ? achada.nome : `${grupo.nome}, ${achada.nome}` };
  }
  return null;
}

/** Janela que pede o motivo antes de marcar como perdida. */
export function MotivoDaPerda({ cliente, aberto, aoFechar, aoConfirmar }: {
  cliente: string;
  aberto: boolean;
  aoFechar: () => void;
  aoConfirmar: (motivo: string) => Promise<Retorno>;
}) {
  const [erro, setErro] = useState("");
  const [enviando, iniciar] = useTransition();
  return (
    <Dialogo aberto={aberto} titulo="Por que não deu certo?" aoFechar={aoFechar}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const motivo = String(new FormData(e.currentTarget).get("motivo")).trim();
          if (motivo.length < 2) return setErro("Escreva o motivo da perda.");
          iniciar(async () => {
            const r = await tentar(() => aoConfirmar(motivo));
            const problema = r.erro ?? r.erros?.motivo ?? "";
            setErro(problema);
            if (!problema) aoFechar();
          });
        }}
      >
        <p className="mb-4 text-grafite">Fica no histórico de {cliente} e ajuda na próxima conversa.</p>
        <AreaDeTexto rotulo="Motivo" name="motivo" maxLength={300} autoFocus placeholder="Achou a adesão alta, fechou com outra empresa…" erro={erro || undefined} />
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Botao estilo="secundario" onClick={aoFechar}>Cancelar</Botao>
          <Botao type="submit" icone="perdida" ocupado={enviando}>Marcar como perdida</Botao>
        </div>
      </form>
    </Dialogo>
  );
}

/**
 * Troca de etapa sem arrastar: serve no celular e no teclado. A primeira lista é a pipeline da
 * negociação; as outras levam a negociação para outra pipeline (RF31). A etapa do Pix abre a
 * janela de cobrança antes de mover (RF44).
 */
export function MoverEtapa({ negociacao, cliente, etapa, pipeline, grupos, mover, pix, compacto }: {
  negociacao: string;
  cliente: string;
  etapa: string;
  pipeline: string;
  grupos: GrupoDeEtapas[];
  mover: AcaoDeMover;
  pix?: AcoesDoPix;
  compacto?: boolean;
}) {
  const [perdendo, setPerdendo] = useState<string | null>(null);
  const [cobrando, setCobrando] = useState<{ id: string; texto: string } | null>(null);
  const [movendo, iniciar] = useTransition();
  // Pipeline arquivada: a etapa atual não está nas listas, mas continua aparecendo como escolhida
  const naLista = grupos.some((g) => g.etapas.some((e) => e.id === etapa));
  const varias = grupos.length > 1;

  const opcoes = (g: GrupoDeEtapas) => g.etapas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>);

  return (
    <>
      <label
        className={
          compacto
            ? "suave relative flex min-h-8 items-center gap-1 rounded-full border border-linha px-2 text-sm font-medium lg:text-xs text-indigo-forte hover:border-indigo has-focus-visible:outline-3 has-focus-visible:outline-sol max-lg:min-h-11 max-lg:px-4"
            : "flex flex-wrap items-center gap-3"
        }
      >
        {compacto ? (
          <>
            <span aria-hidden="true">{movendo ? "Movendo…" : "Mover"}</span>
            <Icone nome="mover" className="size-4" />
            <span className="sr-only">Etapa de {cliente}</span>
          </>
        ) : (
          <span className="font-medium">Etapa</span>
        )}
        <select
          value={etapa}
          disabled={movendo}
          onChange={(e) => {
            const destino = destinoNosGrupos(grupos, e.target.value, pipeline);
            if (!destino) return;
            if (destino.tipo === "perdida") return setPerdendo(destino.id);
            if (destino.pix && pix) return setCobrando({ id: destino.id, texto: destino.texto });
            iniciar(async () => void (await fazer(() => mover(negociacao, destino.id), `${cliente} foi para ${destino.texto}.`)));
          }}
          className={
            compacto
              ? "absolute inset-0 w-full cursor-pointer opacity-0" // A lista do próprio aparelho abre por cima do botão
              : "min-h-11 max-w-full rounded-campo border border-[#8f919b] bg-papel px-3 font-medium hover:border-indigo disabled:opacity-55"
          }
        >
          {!naLista && <option value={etapa} disabled>Pipeline arquivada</option>}
          {varias
            ? grupos.map((g) => (
                <optgroup key={g.id} label={g.id === pipeline ? g.nome : `Levar para ${g.nome}`}>
                  {opcoes(g)}
                </optgroup>
              ))
            : grupos.map(opcoes)}
        </select>
      </label>
      <MotivoDaPerda
        cliente={cliente}
        aberto={perdendo !== null}
        aoFechar={() => setPerdendo(null)}
        aoConfirmar={(motivo) => mover(negociacao, perdendo ?? "", motivo)}
      />
      {pix && (
        <CobrarPeloPix
          negociacao={negociacao}
          cliente={cliente}
          etapa={cobrando ?? undefined}
          aberto={cobrando !== null}
          aoFechar={() => setCobrando(null)}
          aoMoverSemPix={() => mover(negociacao, cobrando?.id ?? "")}
          acoes={pix}
        />
      )}
    </>
  );
}
