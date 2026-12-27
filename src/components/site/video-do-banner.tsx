"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { COTACAO_DO_SITE } from "@/components/site/paginas";
import { Icone } from "@/components/ui/icone";

/**
 * O "Como funciona" do banner: abre, sem sair da página, o vídeo do caminho do cliente, do pedido ao pagamento.
 * O vídeo só é baixado quando a pessoa abre (preload="none") e começa a tocar no próprio toque, como o celular exige.
 */
export function VideoDoBanner() {
  const janela = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    if (!aberto) return;
    const antes = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = antes;
    };
  }, [aberto]);

  function abrir() {
    janela.current?.showModal();
    setAberto(true);
    const v = video.current;
    if (!v) return;
    if (v.ended) v.currentTime = 0;
    // Se o navegador não deixar tocar sozinho, o vídeo fica parado na capa, com o play à mostra
    v.play().catch(() => {});
  }

  function fechar() {
    janela.current?.close();
  }

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        aria-haspopup="dialog"
        className="group/link flex cursor-pointer items-center gap-3 py-2 font-semibold"
      >
        <span
          aria-hidden="true"
          className="suave grid size-11 place-items-center rounded-full border border-white/50 group-hover/link:border-white group-hover/link:bg-white group-hover/link:text-noite"
        >
          <svg viewBox="0 0 24 24" className="size-4 fill-current">
            <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
          </svg>
        </span>
        Como funciona
      </button>

      <dialog
        ref={janela}
        aria-label="Vídeo: como funciona a Pantrex"
        onClose={() => {
          video.current?.pause();
          setAberto(false);
        }}
        onClick={(e) => e.target === janela.current && fechar()}
        className="m-auto max-h-dvh max-w-none overflow-visible bg-transparent p-0 text-noite backdrop:bg-noite/85"
      >
        <div className="flex flex-col items-center gap-4 p-4">
          <div className="relative">
            <video
              ref={video}
              src="/videos/como-funciona.mp4"
              poster={aberto ? "/videos/como-funciona.jpg" : undefined}
              controls
              playsInline
              preload="none"
              className="block aspect-9/16 h-[min(76dvh,46rem)] max-w-[calc(100vw-2rem)] rounded-cartao bg-noite object-contain"
            />
            <button
              type="button"
              onClick={fechar}
              aria-label="Fechar o vídeo"
              className="absolute -top-3 -right-3 grid size-11 cursor-pointer place-items-center rounded-full bg-papel shadow-lg hover:bg-ceu-claro"
            >
              <Icone nome="fechar" className="size-5" />
            </button>
          </div>
          <Link
            href={COTACAO_DO_SITE}
            onClick={fechar}
            className="flex min-h-13 items-center gap-3 rounded-full bg-papel py-1.5 pr-1.5 pl-6 font-semibold text-noite hover:bg-ceu-claro"
          >
            Pedir minha cotação
            <span aria-hidden="true" className="grid size-10 place-items-center rounded-full bg-sol text-noite">
              <svg viewBox="0 0 24 24" className="size-4 fill-none stroke-current stroke-2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M7 17 17 7M9 7h8v8" />
              </svg>
            </span>
          </Link>
        </div>
      </dialog>
    </>
  );
}
