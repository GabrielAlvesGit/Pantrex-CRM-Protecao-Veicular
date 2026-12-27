"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const CHAVE = "pantrex-cookies";

function ouvirArmazenamento(avisar: () => void) {
  window.addEventListener("storage", avisar);
  window.addEventListener(CHAVE, avisar);
  return () => {
    window.removeEventListener("storage", avisar);
    window.removeEventListener(CHAVE, avisar);
  };
}

function jaAceitou(): boolean {
  try {
    return window.localStorage.getItem(CHAVE) === "aceito";
  } catch {
    return false;
  }
}

/**
 * Aviso de cookies. Quem aceita não vê de novo; quem fecha sem aceitar vê na próxima visita.
 * Aberto, o aviso ocupa o lugar do botão redondo (nunca os dois juntos); fechado, só o botão fica,
 * menos nas telas com barra fixa embaixo, onde ele taparia o botão da barra.
 */
export function Cookies() {
  // null: a pessoa ainda não mexeu, e quem decide é o que está guardado
  const [escolhido, setEscolhido] = useState<boolean | null>(null);
  // No servidor não dá para saber: começa fechado, para não piscar na tela de quem já aceitou
  const aceito = useSyncExternalStore(ouvirArmazenamento, jaAceitou, () => true);
  const aberto = escolhido ?? !aceito;
  const bolha = useRef<HTMLButtonElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  // Quem fecha pelo teclado continua no botão redondo, e não volta ao começo da página
  const devolverFoco = useRef(false);

  useEffect(() => {
    if (!aberto && devolverFoco.current) bolha.current?.focus();
    devolverFoco.current = false;
  }, [aberto]);

  function fechar() {
    devolverFoco.current = caixa.current?.contains(document.activeElement) ?? false;
    setEscolhido(false);
  }

  function guardar(aceitar: boolean) {
    try {
      if (aceitar) window.localStorage.setItem(CHAVE, "aceito");
      else window.localStorage.removeItem(CHAVE);
      window.dispatchEvent(new Event(CHAVE));
    } catch {
      // Navegador sem armazenamento: só fecha, e o aviso volta na próxima visita
    }
    fechar();
  }

  return (
    <div
      className="depois-da-abertura fixed right-3 bottom-3 z-30 sm:right-5 sm:bottom-5"
      onKeyDown={(e) => e.key === "Escape" && aberto && fechar()}
    >
      {aberto ? (
        <div
          ref={caixa}
          id="caixa-cookies"
          role="dialog"
          aria-label="Cookies"
          className="w-[calc(100vw-1.5rem)] rounded-2xl border border-linha bg-papel p-4 text-noite shadow-xl sm:w-80"
        >
          {/* Curto de propósito: o aviso não pode esconder o pedido de cotação da capa */}
          <p className="text-sm leading-relaxed text-grafite">
            <strong className="font-titulo font-bold text-noite">Cookies:</strong> usamos só o necessário, e nada acompanha a sua
            navegação.{" "}
            <Link href="/politica-de-cookies" className="font-semibold text-indigo-forte underline underline-offset-4">
              Saiba mais<span className="sr-only"> na política de cookies</span>
            </Link>
          </p>
          <div className="mt-3 flex items-center justify-end gap-2">
            {aceito ? (
              <>
                <button
                  type="button"
                  onClick={() => guardar(false)}
                  className="min-h-10 rounded-full border border-linha px-4 text-sm font-semibold hover:border-indigo"
                >
                  Esquecer minha escolha
                </button>
                <button
                  type="button"
                  onClick={fechar}
                  className="min-h-10 rounded-full bg-noite px-5 text-sm font-semibold text-white hover:bg-indigo-forte"
                >
                  Fechar
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={fechar}
                  className="min-h-10 rounded-full border border-linha px-4 text-sm font-semibold hover:border-indigo"
                >
                  Agora não
                </button>
                <button
                  type="button"
                  onClick={() => guardar(true)}
                  className="min-h-10 rounded-full bg-indigo-forte px-5 text-sm font-semibold text-white hover:bg-indigo-fundo"
                >
                  Aceitar
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <button
          ref={bolha}
          type="button"
          aria-label="Aviso de cookies"
          onClick={() => setEscolhido(true)}
          className="some-com-barra-fixa grid size-13 place-items-center rounded-full border border-white/15 bg-noite text-sol shadow-lg hover:bg-indigo-forte hover:text-white"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-6 fill-none stroke-current stroke-[1.8]">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 12a9 9 0 1 1-9-9c.3 1.7 1.6 3 3.3 3.3.3 1.7 1.6 3 3.3 3.3.2 1 .4 1.6.4 2.4Z"
            />
            <circle cx="9" cy="10" r="1" fill="currentColor" stroke="none" />
            <circle cx="13.5" cy="15" r="1" fill="currentColor" stroke="none" />
            <circle cx="8.5" cy="15.5" r="1" fill="currentColor" stroke="none" />
            <circle cx="15" cy="11" r="0.8" fill="currentColor" stroke="none" />
          </svg>
        </button>
      )}
    </div>
  );
}
