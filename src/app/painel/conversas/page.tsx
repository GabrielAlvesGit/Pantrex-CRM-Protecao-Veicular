import type { Metadata } from "next";
import Link from "next/link";
import { GraficoDiaADia } from "@/components/painel/grafico-dia-a-dia";
import { COR, GraficoDoFunil } from "@/components/painel/grafico-das-conversas";
import { GraficoDasOrigens } from "@/components/painel/grafico-das-origens";
import { Pagina } from "@/components/painel/pagina";
import { Vazio } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { ComIcone, Icone } from "@/components/ui/icone";
import { type Funil, montarDiaADia, montarFunil, ondeParou, primeiroNome, progressoDa } from "@/domain/conversa";
import { lerFunilDasConversas, listarFormularios } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { celularBr, dataHoraBr, linkDoWhatsapp, plural } from "@/lib/formato";

export const metadata: Metadata = { title: "Conversas do site" };

const PERIODOS = [7, 30, 90] as const;
const um = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const pct = (parte: number, todo: number) => (todo ? Math.round((parte * 100) / todo) : 0);

/** RF42 e RF43. Onde as pessoas param na conversa do site, de onde vieram, e quem saiu no meio para o consultor chamar. Só o administrador. */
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
          <GraficoDiaADia key={`${formulario.id}-${dias}`} dias={montarDiaADia(dados.por_dia, dias, dados.hoje)} />
          <GraficoDasOrigens
            canais={dados.por_canal}
            campanhas={dados.por_campanha}
            exemplo={`/f/${formulario.endereco}?utm_source=instagram&utm_medium=social&utm_campaign=natal`}
          />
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
