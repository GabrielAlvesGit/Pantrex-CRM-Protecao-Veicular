import Link from "next/link";
import { Capa } from "@/components/site/capa";
import { CoberturasInclusas } from "@/components/site/coberturas-inclusas";
import { Degrau } from "@/components/site/degrau";
import { Glossario } from "@/components/site/glossario";
import { ListaDePlanos } from "@/components/site/lista-de-planos";
import { SecaoAnimada } from "@/components/site/secao-animada";
import { listarPlanos, listarRegionais } from "@/infrastructure/supabase/catalogo";

/** O formulário do site: o pedido cai direto no funil de vendas, com a origem registrada */
const FORMULARIO_DO_SITE = "/f/cotacao";

export default async function Inicio() {
  const [planos, regionais] = await Promise.all([listarPlanos(), listarRegionais()]);
  const estados = new Set(regionais.flatMap((r) => r.ufs)).size;
  const maisCompleto = planos.reduce<(typeof planos)[number] | undefined>(
    (maior, p) => (!maior || p.servicos.length > maior.servicos.length ? p : maior),
    undefined,
  );

  const numeros = [
    { valor: planos.length, nome: planos.length === 1 ? "plano" : "planos" },
    { valor: estados, nome: "estados atendidos" },
    ...(maisCompleto ? [{ valor: maisCompleto.servicos.length, nome: `serviços no ${maisCompleto.nome}` }] : []),
  ];

  return (
    <>
      <Capa>
        {/* O amanhecer da marca: o sol nasce embaixo, como a estrada, e o carro chega pelo alto da curva */}
        <div aria-hidden="true" className="cena-da-capa pointer-events-none absolute inset-0 -z-10">
          <div className="horizonte">
            <div className="volta absolute inset-0">
              <svg viewBox="0 0 220 84" className="absolute bottom-full left-1/2 w-36 -translate-x-1/2 md:w-56">
                <path
                  className="fill-papel"
                  d="M14 66c-6 0-9-4-9-9V46c0-7 4-11 11-12l27-4 22-18c5-4 11-6 18-6h41c8 0 15 3 21 8l21 18 34 5c10 2 15 8 15 17v5c0 5-3 7-8 7Z"
                />
                <path className="fill-indigo-fundo" d="M57 31 73 18c3-3 7-4 11-4h15v17Zm50-17h17c5 0 10 2 14 5l13 12h-44Z" />
                <path className="fill-sol" d="M203 41c5 1 9 4 9 9h-11c-3 0-5-2-5-5s3-5 7-4Z" />
                <g className="fill-noite">
                  <circle cx="53" cy="66" r="17" />
                  <circle cx="165" cy="66" r="17" />
                </g>
                <g className="fill-ceu">
                  <circle cx="53" cy="66" r="7" />
                  <circle cx="165" cy="66" r="7" />
                </g>
              </svg>
            </div>
          </div>
        </div>

        {/* A faixa do menu, na cor da página, entra no painel num degrau depois da aba com o logo */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 flex h-(--altura-do-menu)">
          <div className="aba-da-marca shrink-0" />
          <Degrau lado="cima" />
          <div className="-ml-px flex-1 bg-papel" />
        </div>
        <div aria-hidden="true" className="canto-da-faixa" />

        <div className="mx-auto w-full max-w-6xl px-6 pt-28 pb-36 lg:pt-40">
          <div className="banner-texto depois-da-abertura max-w-xl">
            <p className="flex items-center gap-2.5 text-sm font-semibold tracking-wide text-white">
              <span aria-hidden="true" className="size-2.5 rounded-full bg-sol ring-4 ring-sol/25" />
              Proteção veicular para carro e moto
            </p>
            <h1 className="mt-4 text-[2.5rem] leading-[1.02] font-bold text-balance md:text-7xl">
              Proteção pra seguir viagem.
            </h1>
            <p className="mt-5 max-w-md text-lg text-white/90">
              Preço claro desde a primeira conversa, com um consultor da sua região do começo ao fim.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              {/* O pedido do site cai direto no funil de vendas, com a origem registrada */}
              <Link
                href={FORMULARIO_DO_SITE}
                className="flex min-h-13 items-center gap-3 rounded-full bg-papel py-1.5 pr-1.5 pl-6 font-semibold text-noite hover:bg-ceu-claro"
              >
                Pedir minha cotação
                <span aria-hidden="true" className="grid size-10 place-items-center rounded-full bg-sol text-noite">
                  <svg viewBox="0 0 24 24" className="size-4 fill-none stroke-current stroke-2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M7 17 17 7M9 7h8v8" />
                  </svg>
                </span>
              </Link>
              <Link href="/como-funciona" className="group/link flex items-center gap-3 py-2 font-semibold">
                <span
                  aria-hidden="true"
                  className="suave grid size-11 place-items-center rounded-full border border-white/50 group-hover/link:border-white group-hover/link:bg-white group-hover/link:text-noite"
                >
                  <svg viewBox="0 0 24 24" className="size-4 fill-current">
                    <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
                  </svg>
                </span>
                Como funciona
              </Link>
            </div>
          </div>
        </div>

        <div className="recorte-dos-numeros">
          <dl className="flex bg-papel pt-4 pr-1 pb-3.5 pl-4 text-noite md:pt-5 md:pr-2 md:pb-4 md:pl-8">
            {numeros.map(({ valor, nome }) => (
              <div key={nome} className="depois-da-abertura flex flex-col-reverse border-l border-linha px-3.5 first:border-0 first:pl-0 md:px-7">
                <dt className="mt-0.5 max-w-20 text-xs leading-snug text-grafite md:max-w-none md:text-sm">{nome}</dt>
                <dd className="font-titulo text-2xl font-bold md:text-3xl">{valor}</dd>
              </div>
            ))}
          </dl>
          <Degrau lado="baixo" />
        </div>
      </Capa>

      <CoberturasInclusas />

      <SecaoAnimada className="bg-areia/50 border-y border-linha/50">
        <div className="mx-auto max-w-6xl px-6 py-20 md:py-28">
          <h2 className="max-w-xl text-4xl font-bold text-balance">Três valores, sem letra miúda</h2>
          <p className="mt-4 mb-12 max-w-lg text-lg text-grafite">
            É tudo o que você precisa entender para comparar uma proposta.
          </p>
          <Glossario />
        </div>
      </SecaoAnimada>

      <SecaoAnimada className="mx-auto max-w-6xl px-6 py-20 md:py-28">
        <h2 className="text-4xl font-bold">Escolha pelo seu dia a dia</h2>
        <ListaDePlanos planos={planos.map(({ id, nome, descricao }) => ({ id, nome, descricao }))} />
      </SecaoAnimada>
    </>
  );
}
