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
 * A capa do início: uma moldura escura, a uma margem da borda da tela, com a faixa do menu no alto, a
 * foto abaixo dela e os números recortando o canto de baixo. Na chegada, a foto vem de perto e recua
 * até encaixar; depois aparecem menu, textos e cartão. O movimento e o recorte estão no globals.css.
 */
export function Capa({ children }: { children: ReactNode }) {
  const [abrir] = useState(() => !jaAbriu);

  return (
    <section data-abrir={abrir || undefined} className="banner-inicio p-(--margem-da-capa)">
      <div className="moldura-da-capa relative isolate flex flex-col overflow-hidden rounded-[1.75rem] rounded-bl-none bg-noite text-white md:rounded-[2.25rem] md:rounded-bl-none">
        {children}
      </div>
    </section>
  );
}
