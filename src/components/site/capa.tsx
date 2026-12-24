"use client";

import { useEffect, useState, type ReactNode } from "react";

// Vale até a página ser recarregada: quem volta para o início navegando não vê a abertura de novo
let jaAbriu = false;

/** Chamado pelo cabeçalho, que está em todas as páginas do site: a abertura é só de quem chega pelo início. */
export function useAberturaFeita() {
  useEffect(() => {
    jaAbriu = true;
  }, []);
}

/**
 * A capa do início: a moldura escura vai de borda a borda e, dentro dela, o painel com o amanhecer da
 * marca. Na chegada, o sol vem de perto e recua até encaixar; depois aparecem menu, textos e cartão.
 * A aba, os degraus e o movimento estão no globals.css.
 */
export function Capa({ children }: { children: ReactNode }) {
  const [abrir] = useState(() => !jaAbriu);

  return (
    <section data-abrir={abrir || undefined} className="banner-inicio bg-noite p-(--margem-da-capa)">
      <div className="painel-da-capa relative isolate flex flex-col overflow-hidden bg-linear-to-tr from-indigo from-35% to-indigo-fundo text-white">
        {children}
      </div>
    </section>
  );
}
