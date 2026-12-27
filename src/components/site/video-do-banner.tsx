"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { reabrirACapa } from "@/components/site/capa";
import { COTACAO_DO_SITE } from "@/components/site/paginas";
import { Icone } from "@/components/ui/icone";

/** Gravado no fim do vídeo: quem já assistiu uma vez inteira fecha a janela quando quiser. */
const ASSISTIU = "pantrex-video-assistido";

/** O Safari do iPhone põe o vídeo em tela cheia com estas duas, fora da API de tela cheia. */
type VideoDoIphone = HTMLVideoElement & { webkitDisplayingFullscreen?: boolean; webkitExitFullscreen?: () => void };

/**
 * O X da janela. "sem": a pessoa já assistiu até o fim neste navegador e fecha quando quiser. Na primeira vez,
 * "travado" até o fim do vídeo, "avisado" quando ela tenta fechar antes e "liberado" quando o vídeo termina.
 */
type Trava = "sem" | "travado" | "avisado" | "liberado";

/**
 * A janela "Estamos de cara nova" (RF59): o recado de que a cotação, o plano e o pagamento agora são pelo
 * site, com o vídeo do caminho do cliente embaixo. Abre sozinha a cada visita ao início, quando a capa termina
 * de entrar, e pelo "Como funciona" do banner, que já toca o vídeo. Na primeira vez, o X fica cinza até o fim
 * do vídeo, e o Esc e um toque fora também esperam; o Pedir minha cotação leva à conversa a qualquer momento.
 * O vídeo só baixa no play (preload="none") e, sem um toque, o navegador não deixa tocar com som: a janela que
 * abre sozinha espera o play. No fim do vídeo, o X libera e o "Pedir minha cotação" ganha o anel do sol e o foco.
 * Fechada depois do vídeo inteiro (X, Esc ou toque fora), a capa abre de novo, como numa página recém-carregada:
 * a janela cobriu o fim da abertura. Pelo Pedir minha cotação, não, porque a pessoa vai para a conversa.
 */
export function VideoDoBanner({ abrirSozinho = false }: { abrirSozinho?: boolean }) {
  const janela = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const play = useRef<HTMLButtonElement>(null);
  const cotacao = useRef<HTMLAnchorElement>(null);
  const abriuNestaVisita = useRef(false);
  const paraACotacao = useRef(false);
  const titulo = useId();
  const recado = useId();
  const aviso = useId();
  const [aberto, setAberto] = useState(false);
  const [comecou, setComecou] = useState(false);
  const [terminou, setTerminou] = useState(false);
  const [trava, setTrava] = useState<Trava>("sem");
  const travado = trava === "travado" || trava === "avisado";

  useEffect(() => {
    if (!aberto) return;
    const antes = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = antes;
    };
  }, [aberto]);

  // A cada visita ao início, abre quando a capa termina de entrar (o sol, o menu e os textos levam uns 1,9 s)
  useEffect(() => {
    if (!abrirSozinho) return;
    const espera = matchMedia("(prefers-reduced-motion: reduce)").matches ? 300 : 1900;
    const t = window.setTimeout(() => {
      const d = janela.current;
      // Quem abriu pelo Como funciona nesse meio-tempo já viu a janela nesta visita
      if (!d || abriuNestaVisita.current) return;
      abriuNestaVisita.current = true;
      setTrava(jaAssistiu() ? "sem" : "travado");
      d.showModal();
      setAberto(true);
      play.current?.focus();
    }, espera);
    return () => window.clearTimeout(t);
  }, [abrirSozinho]);

  function abrir() {
    abriuNestaVisita.current = true;
    setTrava(jaAssistiu() ? "sem" : "travado");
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
    // Assistiu até o fim: o X libera agora e, nas próximas visitas, desde o começo
    marcarAssistido();
    setTrava((t) => (t === "sem" ? t : "liberado"));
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

  // Antes do fim, na primeira vez: nada fecha, e o aviso embaixo do vídeo acende
  function tentouFechar() {
    setTrava((t) => (t === "travado" ? "avisado" : t));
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
        onCancel={(e) => {
          if (!travado) return;
          e.preventDefault();
          tentouFechar();
        }}
        onClose={() => {
          video.current?.pause();
          setAberto(false);
          if (terminou && !paraACotacao.current) reabrirACapa();
          paraACotacao.current = false;
        }}
        onClick={(e) => {
          if (e.target !== janela.current) return;
          if (travado) tentouFechar();
          else fechar();
        }}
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
              // Sem o vídeo, não há o que esperar: o X libera
              onError={() => setTrava("sem")}
              className="block aspect-9/16 h-[min(64dvh,calc(100dvh-19rem),40rem)] max-w-[calc(100vw-2rem)] rounded-cartao bg-noite object-contain"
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
              onClick={travado ? tentouFechar : fechar}
              aria-label="Fechar o vídeo"
              aria-disabled={travado || undefined}
              aria-describedby={travado ? aviso : undefined}
              className={`suave absolute -top-3 -right-3 grid size-11 place-items-center rounded-full shadow-lg ${
                travado ? "cursor-not-allowed bg-grafite text-prata" : "cursor-pointer bg-papel hover:bg-ceu-claro"
              }`}
            >
              <Icone nome="fechar" className="size-5" />
            </button>
          </div>
          {trava !== "sem" && (
            <p
              id={aviso}
              aria-live="polite"
              className={`suave text-center text-sm ${trava === "avisado" ? "font-semibold text-sol" : "text-ceu-claro"}`}
            >
              {trava === "liberado" ? "Pronto: agora você já pode fechar." : "Você fecha o vídeo quando ele terminar."}
            </p>
          )}
          <Link
            ref={cotacao}
            href={COTACAO_DO_SITE}
            onClick={() => {
              paraACotacao.current = true;
              fechar();
            }}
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

function jaAssistiu() {
  try {
    return window.localStorage.getItem(ASSISTIU) !== null;
  } catch {
    return true; // sem armazenamento, não dá para lembrar: o X não fica preso a cada visita
  }
}

function marcarAssistido() {
  try {
    window.localStorage.setItem(ASSISTIU, "sim");
  } catch {
    // sem armazenamento: nada a guardar
  }
}
