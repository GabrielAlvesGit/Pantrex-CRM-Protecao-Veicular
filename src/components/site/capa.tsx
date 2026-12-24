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
 * A capa do início: uma moldura com a foto, a uma margem da borda da tela, recortada no alto pela aba
 * do menu e embaixo pelos números. Na chegada, a foto vem de perto e recua até encaixar; depois aparecem
 * menu, textos e cartão. O movimento e os recortes estão no globals.css.
 */
export function Capa({ children }: { children: ReactNode }) {
  const [abrir] = useState(() => !jaAbriu);

  return (
    <section data-abrir={abrir || undefined} className="banner-inicio p-(--margem-da-capa)">
      <div className="moldura-da-capa relative isolate overflow-hidden rounded-[1.75rem] rounded-bl-none bg-noite text-white md:rounded-[2.25rem] md:rounded-bl-none">
        {children}
      </div>
    </section>
  );
}
