import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { AoRolar } from "./ao-rolar";
import { TERMOS } from "./glossario";

/**
 * A vitrine dos três valores no início: um cartão por valor, com o canto recortado em volta do círculo,
 * e o quarto cartão leva à cotação. Todo cartão é um link para a conversa do site: quem quer saber
 * quanto fica a sua mensalidade, a sua adesão ou a sua participação descobre lá.
 * No computador, os cartões descem e sobem em onda e entram um depois do outro ao rolar a página;
 * no celular, deslizam para o lado e entram sem espera.
 */
export function TresValores({ cotacao }: { cotacao: string }) {
  return (
    <section className="py-20 md:py-28">
      <AoRolar className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-x-12 gap-y-6 px-6">
        <h2 className="text-[2.5rem] leading-[1.02] font-bold md:text-6xl">
          <span className="block">Três valores,</span>{" "}
          <span className="block">sem letra miúda</span>
        </h2>
        <div className="flex items-end gap-12">
          <p className="max-w-xs text-lg text-grafite">É tudo o que você precisa entender para comparar uma proposta.</p>
          <svg viewBox="0 0 48 48" aria-hidden="true" className="hidden size-14 shrink-0 fill-none stroke-noite stroke-[1.75] md:block">
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 10 38 38M38 16v22H16" />
          </svg>
        </div>
      </AoRolar>

      <ul className="mx-auto mt-14 flex max-w-7xl snap-x snap-mandatory scroll-px-6 gap-4 overflow-x-auto px-6 pb-4 [scrollbar-width:none] md:grid md:grid-cols-2 md:gap-6 md:overflow-visible md:pb-16 xl:grid-cols-4 xl:gap-5 xl:pb-32">
        {TERMOS.map((termo, i) => (
          <li key={termo.nome} className={`w-[82%] max-w-80 shrink-0 snap-start md:w-auto md:max-w-none ${ONDA[i]}`}>
            <Entrada ordem={i}>
              <Cartao fundo="bg-areia" circulo="border border-linha bg-papel text-noite group-hover:border-sol group-hover:bg-sol">
                <span className="self-start rounded-full bg-noite px-3 py-1.5 text-xs font-semibold text-papel">{termo.quando}</span>
                <div className="flex flex-1 items-center justify-center py-4">{ILUSTRACAO[termo.nome]}</div>
                <h3 className="font-titulo text-2xl font-bold">
                  <Ligacao href={cotacao}>
                    {termo.nome}
                    <span className="sr-only">: ver quanto fica a sua na cotação</span>
                  </Ligacao>
                </h3>
                <p className="mt-2 text-grafite">{termo.texto}</p>
              </Cartao>
            </Entrada>
          </li>
        ))}
        <li className={`w-[82%] max-w-80 shrink-0 snap-start md:w-auto md:max-w-none ${ONDA[3]}`}>
          <Entrada ordem={3}>
            <Cartao fundo="bg-indigo-forte" circulo="bg-sol text-noite group-hover:bg-papel">
              <div className="flex flex-1 items-center justify-center pt-8 pb-4">
                <IlustracaoDoConvite />
              </div>
              <h3 className="font-titulo text-2xl font-bold text-balance text-white">E os três valores do seu veículo?</h3>
              <p className="mt-2 text-ceu-claro">Responda umas perguntas rápidas e veja a mensalidade, a adesão e a participação dele.</p>
              <Ligacao
                href={cotacao}
                className="mt-5 inline-flex min-h-12 items-center self-start rounded-full bg-papel px-5 font-semibold text-noite group-hover:bg-ceu-claro"
              >
                Pedir minha cotação
              </Ligacao>
            </Cartao>
          </Entrada>
        </li>
      </ul>
    </section>
  );
}

/** Onde cada cartão fica na onda: o segundo e o quarto descem no tablet; no computador, alto, meio, baixo e meio */
const ONDA = ["", "md:translate-y-16 xl:translate-y-20", "xl:translate-y-32", "md:translate-y-16 xl:translate-y-12"];

/**
 * O cartão sobe e aparece quando entra na tela, como as coberturas acima. A espera entre um e outro vale só
 * do tablet em diante: no celular, quem desliza para o lado não espera. A onda fica no li, e a entrada
 * aqui dentro, para uma não desfazer a outra.
 */
function Entrada({ ordem, children }: { ordem: number; children: ReactNode }) {
  return (
    <AoRolar className="h-full md:delay-(--atraso)" style={{ "--atraso": `${ordem * 120}ms` } as CSSProperties}>
      {children}
    </AoRolar>
  );
}

function Cartao({ fundo, circulo, children }: { fundo: string; circulo: string; children: ReactNode }) {
  return (
    <div className="group relative isolate flex h-full min-h-[25rem] flex-col p-5">
      <div aria-hidden="true" className={`cartao-recortado absolute inset-0 -z-10 rounded-[1.75rem] ${fundo}`} />
      <span aria-hidden="true" className={`suave absolute top-0 right-0 grid size-13 place-items-center rounded-full ${circulo}`}>
        <svg viewBox="0 0 24 24" className="size-4 fill-none stroke-current stroke-2">
          <path strokeLinecap="round" strokeLinejoin="round" d="M7 17 17 7M9 7h8v8" />
        </svg>
      </span>
      {children}
    </div>
  );
}

/** O link do cartão: cobre o cartão inteiro, e o foco do teclado contorna o cartão */
function Ligacao({ href, className = "", children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className={`suave after:absolute after:inset-0 after:rounded-[1.75rem] focus-visible:outline-none focus-visible:after:outline-3 focus-visible:after:outline-offset-4 focus-visible:after:outline-sol ${className}`}
    >
      {children}
    </Link>
  );
}

/** As ilustrações ocupam o cartão como a foto de um produto */
const TAMANHO = "w-full max-w-64 md:max-w-72 xl:max-w-none";

/** Todo mês: um calendário com os doze meses marcados */
function IlustracaoDaMensalidade() {
  const colunas = [70, 97, 123, 150];
  const linhas = [72, 98, 124];
  return (
    <svg viewBox="40 8 160 164" aria-hidden="true" className={TAMANHO}>
      <ellipse cx="120" cy="162" rx="70" ry="8" className="fill-noite/8" />
      <rect x="56" y="30" width="128" height="124" rx="16" className="fill-papel" />
      <path d="M56 46a16 16 0 0 1 16-16h96a16 16 0 0 1 16 16v14H56Z" className="fill-indigo-forte" />
      <rect x="86" y="18" width="9" height="24" rx="4.5" className="fill-noite" />
      <rect x="145" y="18" width="9" height="24" rx="4.5" className="fill-noite" />
      {linhas.flatMap((y, l) =>
        colunas.map((x, c) => (
          <g key={`${l}-${c}`}>
            <rect x={x} y={y} width="20" height="18" rx="5" className="fill-ceu-claro" />
            <circle cx={x + 10} cy={y + 9} r="3.5" className={l === 0 && c === 0 ? "fill-sol" : "fill-indigo-forte"} />
          </g>
        )),
      )}
    </svg>
  );
}

/** Uma vez: a carteirinha de quem passa a fazer parte, com o símbolo claro da marca (as cores de simbolo-claro.svg) */
function IlustracaoDaAdesao() {
  return (
    <svg viewBox="16 16 208 156" aria-hidden="true" className={TAMANHO}>
      <ellipse cx="120" cy="162" rx="82" ry="8" className="fill-noite/8" />
      <rect x="64" y="28" width="148" height="94" rx="14" className="fill-ceu" />
      <rect x="28" y="50" width="164" height="102" rx="14" className="fill-indigo-forte" />
      <g transform="translate(44 66) scale(0.62)">
        <path
          fillRule="evenodd"
          className="fill-white"
          d="M34 6a24 24 0 1 1-13 44.2V56a5.5 5.5 0 0 1-11 0V30A24 24 0 0 1 34 6ZM34 17a13 13 0 1 0 0 26 13 13 0 0 0 0-26Z"
        />
        <path className="fill-sol" d="M21.6 33.9a14.5 14.5 0 0 1 24.8 0A13 13 0 0 1 21.6 33.9Z" />
      </g>
      <rect x="100" y="74" width="72" height="10" rx="5" className="fill-papel" />
      <rect x="100" y="92" width="48" height="8" rx="4" className="fill-ceu" />
      <rect x="44" y="124" width="30" height="16" rx="4" className="fill-sol" />
      <rect x="136" y="128" width="40" height="8" rx="4" className="fill-ceu/60" />
    </svg>
  );
}

/** Só se precisar: o carro da marca e uma batida, o evento em que a participação entra */
function IlustracaoDaParticipacao() {
  return (
    <svg viewBox="8 70 228 104" aria-hidden="true" className={TAMANHO}>
      <ellipse cx="116" cy="160" rx="88" ry="8" className="fill-noite/8" />
      <g transform="translate(14 80) scale(0.9)">
        <Carro corpo="fill-indigo" vidros="fill-ceu-claro" calotas="fill-ceu-claro" />
      </g>
      <path
        className="fill-sol"
        d="M212 103 215.1 112.6 224 108 219.4 116.9 229 120 219.4 123.1 224 132 215.1 127.4 212 137 208.9 127.4 200 132 204.6 123.1 195 120 204.6 116.9 200 108 208.9 112.6Z"
      />
    </svg>
  );
}

/** A cotação: o carro chegando no alto do sol, como na capa */
function IlustracaoDoConvite() {
  return (
    <svg viewBox="20 40 200 110" aria-hidden="true" className={TAMANHO}>
      <circle cx="120" cy="196" r="96" className="fill-aurora stroke-sol" strokeWidth="6" />
      <g transform="translate(54 52) scale(0.6)">
        <Carro corpo="fill-papel" vidros="fill-indigo-fundo" calotas="fill-ceu" />
      </g>
    </svg>
  );
}

/** O carro da capa (viewBox 220 × 84), nas cores de quem o usa */
function Carro({ corpo, vidros, calotas }: { corpo: string; vidros: string; calotas: string }) {
  return (
    <>
      <path className={corpo} d="M14 66c-6 0-9-4-9-9V46c0-7 4-11 11-12l27-4 22-18c5-4 11-6 18-6h41c8 0 15 3 21 8l21 18 34 5c10 2 15 8 15 17v5c0 5-3 7-8 7Z" />
      <path className={vidros} d="M57 31 73 18c3-3 7-4 11-4h15v17Zm50-17h17c5 0 10 2 14 5l13 12h-44Z" />
      <path className="fill-sol" d="M203 41c5 1 9 4 9 9h-11c-3 0-5-2-5-5s3-5 7-4Z" />
      <g className="fill-noite">
        <circle cx="53" cy="66" r="17" />
        <circle cx="165" cy="66" r="17" />
      </g>
      <g className={calotas}>
        <circle cx="53" cy="66" r="7" />
        <circle cx="165" cy="66" r="7" />
      </g>
    </>
  );
}

const ILUSTRACAO: Record<(typeof TERMOS)[number]["nome"], ReactNode> = {
  Mensalidade: <IlustracaoDaMensalidade />,
  Adesão: <IlustracaoDaAdesao />,
  Participação: <IlustracaoDaParticipacao />,
};
