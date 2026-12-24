import Image from "next/image";
import Link from "next/link";
import { Capa } from "@/components/site/capa";
import { CoberturasInclusas } from "@/components/site/coberturas-inclusas";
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
        {/* A foto começa abaixo da faixa do menu, como um cartão dentro da moldura */}
        <div className="absolute inset-x-0 top-(--altura-do-menu) bottom-0 -z-10 overflow-hidden rounded-t-(--raio-do-recorte)">
          <Image
            src="/marca/sobre-estrada.jpg"
            alt=""
            fill
            priority
            sizes="100vw"
            className="foto-da-capa object-cover object-[58%_50%] md:object-[50%_72%]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-linear-to-b from-noite/85 via-noite/25 via-50% to-noite/75 md:bg-linear-to-r md:from-noite/90 md:via-noite/55 md:via-45% md:to-noite/0 md:to-80%"
          />
        </div>

        <div className="flex flex-1 flex-col justify-between md:block">
          <div className="mx-auto w-full max-w-6xl px-6 pt-28 md:pt-40">
            <div className="banner-texto depois-da-abertura max-w-xl">
              <p className="flex items-center gap-2.5 text-sm font-semibold tracking-wide text-ceu">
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
                <Link href="/planos" className="rounded-full bg-white px-7 py-3.5 font-semibold text-noite hover:bg-ceu-claro">
                  Conhecer os planos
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

          <aside
            aria-labelledby="titulo-cotacao"
            className="depois-da-abertura mx-3 mt-6 mb-38 rounded-3xl border border-white/15 bg-noite/55 p-5 backdrop-blur-xl md:absolute md:top-1/2 md:right-6 md:m-0 md:-translate-y-1/2 md:w-88 md:p-6"
          >
            <p className="text-xs font-semibold tracking-[0.14em] text-sol uppercase">Cotação sem compromisso</p>
            <h2 id="titulo-cotacao" className="mt-1.5 text-xl leading-tight font-bold md:mt-2 md:text-2xl">
              Seu preço pelo WhatsApp
            </h2>
            <p className="mt-2 hidden text-sm leading-relaxed text-white/85 md:block">
              Conte qual é o seu veículo e onde ele roda. Um consultor chama você com os planos e os valores.
            </p>
            <Link
              href={FORMULARIO_DO_SITE}
              className="mt-4 flex min-h-12 items-center justify-center gap-2 rounded-full bg-sol px-6 font-semibold text-noite hover:bg-sol-claro"
            >
              Pedir minha cotação
              <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 fill-none stroke-current stroke-2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-6-6 6 6-6 6" />
              </svg>
            </Link>
          </aside>
        </div>

        <dl className="recorte-dos-numeros depois-da-abertura flex text-noite">
          {numeros.map(({ valor, nome }) => (
            <div key={nome} className="flex flex-col-reverse border-l border-linha px-3.5 first:border-0 first:pl-0 md:px-7">
              <dt className="mt-0.5 max-w-20 text-xs leading-snug text-grafite md:max-w-none md:text-sm">{nome}</dt>
              <dd className="font-titulo text-2xl font-bold md:text-3xl">{valor}</dd>
            </div>
          ))}
        </dl>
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
