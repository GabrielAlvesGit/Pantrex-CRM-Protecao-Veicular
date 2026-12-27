"use client";

import { useEffect, useState, type ReactNode } from "react";

// Vale até a página ser recarregada: quem volta para o início navegando não vê a abertura de novo
let jaAbriu = false;

// A capa que está na tela, para a abertura recomeçar sem recarregar a página
let capaNaTela: HTMLElement | null = null;

const guardarACapa = (capa: HTMLElement | null) => {
  capaNaTela = capa;
  return () => {
    if (capaNaTela === capa) capaNaTela = null;
  };
};

/** Chamado pelo cabeçalho, que está em todas as páginas do site: a abertura é só de quem chega pelo início. */
export function useAberturaFeita() {
  useEffect(() => {
    jaAbriu = true;
  }, []);
}

/**
 * A abertura de novo, como numa página recém-carregada: o sol vem de perto, o menu e os textos aparecem e o
 * carro chega pela curva. É para depois do vídeo da janela "Estamos de cara nova" (RF59), que abre no meio
 * da abertura e cobre o fim dela. Tirar e repor o data-abrir recomeça as animações do globals.css, e a leitura
 * do tamanho no meio faz o navegador ver a troca. Com menos movimento pedido, não há animação e nada muda.
 */
export function reabrirACapa() {
  const capa = capaNaTela;
  if (!capa) return;
  capa.removeAttribute("data-abrir");
  void capa.offsetWidth;
  capa.setAttribute("data-abrir", "");
}

/**
 * A capa do início: o painel com o amanhecer da marca, a uma margem da borda da tela, na cor da página.
 * Na chegada, o sol vem de perto e recua até encaixar; depois aparecem menu e textos. A aba, os degraus
 * e o movimento estão no globals.css.
 */
export function Capa({ children }: { children: ReactNode }) {
  const [abrir] = useState(() => !jaAbriu);

  return (
    <section ref={guardarACapa} data-abrir={abrir || undefined} className="banner-inicio p-(--margem-da-capa)">
      <div className="painel-da-capa relative isolate flex flex-col overflow-hidden bg-linear-to-tr from-indigo from-35% to-indigo-fundo text-white">
        {children}
      </div>
    </section>
  );
}
