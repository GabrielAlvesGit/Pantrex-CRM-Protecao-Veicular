"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { useAberturaFeita } from "./capa";
import { PAGINAS } from "./paginas";

function ouvirRolagem(avisar: () => void) {
  window.addEventListener("scroll", avisar, { passive: true });
  return () => window.removeEventListener("scroll", avisar);
}

/** O banner já saiu da tela: a segunda seção está no alto */
function passouDoBanner() {
  const banner = document.querySelector(".banner-inicio, .banner-topo");
  return banner !== null && banner.getBoundingClientRect().bottom <= 0;
}

/** Transparente no alto da página, branco ao rolar sobre o banner ou com o menu aberto, e vidro da segunda seção em diante. */
export function Cabecalho() {
  const caminho = usePathname();
  const [aberto, setAberto] = useState(false);
  const rolou = useSyncExternalStore(ouvirRolagem, () => window.scrollY > 8, () => false);
  const passou = useSyncExternalStore(ouvirRolagem, passouDoBanner, () => false);
  const solido = rolou || aberto;
  // No início, o cabeçalho desce para a faixa escura do topo da capa (globals.css)
  const capa = caminho === "/";
  useAberturaFeita();

  return (
    <header
      data-solido={solido || undefined}
      data-vidro={(passou && !aberto) || undefined}
      data-capa={capa || undefined}
      className="cabecalho depois-da-abertura group/cabecalho fixed inset-x-0 top-0 z-20 border-b border-transparent text-white data-solido:border-linha data-solido:bg-papel data-solido:text-noite"
      onKeyDown={(e) => e.key === "Escape" && setAberto(false)}
    >
      <div className="mx-auto grid h-18 max-w-6xl grid-cols-[1fr_auto] items-center gap-6 px-6 md:grid-cols-[1fr_auto_1fr]">
        <Link href="/" aria-label="Pantrex, página inicial" onClick={() => setAberto(false)} className="relative w-fit">
          <Image src="/marca/logo.svg" alt="" width={154} height={36} unoptimized
            className="suave opacity-0 group-data-solido/cabecalho:opacity-100" />
          <Image src="/marca/logo-claro.svg" alt="" width={154} height={36} priority unoptimized
            className="suave absolute inset-0 group-data-solido/cabecalho:opacity-0" />
        </Link>

        {/* O menu no centro, com a página atual numa pílula; o Entrar à direita */}
        <nav aria-label="Principal" className="hidden md:block">
          <ul className="flex items-center gap-1 rounded-full">
            {PAGINAS.map(({ href, nome }) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={caminho === href ? "page" : undefined}
                  className="suave block rounded-full px-4 py-2 font-medium text-white/80 hover:bg-white/10 hover:text-white aria-[current=page]:bg-white/15 aria-[current=page]:text-white group-data-solido/cabecalho:text-grafite group-data-solido/cabecalho:hover:bg-ceu-claro group-data-solido/cabecalho:hover:text-indigo-forte group-data-solido/cabecalho:aria-[current=page]:bg-ceu-claro group-data-solido/cabecalho:aria-[current=page]:text-indigo-forte"
                >
                  {nome}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center justify-self-end">
          <Link
            href="/painel"
            prefetch={false}
            className="suave hidden min-h-11 items-center rounded-full border border-white/45 px-6 font-semibold hover:border-white hover:bg-white hover:text-noite md:flex group-data-solido/cabecalho:border-noite/25 group-data-solido/cabecalho:hover:border-noite group-data-solido/cabecalho:hover:bg-noite group-data-solido/cabecalho:hover:text-white"
          >
            Entrar
          </Link>
          <button
            type="button"
            aria-expanded={aberto}
            aria-controls="menu-celular"
            onClick={() => setAberto(!aberto)}
            className="min-h-11 rounded-full border border-current px-5 font-semibold md:hidden"
          >
            {aberto ? "Fechar" : "Menu"}
          </button>
        </div>
      </div>

      <div
        id="menu-celular"
        inert={!aberto}
        className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-(--duracao) ease-(--curva) data-aberto:grid-rows-[1fr] md:hidden"
        data-aberto={aberto || undefined}
      >
        <nav aria-label="Principal" className="overflow-hidden">
          <ul className="border-t border-linha px-6 py-3">
            {PAGINAS.map(({ href, nome }) => (
              <li key={href}>
                <Link
                  href={href}
                  onClick={() => setAberto(false)}
                  aria-current={caminho === href ? "page" : undefined}
                  className="block py-3.5 text-lg font-medium aria-[current=page]:text-indigo-forte"
                >
                  {nome}
                </Link>
              </li>
            ))}
            <li className="border-t border-linha pt-4 pb-2">
              <Link href="/painel" prefetch={false} className="flex min-h-11 items-center justify-center rounded-full bg-noite font-semibold text-white">
                Entrar
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
