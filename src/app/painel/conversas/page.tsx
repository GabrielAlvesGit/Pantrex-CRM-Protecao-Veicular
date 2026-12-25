import type { Metadata } from "next";
import Link from "next/link";
import { Pagina } from "@/components/painel/pagina";
import { Vazio } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { ComIcone, Icone } from "@/components/ui/icone";
import { type Funil, montarFunil, NOME_DA_ETAPA, ondeParou, primeiroNome, progressoDa } from "@/domain/conversa";
import { lerFunilDasConversas, listarFormularios } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { celularBr, dataHoraBr, linkDoWhatsapp } from "@/lib/formato";

export const metadata: Metadata = { title: "Conversas do site" };

const PERIODOS = [7, 30, 90] as const;
const um = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const pct = (parte: number, todo: number) => (todo ? Math.round((parte * 100) / todo) : 0);
const plural = (n: number, singular: string, varios: string) => (n === 1 ? singular : varios);

/** As três cores têm o mesmo sentido no resumo e no funil: seguiu, saiu sem deixar o celular, saiu depois dele */
const COR = { seguiu: "bg-indigo-forte", semCelular: "bg-ceu", comCelular: "bg-sol-forte" } as const;

/** RF42. Onde as pessoas param na conversa do site, e quem saiu no meio para o consultor chamar. Só o administrador. */
export default async function Conversas({ searchParams }: PageProps<"/painel/conversas">) {
  await exigirSessao("admin");
  const parametros = await searchParams;
  const formularios = await listarFormularios();
  const dias = PERIODOS.find((d) => String(d) === um(parametros.dias)) ?? 30;
  const formulario = formularios.find((f) => f.id === um(parametros.f)) ?? formularios.find((f) => f.ativo) ?? formularios[0];

  const descricao = "Até onde cada pessoa chegou na conversa de cotação do site, e quem saiu no meio.";
  if (!formulario) {
    return (
      <Pagina icone="conversa" titulo="Conversas do site" descricao={descricao}>
        <Vazio titulo="Nenhum formulário ainda">
          <p>A conversa do site nasce de um formulário. Crie um e mande o link para os clientes.</p>
          <BotaoLink href="/painel/config/formularios">Ir para Formulários</BotaoLink>
        </Vazio>
      </Pagina>
    );
  }

  const dados = await lerFunilDasConversas(formulario.id, dias);
  const funil = montarFunil(dados.por_etapa, formulario.pede_veiculo);
  const ir = (f: string, d: number) => `/painel/conversas?f=${f}&dias=${d}`;
  const semVeiculo =
    formulario.pede_veiculo && dados.sem_veiculo > 0
      ? dados.sem_veiculo === 1
        ? "1 pessoa seguiu sem o veículo e conta como se tivesse passado pelas perguntas dele."
        : `${dados.sem_veiculo} pessoas seguiram sem o veículo e contam como se tivessem passado pelas perguntas dele.`
      : null;

  return (
    <Pagina icone="conversa" titulo="Conversas do site" descricao={descricao}>
      <nav aria-label="Filtros" className="mb-10 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        {formularios.length > 1 && (
          <ul aria-label="Formulário" className="flex flex-wrap gap-2">
            {formularios.map((f) => (
              <li key={f.id}>
                <Chip href={ir(f.id, dias)} atual={f.id === formulario.id}>{f.nome}</Chip>
              </li>
            ))}
          </ul>
        )}
        <ul aria-label="Período" className="flex flex-wrap gap-2">
          {PERIODOS.map((d) => (
            <li key={d}>
              <Chip href={ir(formulario.id, d)} atual={d === dias}>{`Últimos ${d} dias`}</Chip>
            </li>
          ))}
        </ul>
      </nav>

      {funil.abriram === 0 ? (
        <Vazio titulo={`Ninguém abriu esta conversa nos últimos ${dias} dias`}>
          <p>Mande o link para os clientes ou ponha no site. Cada pessoa que abrir aparece aqui, até a pergunta em que parou.</p>
          <BotaoLink href={`/f/${formulario.endereco}`} target="_blank" rel="noopener" estilo="secundario" icone="externo">Abrir a conversa</BotaoLink>
        </Vazio>
      ) : (
        <div className="space-y-12">
          <Resumo funil={funil} temQuemChamar={dados.pararam.some((c) => c.cliente_celular)} />
          <GraficoDoFunil funil={funil} nota={semVeiculo} />

          <section aria-labelledby="titulo-pararam">
            <h2 id="titulo-pararam" className="scroll-mt-6 text-xl font-bold">Quem parou no meio</h2>
            <p className="mt-1 text-grafite">
              Deixaram o nome e aceitaram o contato, mas não enviaram. Vale chamar: a pessoa já mostrou interesse.
              {dados.pararam_total > dados.pararam.length && ` Mostrando as ${dados.pararam.length} mais recentes de ${dados.pararam_total}.`}
            </p>
            {dados.pararam.length === 0 ? (
              <div className="mt-5">
                <Vazio titulo="Ninguém parou depois de deixar o nome">
                  <p>Quem sai antes de responder o nome não deixa contato, e aparece só nos números acima.</p>
                </Vazio>
              </div>
            ) : (
              <ul className="mt-5 divide-y divide-linha overflow-clip rounded-cartao border border-linha bg-papel">
                {dados.pararam.map((c) => {
                  const { respondidas, total } = progressoDa(c.etapa, formulario.pede_veiculo);
                  return (
                    <li
                      key={c.id}
                      className="grid gap-x-8 gap-y-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center xl:grid-cols-[minmax(0,1fr)_17rem_auto]"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold wrap-anywhere">{c.cliente_nome}</p>
                        <p className="flex flex-wrap gap-x-4 text-sm text-grafite">
                          <ComIcone nome="telefone">{c.cliente_celular ? celularBr(c.cliente_celular) : "Não deixou o celular"}</ComIcone>
                          <ComIcone nome="relogio">{dataHoraBr(c.atualizada_em)}</ComIcone>
                        </p>
                      </div>
                      <div className="text-sm sm:col-start-1 sm:row-start-2 xl:col-start-2 xl:row-start-1">
                        <Trilha respondidas={respondidas} total={total} />
                        <p className="mt-1.5">
                          <span className="text-grafite">Parou em </span>
                          <strong>{ondeParou(c.etapa, formulario.pede_veiculo)}</strong>
                        </p>
                      </div>
                      {c.cliente_celular && (
                        <BotaoLink
                          estilo="secundario"
                          icone="conversa"
                          target="_blank"
                          rel="noopener"
                          href={linkDoWhatsapp(
                            c.cliente_celular,
                            `Oi, ${primeiroNome(c.cliente_nome)}! Aqui é da Pantrex. Vi que você começou ${formulario.pede_veiculo ? "uma cotação" : "a deixar o seu contato"} no nosso site. Posso ajudar a terminar?`,
                          )}
                          className="w-full sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:w-auto xl:col-start-3 xl:row-span-1"
                        >
                          Chamar no WhatsApp
                        </BotaoLink>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <p className="flex items-start gap-2 text-sm text-grafite">
            <Icone nome="escudo" className="mt-0.5 size-4 shrink-0 text-indigo" />
            Quem envia o pedido vira negociação, e o nome e o celular saem daqui. Quem não termina é apagado depois de 90 dias.
          </p>
        </div>
      )}
    </Pagina>
  );
}

/** O que aconteceu com quem abriu: uma barra dividida em três, com o número de cada parte ao lado */
function Resumo({ funil, temQuemChamar }: { funil: Funil; temQuemChamar: boolean }) {
  const { abriram, enviaram, pararamComCelular, pararamSemCelular } = funil;
  const partes = [
    { chave: "enviaram", cor: COR.seguiu, valor: enviaram, texto: plural(enviaram, "enviou o pedido", "enviaram o pedido") },
    {
      chave: "com-celular",
      cor: COR.comCelular,
      valor: pararamComCelular,
      texto: plural(pararamComCelular, "deixou o celular e não enviou", "deixaram o celular e não enviaram"),
    },
    {
      chave: "sem-celular",
      cor: COR.semCelular,
      valor: pararamSemCelular,
      texto: plural(pararamSemCelular, "saiu antes de deixar o celular", "saíram antes de deixar o celular"),
    },
  ];

  return (
    <section aria-labelledby="titulo-resumo">
      <h2 id="titulo-resumo" className="text-2xl font-bold text-balance">
        {abriram === 1 ? "A pessoa que abriu a conversa" : `Das ${abriram} pessoas que abriram a conversa`}
      </h2>
      <div role="img" aria-label={partes.map((p) => `${p.valor} ${p.texto}`).join(", ")} className="mt-5 flex h-3 gap-0.5">
        {partes
          .filter((p) => p.valor > 0)
          .map((p) => (
            <span key={p.chave} className={`${p.cor} min-w-1 first:rounded-l-full last:rounded-r-full`} style={{ flex: `${p.valor} 1 0` }} />
          ))}
      </div>
      <ul className="mt-6 grid gap-x-10 gap-y-5 sm:grid-cols-3">
        {partes.map((p) => (
          <li key={p.chave} className="flex gap-3">
            <span aria-hidden="true" className={`mt-2.5 size-3 shrink-0 rounded-[3px] sm:mt-3 ${p.cor}`} />
            <div className="min-w-0">
              <p>
                <strong className="mr-2 text-3xl leading-tight font-bold sm:mr-0 sm:block sm:text-4xl">{p.valor}</strong>
                <span className="text-grafite">{p.texto}</span>
              </p>
              {p.chave === "enviaram" && <p className="mt-1 text-sm font-semibold">{pct(enviaram, abriram)}% de quem abriu</p>}
              {p.chave === "com-celular" && temQuemChamar && (
                <a href="#titulo-pararam" className="mt-1 inline-block text-sm font-semibold text-indigo-forte underline-offset-4 hover:underline">
                  Ver quem chamar
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface Degrau {
  chave: string;
  numero: number | null;
  nome: string;
  chegaram: number;
  passaram: number;
  pararam: number;
  comCelular: boolean;
}

/**
 * O funil em escada: cada barra é quem chegou na pergunta. A parte cheia seguiu adiante e a ponta é quem saiu ali,
 * por isso a barra seguinte termina onde a parte cheia desta termina.
 */
function GraficoDoFunil({ funil, nota }: { funil: Funil; nota: string | null }) {
  const maior = funil.linhas[funil.maiorParada];
  const limiar = funil.linhas.find((l) => l.comCelular)?.etapa;
  const degraus: Degrau[] = [
    { chave: "abriu", numero: null, nome: "Abriram a conversa", chegaram: funil.abriram, passaram: funil.abriram, pararam: 0, comCelular: false },
    ...funil.linhas.map((l, i) => ({ chave: l.etapa, numero: i + 1, nome: NOME_DA_ETAPA[l.etapa], ...l })),
  ];

  return (
    <figure aria-labelledby="titulo-funil" className="rounded-cartao border border-linha bg-papel px-3 py-6 md:px-6 md:py-8">
      <figcaption className="px-2">
        <h2 id="titulo-funil" className="text-xl font-bold">Pergunta a pergunta</h2>
        <p className="mt-1 text-grafite">
          {maior
            ? `A maior parada é ${maior.etapa === "enviou" ? "na conferência, antes de enviar" : `na pergunta “${NOME_DA_ETAPA[maior.etapa]}”`}: ${maior.pararam} de ${maior.chegaram} ${plural(maior.pararam, "saiu", "saíram")} ali.`
            : "Ninguém saiu no meio da conversa."}
        </p>
        <ul aria-label="Legenda" className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-grafite">
          <ItemDaLegenda cor={COR.seguiu}>Responderam e seguiram</ItemDaLegenda>
          <ItemDaLegenda cor={COR.semCelular}>Saíram antes de deixar o celular</ItemDaLegenda>
          <ItemDaLegenda cor={COR.comCelular}>Saíram depois de deixar o celular</ItemDaLegenda>
        </ul>
      </figcaption>

      <ol aria-label="Quantos chegaram a cada pergunta" className="mt-6">
        {degraus.map((d, i) => (
          <LinhaDoGrafico key={d.chave} degrau={d} abriram={funil.abriram} maior={d.chave === maior?.etapa} limiar={d.chave === limiar} primeira={i === 0} />
        ))}
      </ol>

      {nota && <p className="mt-4 px-2 text-sm text-grafite">{nota}</p>}
      <TabelaDoFunil funil={funil} />
    </figure>
  );
}

function ItemDaLegenda({ cor, children }: { cor: string; children: string }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden="true" className={`size-3 shrink-0 rounded-[3px] ${cor}`} />
      {children}
    </li>
  );
}

function LinhaDoGrafico({ degrau: d, abriram, maior, limiar, primeira }: { degrau: Degrau; abriram: number; maior: boolean; limiar: boolean; primeira: boolean }) {
  const x = (n: number) => (n * 100) / abriram;
  const fim = x(d.chegaram);
  const cheia = x(d.passaram);
  const seguiram = d.chave === "enviou" ? plural(d.passaram, "enviou", "enviaram") : plural(d.passaram, "seguiu", "seguiram");
  const resumo =
    d.chave === "abriu"
      ? `${d.chegaram} ${plural(d.chegaram, "pessoa", "pessoas")}.`
      : `${d.chegaram} ${plural(d.chegaram, "chegou", "chegaram")}, ${d.passaram} ${seguiram}, ${d.pararam} ${plural(d.pararam, "saiu", "saíram")}.${maior ? " Maior parada." : ""}`;

  return (
    <li tabIndex={0} className={`group/linha relative rounded-campo ${limiar ? "mt-2" : ""}`}>
      {limiar && (
        <p className="mb-2 flex items-center px-2 text-xs text-grafite md:pl-[calc(15rem+2rem)]">
          <span aria-hidden="true" className="flex-1 border-t-[1.5px] border-dashed border-grafite/45" />
          {/* Por cima da linha que liga os degraus, quando a barra vai até o fim */}
          <span className="relative z-1 bg-papel pl-3">Daqui para baixo, quem saiu deixou o celular</span>
        </p>
      )}
      <div className="grid gap-y-1.5 rounded-campo px-2 py-1.5 group-hover/linha:bg-nevoa group-focus-visible/linha:bg-nevoa md:grid-cols-[15rem_minmax(0,1fr)] md:items-center md:gap-x-6">
        <p className="flex min-w-0 gap-2 text-sm font-semibold">
          <span className="w-5 shrink-0 text-right font-normal text-grafite">{d.numero !== null && `${d.numero}.`}</span>
          <span className="min-w-0">
            {d.nome}
            <span className="sr-only">: {resumo}</span>
          </span>
        </p>

        <div aria-hidden="true" className="relative h-6 w-[calc(100%-6rem)] md:w-[calc(100%-7rem)]">
          {!primeira && d.chegaram > 0 && (
            <span className={`absolute bottom-full w-px bg-grafite/25 max-md:hidden ${limiar ? "h-11" : "h-3"}`} style={{ left: `calc(${fim}% - 1px)` }} />
          )}
          {d.passaram > 0 && (
            <span
              className={`@container absolute inset-y-0 left-0 ${COR.seguiu} ${d.pararam ? "" : "rounded-r-[4px]"}`}
              style={{ width: `max(2px, ${cheia}%)` }}
            >
              <span
                className={`absolute inset-y-0 right-1.5 flex items-center text-xs font-semibold text-white ${d.passaram > 99 ? "@max-[2.75rem]:hidden" : "@max-[2rem]:hidden"}`}
              >
                {d.passaram}
              </span>
            </span>
          )}
          {d.pararam > 0 && (
            <span
              className={`absolute inset-y-0 rounded-r-[4px] ${d.comCelular ? COR.comCelular : COR.semCelular}`}
              style={d.passaram > 0 ? { left: `calc(${cheia}% + 2px)`, width: `max(2px, calc(${fim - cheia}% - 2px))` } : { left: 0, width: `${fim}%` }}
            />
          )}
          {d.pararam > 0 && (
            <span className="absolute inset-y-0 flex items-center pl-2" style={{ left: `${fim}%` }}>
              <span className={`text-sm whitespace-nowrap ${maior ? "rounded-full px-2 py-0.5 ring-2 ring-sol" : "text-grafite"}`}>
                <strong className="font-semibold text-noite">{d.pararam}</strong> {plural(d.pararam, "saiu", "saíram")}
              </span>
            </span>
          )}
          <Dica degrau={d} seguiram={seguiram} />
        </div>
      </div>
    </li>
  );
}

/** Os números da linha, no passar do mouse ou no foco do teclado. Os mesmos estão na tabela. */
function Dica({ degrau: d, seguiram }: { degrau: Degrau; seguiram: string }) {
  return (
    <span className="pointer-events-none invisible absolute bottom-full left-0 z-10 mb-2 w-max rounded-campo bg-noite px-3 py-2 text-sm leading-relaxed text-white opacity-0 shadow-lg group-hover/linha:visible group-hover/linha:opacity-100 group-focus-visible/linha:visible group-focus-visible/linha:opacity-100">
      {d.chave === "abriu" ? (
        <span className="block"><strong>{d.chegaram}</strong> {plural(d.chegaram, "abriu", "abriram")} a conversa</span>
      ) : (
        <>
          <span className="block"><strong>{d.chegaram}</strong> {plural(d.chegaram, "chegou", "chegaram")} a esta pergunta</span>
          <span className="block"><strong>{d.passaram}</strong> {seguiram}</span>
          <span className="block">
            <strong>{d.pararam}</strong> {plural(d.pararam, "saiu", "saíram")} aqui{d.pararam > 0 && ` (${pct(d.pararam, d.chegaram)}%)`}
          </span>
        </>
      )}
    </span>
  );
}

function TabelaDoFunil({ funil }: { funil: Funil }) {
  const celula = "dinheiro py-2 pl-4 text-right";
  return (
    <details className="mt-6 border-t border-linha px-2 pt-2">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-indigo-forte underline-offset-4 hover:underline">
        Ver os números em tabela
      </summary>
      <div className="overflow-x-auto pb-2">
        <table className="w-full min-w-[32rem] text-sm">
          <caption className="sr-only">Pergunta a pergunta, em números</caption>
          <thead className="text-grafite">
            <tr className="border-b border-linha">
              <th scope="col" className="py-2 text-left font-medium">Pergunta</th>
              <th scope="col" className="py-2 pl-4 text-right font-medium">Chegaram</th>
              <th scope="col" className="py-2 pl-4 text-right font-medium">Seguiram</th>
              <th scope="col" className="py-2 pl-4 text-right font-medium">Saíram</th>
              <th scope="col" className="py-2 pl-4 text-right font-medium">De quem abriu</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-linha">
            {funil.linhas.map((l, i) => (
              <tr key={l.etapa}>
                <th scope="row" className="py-2 text-left font-semibold">{`${i + 1}. ${NOME_DA_ETAPA[l.etapa]}`}</th>
                <td className={celula}>{l.chegaram}</td>
                <td className={celula}>{l.passaram}</td>
                <td className={celula}>{l.pararam}</td>
                <td className={celula}>{l.pct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Até onde a pessoa foi: um traço por passo, cheio nos que ela respondeu */
function Trilha({ respondidas, total }: { respondidas: number; total: number }) {
  return (
    <span className="flex gap-0.5" role="img" aria-label={`Respondeu ${respondidas} de ${total} passos`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`h-1.5 w-3 rounded-full ${i < respondidas ? COR.seguiu : "bg-linha"}`} />
      ))}
    </span>
  );
}

function Chip({ href, atual, children }: { href: string; atual: boolean; children: string }) {
  return (
    <Link
      href={href}
      aria-current={atual ? "page" : undefined}
      className="inline-flex min-h-11 items-center rounded-full border border-linha bg-papel px-4 font-semibold text-grafite hover:border-indigo hover:text-indigo-forte aria-[current=page]:border-indigo-forte aria-[current=page]:bg-indigo-forte aria-[current=page]:text-white"
    >
      {children}
    </Link>
  );
}
