"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { COTACAO_DO_SITE } from "@/components/site/paginas";
import { Icone } from "@/components/ui/icone";

/** Gravado quando a janela abre: a novidade não volta a abrir sozinha naquele navegador. */
const NOVIDADE_VISTA = "pantrex-novidade-vista";

/** O Safari do iPhone põe o vídeo em tela cheia com estas duas, fora da API de tela cheia. */
type VideoDoIphone = HTMLVideoElement & { webkitDisplayingFullscreen?: boolean; webkitExitFullscreen?: () => void };

/**
 * A janela "Estamos de cara nova" (RF59): o recado de que a cotação, o plano e o pagamento agora são pelo
 * site, com o vídeo do caminho do cliente embaixo. Abre sozinha na primeira visita, quando a capa termina de
 * entrar, e pelo "Como funciona" do banner, que já toca o vídeo. O vídeo só baixa no play (preload="none") e,
 * sem um toque, o navegador não deixa tocar com som: a janela que abre sozinha espera o play. No fim do vídeo,
 * o "Pedir minha cotação" ganha o anel do sol e o foco.
 */
export function VideoDoBanner({ abrirSozinho = false }: { abrirSozinho?: boolean }) {
  const janela = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const play = useRef<HTMLButtonElement>(null);
  const cotacao = useRef<HTMLAnchorElement>(null);
  const titulo = useId();
  const recado = useId();
  const [aberto, setAberto] = useState(false);
  const [comecou, setComecou] = useState(false);
  const [terminou, setTerminou] = useState(false);

  useEffect(() => {
    if (!aberto) return;
    const antes = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = antes;
    };
  }, [aberto]);

  // Na primeira visita, abre quando a capa termina de entrar (o sol, o menu e os textos levam uns 1,9 s)
  useEffect(() => {
    if (!abrirSozinho || jaViu()) return;
    const espera = matchMedia("(prefers-reduced-motion: reduce)").matches ? 300 : 1900;
    const t = window.setTimeout(() => {
      const d = janela.current;
      // Quem já abriu pelo Como funciona nesse meio-tempo não vê a janela de novo
      if (!d || d.open || jaViu()) return;
      marcarVista();
      d.showModal();
      setAberto(true);
      play.current?.focus();
    }, espera);
    return () => window.clearTimeout(t);
  }, [abrirSozinho]);

  function abrir() {
    marcarVista();
    janela.current?.showModal();
    setAberto(true);
    const v = video.current;
    if (!v) return;
    if (v.ended) v.currentTime = 0;
    // Se o navegador não deixar tocar sozinho, o vídeo fica parado na capa, com o play à mostra
    v.play().catch(() => {});
  }

  function comecouATocar() {
    // O play some quando o vídeo começa: o foco que estava nele passa para o vídeo, que ganha os controles
    const focoNoPlay = document.activeElement === play.current;
    setComecou(true);
    setTerminou(false);
    if (focoNoPlay) requestAnimationFrame(() => video.current?.focus());
  }

  function acabou() {
    setTerminou(true);
    // Quem assistiu em tela cheia volta para a janela, onde está o próximo passo
    const focar = () => cotacao.current?.focus();
    const v = video.current as VideoDoIphone | null;
    if (document.fullscreenElement) {
      document.exitFullscreen().then(focar, focar);
      return;
    }
    if (v?.webkitDisplayingFullscreen) v.webkitExitFullscreen?.();
    focar();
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
          <IconePlay />
        </span>
        Como funciona
      </button>

      <dialog
        ref={janela}
        aria-labelledby={titulo}
        aria-describedby={recado}
        onClose={() => {
          video.current?.pause();
          setAberto(false);
        }}
        onClick={(e) => e.target === janela.current && fechar()}
        className="janela-que-surge m-auto max-h-dvh max-w-none overflow-visible bg-transparent p-0 text-noite backdrop:bg-noite/90 backdrop:backdrop-blur-md"
      >
        <div className="flex flex-col items-center gap-4 p-4">
          <div className="max-w-[22rem] text-center text-papel">
            <h2 id={titulo} className="text-2xl font-bold text-balance md:text-3xl">
              Estamos de cara nova
            </h2>
            <p id={recado} className="mt-1.5 leading-snug text-pretty text-ceu-claro">
              Agora você faz a cotação numa conversa rápida, monta o seu plano e paga no Pix ou no cartão, tudo aqui
              no site.
            </p>
          </div>
          <div className="relative">
            <video
              ref={video}
              src="/videos/como-funciona.mp4"
              poster={aberto ? "/videos/como-funciona.jpg" : undefined}
              controls={comecou}
              playsInline
              preload="none"
              onPlay={comecouATocar}
              onEnded={acabou}
              className="block aspect-9/16 h-[min(64dvh,calc(100dvh-17rem),40rem)] max-w-[calc(100vw-2rem)] rounded-cartao bg-noite object-contain"
            />
            {!comecou && (
              <button
                ref={play}
                type="button"
                onClick={() => video.current?.play().catch(() => {})}
                className="group/play absolute inset-0 flex cursor-pointer items-end justify-center rounded-cartao pb-[12%] outline-none"
              >
                {/* A capa inteira toca o vídeo; o anel do foco fica na pílula, o próximo passo */}
                <span className="flex items-center gap-3 rounded-full bg-papel py-1.5 pr-5 pl-1.5 font-semibold text-noite shadow-lg group-hover/play:bg-ceu-claro group-focus-visible/play:outline-3 group-focus-visible/play:outline-offset-3 group-focus-visible/play:outline-sol">
                  <span aria-hidden="true" className="grid size-10 place-items-center rounded-full bg-sol">
                    <IconePlay />
                  </span>
                  Assistir ao vídeo
                </span>
              </button>
            )}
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
            ref={cotacao}
            href={COTACAO_DO_SITE}
            onClick={fechar}
            className={`flex min-h-13 items-center gap-3 rounded-full bg-papel py-1.5 pr-1.5 pl-6 font-semibold text-noite hover:bg-ceu-claro${terminou ? " anel-do-proximo" : ""}`}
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

function IconePlay() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 fill-current">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
    </svg>
  );
}

function jaViu() {
  try {
    return window.localStorage.getItem(NOVIDADE_VISTA) !== null;
  } catch {
    return true; // sem armazenamento, não dá para saber: melhor não abrir sozinha a cada visita
  }
}

function marcarVista() {
  try {
    window.localStorage.setItem(NOVIDADE_VISTA, "vista");
  } catch {
    // sem armazenamento: nada a guardar
  }
}
