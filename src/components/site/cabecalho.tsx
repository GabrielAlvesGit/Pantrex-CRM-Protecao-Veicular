"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icone, type NomeDoIcone } from "@/components/ui/icone";
import { useAberturaFeita } from "./capa";
import { PAGINAS } from "./paginas";

// A área do cliente fica no Entrar, junto com o painel da equipe; o rodapé continua com todas as páginas
const MENU = PAGINAS.filter(({ href }) => href !== "/conta");

/** As duas portas de entrada: o cliente acompanha o pedido, e a equipe trabalha no painel */
const ENTRADAS: { href: string; nome: string; icone: NomeDoIcone }[] = [
  { href: "/conta", nome: "Área do cliente", icone: "cliente" },
  { href: "/painel", nome: "Painel da equipe", icone: "usuarios" },
];

/** `grande`: no menu do celular, do tamanho dos outros itens para o dedo */
function OpcoesDeEntrar({ aoEscolher, grande = false }: { aoEscolher: () => void; grande?: boolean }) {
  return (
    <ul className="space-y-0.5">
      {ENTRADAS.map(({ href, nome, icone }) => (
        <li key={href}>
          <Link
            href={href}
            prefetch={false}
            onClick={aoEscolher}
            className={`suave flex items-center gap-2.5 rounded-lg px-2.5 font-semibold text-noite hover:bg-ceu-claro focus-visible:bg-ceu-claro ${grande ? "min-h-12 text-base" : "min-h-11 text-sm"}`}
          >
            <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full bg-nevoa text-indigo-forte ${grande ? "size-9" : "size-8"}`}>
              <Icone nome={icone} className={grande ? "size-5" : "size-4"} />
            </span>
            {nome}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ouvirRolagem(avisar: () => void) {
  window.addEventListener("scroll", avisar, { passive: true });
  return () => window.removeEventListener("scroll", avisar);
}

/** O banner já saiu da tela: a segunda seção está no alto */
function passouDoBanner() {
  const banner = document.querySelector(".banner-inicio, .banner-topo");
  return banner !== null && banner.getBoundingClientRect().bottom <= 0;
}

// No início, a barra desce quando a capa sai da tela e fica no alto até a página voltar ao topo:
// quem sobe a tela vê o menu na hora, e não só quando chega lá em cima
let barraDescida = false;
function barraNoAlto() {
  if (passouDoBanner()) barraDescida = true;
  else if (window.scrollY <= 8) barraDescida = false;
  return barraDescida;
}

/**
 * Transparente no alto da página, branco ao rolar sobre o banner ou com o menu aberto, e vidro da segunda
 * seção em diante. No início, o menu fica na faixa da capa e rola junto; a barra inteira só desce quando
 * a capa sai da tela, e volta para a faixa quando a página chega ao topo.
 */
export function Cabecalho() {
  // Quando o Vercel refaz o início estático (de hora em hora), o servidor lê o caminho como "/index", e o
  // navegador, como "/". Sem igualar os dois, o cabeçalho sai do servidor sem o data-capa, com o menu
  // branco na faixa branca, e a hidratação não corrige atributos
  const lido = usePathname();
  const caminho = lido === "/index" ? "/" : lido;
  const [aberto, setAberto] = useState(false);
  const rolou = useSyncExternalStore(ouvirRolagem, () => window.scrollY > 8, () => false);
  const passou = useSyncExternalStore(ouvirRolagem, passouDoBanner, () => false);
  const descida = useSyncExternalStore(ouvirRolagem, barraNoAlto, () => false);
  // No início, o cabeçalho desce para a faixa do menu, no alto da capa (globals.css)
  const capa = caminho === "/";
  const naCapa = capa && !descida;
  const solido = aberto || (rolou && !naCapa);
  useAberturaFeita();

  // Entrar: abre ao passar o mouse e fecha ao sair dele; com clique, toque ou teclado, fica aberto até
  // escolher, clicar fora, sair com o Tab ou apertar Esc
  const [entrar, setEntrar] = useState<"mouse" | "fixo" | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const saida = useRef<number | undefined>(undefined);
  const fecharEntrar = () => {
    window.clearTimeout(saida.current);
    setEntrar(null);
  };
  useEffect(() => {
    if (!entrar) return;
    const fora = (e: PointerEvent) => {
      if (!caixa.current?.contains(e.target as Node)) setEntrar(null);
    };
    document.addEventListener("pointerdown", fora);
    return () => document.removeEventListener("pointerdown", fora);
  }, [entrar]);
  useEffect(() => {
    const timer = saida;
    return () => window.clearTimeout(timer.current);
  }, []);

  return (
    <header
      data-solido={solido || undefined}
      data-vidro={(passou && !aberto) || undefined}
      data-capa={capa || undefined}
      data-na-capa={(naCapa && !aberto) || undefined}
      data-descida={(capa && descida) || undefined}
      className="cabecalho group/cabecalho fixed inset-x-0 top-0 z-20 border-b border-transparent text-white data-capa:text-noite data-na-capa:absolute data-solido:border-linha data-solido:bg-papel data-solido:text-noite"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        setAberto(false);
        if (!entrar) return;
        fecharEntrar();
        botao.current?.focus();
      }}
    >
      {/*
        O conteúdo aparece depois da abertura da capa. O efeito fica aqui, e não no header: o header troca de
        animação ao descer (globals.css), e a troca recomeçaria o efeito, com o menu sumido por quase 2 s.
      */}
      <div className="depois-da-abertura mx-auto grid h-18 max-w-6xl grid-cols-[1fr_auto] items-center gap-6 px-6 lg:grid-cols-[1fr_auto_1fr]">
        <Link href="/" aria-label="Pantrex, página inicial" onClick={() => setAberto(false)} className="relative w-fit">
          <Image src="/marca/logo.svg" alt="" width={154} height={36} unoptimized
            className="suave opacity-0 group-data-solido/cabecalho:opacity-100" />
          <Image src="/marca/logo-claro.svg" alt="" width={154} height={36} priority unoptimized
            className="suave absolute inset-0 group-data-solido/cabecalho:opacity-0" />
        </Link>

        {/*
          O menu no centro, com a página atual sublinhada; o Entrar à direita, com a seta num círculo, abre
          as duas entradas. No início, o menu fica na faixa branca da capa: escuro, como na barra.
        */}
        <nav aria-label="Principal" className="hidden lg:block">
          <ul className="flex items-center gap-10">
            {MENU.map(({ href, nome }) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={caminho === href ? "page" : undefined}
                  className="relative block py-2 font-medium text-white/75 after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-current after:transition-transform after:duration-(--duracao) hover:text-white hover:after:scale-x-100 aria-[current=page]:text-white aria-[current=page]:after:scale-x-100 group-data-capa/cabecalho:text-grafite group-data-capa/cabecalho:hover:text-noite group-data-capa/cabecalho:aria-[current=page]:text-indigo-forte group-data-solido/cabecalho:text-grafite group-data-solido/cabecalho:hover:text-noite group-data-solido/cabecalho:aria-[current=page]:text-indigo-forte"
                >
                  {nome}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center justify-self-end">
          <div
            ref={caixa}
            className="relative hidden lg:block"
            onPointerEnter={(e) => {
              if (e.pointerType !== "mouse") return;
              window.clearTimeout(saida.current);
              setEntrar((v) => v ?? "mouse");
            }}
            onPointerLeave={(e) => {
              if (e.pointerType !== "mouse") return;
              window.clearTimeout(saida.current);
              saida.current = window.setTimeout(() => setEntrar((v) => (v === "mouse" ? null : v)), 200);
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setEntrar((v) => (v === "mouse" ? v : null));
            }}
          >
            <button
              ref={botao}
              type="button"
              aria-expanded={entrar !== null}
              aria-controls="menu-entrar"
              // Aberto pelo mouse, o clique fixa o menu; aberto pelo clique, o clique fecha
              onClick={() => setEntrar((v) => (v === "fixo" ? null : "fixo"))}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-full bg-papel py-1.5 pr-1.5 pl-5 font-semibold text-noite hover:bg-ceu-claro group-data-capa/cabecalho:bg-noite group-data-capa/cabecalho:text-white group-data-capa/cabecalho:hover:bg-indigo-forte group-data-solido/cabecalho:bg-noite group-data-solido/cabecalho:text-white group-data-solido/cabecalho:hover:bg-indigo-forte"
            >
              Entrar
              <span
                aria-hidden="true"
                className="grid size-8 place-items-center rounded-full bg-noite text-white group-data-capa/cabecalho:bg-papel group-data-capa/cabecalho:text-noite group-data-solido/cabecalho:bg-papel group-data-solido/cabecalho:text-noite"
              >
                {/* A seta de sempre; com as opções abertas, ela aponta para cima */}
                <svg
                  viewBox="0 0 24 24"
                  className={`size-4 fill-none stroke-current stroke-2 transition-[rotate] duration-(--duracao) ease-(--curva) motion-reduce:transition-none ${entrar ? "-rotate-45" : ""}`}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 17 17 7M9 7h8v8" />
                </svg>
              </span>
            </button>
            {/* O respiro de cima é parte do menu: o mouse passa do botão para as opções sem fechar */}
            <div id="menu-entrar" hidden={entrar === null} className="absolute top-full right-0 z-30 w-56 pt-2">
              <div className="rounded-2xl border border-linha bg-papel p-1.5 shadow-[0_16px_40px_rgb(22_25_41/0.16)]">
                <OpcoesDeEntrar aoEscolher={fecharEntrar} />
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-expanded={aberto}
            aria-controls="menu-celular"
            onClick={() => setAberto(!aberto)}
            className="min-h-11 rounded-full border border-current px-5 font-semibold lg:hidden"
          >
            {aberto ? "Fechar" : "Menu"}
          </button>
        </div>
      </div>

      <div
        id="menu-celular"
        inert={!aberto}
        className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-(--duracao) ease-(--curva) data-aberto:grid-rows-[1fr] lg:hidden"
        data-aberto={aberto || undefined}
      >
        <nav aria-label="Principal" className="overflow-hidden">
          <ul className="border-t border-linha px-6 py-3">
            {MENU.map(({ href, nome }) => (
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
            <li className="border-t border-linha pt-3 pb-1">
              <p className="px-3 pt-1 pb-1 text-sm font-semibold text-grafite">Entrar</p>
              <OpcoesDeEntrar grande aoEscolher={() => setAberto(false)} />
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
