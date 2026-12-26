"use client";

import { useLayoutEffect, useRef } from "react";
import type { Mensagem } from "@/domain/atendimento";
import { quandoBr as quando } from "@/lib/formato";

/**
 * RF46. A conversa do atendimento, da mais antiga para a mais nova, com a mais nova à vista. A
 * lista rola dentro do cartão: quando chega mensagem nova, ela desce sozinha se a pessoa já estava
 * no fim; se subiu para ler as antigas, fica onde está.
 */
export function Mensagens({ mensagens, meuLado, cliente, hoje }: {
  mensagens: Mensagem[];
  /** De que lado é a tela: as mensagens desse lado ficam à direita */
  meuLado: "cliente" | "equipe";
  /** O primeiro nome do cliente, para a tela da equipe */
  cliente: string;
  hoje: string;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const noFim = useRef(true);
  const ultima = mensagens.at(-1)?.id;

  useLayoutEffect(() => {
    const c = caixa.current;
    if (c && noFim.current) c.scrollTop = c.scrollHeight;
  }, [ultima]);

  if (mensagens.length === 0) return <p className="px-5 py-8 text-center text-grafite">Nenhuma mensagem ainda.</p>;

  return (
    <div
      ref={caixa}
      role="log"
      aria-live="polite"
      aria-label="Mensagens do atendimento"
      tabIndex={0}
      onScroll={(e) => {
        const c = e.currentTarget;
        noFim.current = c.scrollHeight - c.scrollTop - c.clientHeight < 80;
      }}
      className="max-h-[min(62dvh,36rem)] overflow-y-auto overscroll-contain px-4 py-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo md:px-6"
    >
      <ol className="space-y-4">
        {mensagens.map((m) => {
          if (m.de === "sistema") {
            return (
              <li key={m.id} className="mx-auto max-w-md rounded-campo bg-aurora/70 px-4 py-3 text-center text-sm">
                <p className="font-semibold">Aviso automático</p>
                <p className="whitespace-pre-wrap wrap-break-word">{m.texto}</p>
                <p className="mt-1 text-grafite">{quando(m.criada_em, hoje)}</p>
              </li>
            );
          }
          const minha = m.de === meuLado;
          // Na tela da equipe, cada mensagem dela leva o nome de quem escreveu: pode ser o administrador
          const quem = minha && meuLado === "cliente" ? "Você" : m.de === "equipe" ? (m.autor ?? "Equipe Pantrex") : cliente;
          return (
            <li key={m.id} className={`flex flex-col ${minha ? "items-end" : "items-start"}`}>
              <p className="mb-1 px-1 text-sm text-grafite">
                <span className="font-semibold text-noite">{quem}</span>, {quando(m.criada_em, hoje)}
              </p>
              <p
                className={`max-w-[88%] rounded-2xl px-4 py-2.5 whitespace-pre-wrap wrap-break-word sm:max-w-[75%] ${
                  minha ? "rounded-br-md bg-indigo-forte text-white" : "rounded-bl-md bg-nevoa text-noite"
                }`}
              >
                {m.texto}
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
