import type { Metadata } from "next";
import Link from "next/link";
import { Pagina } from "@/components/painel/pagina";
import { Vazio } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { ComIcone, Icone } from "@/components/ui/icone";
import { montarFunil, NOME_DA_ETAPA, ondeParou, primeiroNome } from "@/domain/conversa";
import { lerFunilDasConversas, listarFormularios } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { celularBr, dataHoraBr, linkDoWhatsapp } from "@/lib/formato";

export const metadata: Metadata = { title: "Conversas do site" };

const PERIODOS = [7, 30, 90] as const;
const um = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const pct = (parte: number, todo: number) => (todo ? Math.round((parte * 100) / todo) : 0);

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
  const enviaram = funil.linhas.at(-1)!.passaram;
  const maior = funil.linhas[funil.maiorParada];
  const ir = (f: string, d: number) => `/painel/conversas?f=${f}&dias=${d}`;
  const emPartes = formularios.length > 1;

  return (
    <Pagina icone="conversa" titulo="Conversas do site" descricao={descricao}>
      <nav aria-label="Filtros" className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        {emPartes && (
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
        <div className="space-y-10">
          <dl className="grid gap-4 sm:grid-cols-3">
            <Numero rotulo="Abriram a conversa" valor={funil.abriram} />
            <Numero rotulo="Enviaram o pedido" valor={enviaram} nota={`${pct(enviaram, funil.abriram)}% de quem abriu`} />
            <Numero
              rotulo="Onde mais param"
              valor={maior ? NOME_DA_ETAPA[maior.etapa] : "Ninguém parou"}
              nota={maior ? `${maior.pararam} de ${maior.chegaram} saíram aí (${pct(maior.pararam, maior.chegaram)}%)` : undefined}
              destaque={!!maior}
            />
          </dl>

          <section aria-labelledby="titulo-funil">
            <h2 id="titulo-funil" className="text-xl font-bold">Pergunta a pergunta</h2>
            <p className="mt-1 text-grafite">
              Quantos chegaram a cada pergunta e quantos saíram sem responder.
              {formulario.pede_veiculo && dados.sem_veiculo > 0 &&
                (dados.sem_veiculo === 1
                  ? " 1 pessoa seguiu sem o veículo e conta como se tivesse passado por ele."
                  : ` ${dados.sem_veiculo} pessoas seguiram sem o veículo e contam como se tivessem passado por ele.`)}
            </p>
            <ol className="mt-5 divide-y divide-linha overflow-clip rounded-cartao border border-linha bg-papel">
              {funil.linhas.map((l, i) => (
                <li
                  key={l.etapa}
                  className={`grid gap-x-6 gap-y-2 px-5 py-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_11rem] md:items-center ${i === funil.maiorParada ? "bg-aurora/40" : ""}`}
                >
                  <p className="font-semibold">
                    <span className="mr-2 text-sm font-normal text-grafite">{i + 1}.</span>
                    {NOME_DA_ETAPA[l.etapa]}
                    {i === funil.maiorParada && <span className="ml-2 inline-block rounded-full bg-sol px-2 py-0.5 text-xs font-bold whitespace-nowrap text-noite">Maior parada</span>}
                  </p>
                  <div className="flex items-center gap-3">
                    <div aria-hidden="true" className="h-3 min-w-0 flex-1 overflow-hidden rounded-full bg-nevoa">
                      <div className="h-full rounded-full bg-indigo-forte" style={{ width: `${l.pct}%` }} />
                    </div>
                    <span className="dinheiro w-12 shrink-0 text-right font-semibold">{l.pct}%</span>
                  </div>
                  <p className="text-sm text-grafite md:text-right">
                    {l.etapa === "enviou" ? `${l.passaram} enviaram` : `${l.passaram} de ${l.chegaram} passaram`}
                    {l.pararam > 0 && (
                      <strong className="block font-semibold text-perigo">
                        {l.pararam} {l.pararam === 1 ? "saiu" : "saíram"} {l.etapa === "enviou" ? "antes de enviar" : "aqui"}
                      </strong>
                    )}
                  </p>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="titulo-pararam">
            <h2 id="titulo-pararam" className="text-xl font-bold">Quem parou no meio</h2>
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
                {dados.pararam.map((c) => (
                  <li key={c.id} className="grid gap-x-6 gap-y-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                    <div className="min-w-0">
                      <p className="font-semibold wrap-anywhere">{c.cliente_nome}</p>
                      <p className="flex flex-wrap gap-x-4 text-sm text-grafite">
                        <ComIcone nome="telefone">{c.cliente_celular ? celularBr(c.cliente_celular) : "Não deixou o celular"}</ComIcone>
                        <ComIcone nome="relogio">{dataHoraBr(c.atualizada_em)}</ComIcone>
                      </p>
                    </div>
                    <p className="text-sm">
                      <span className="text-grafite">Parou em </span>
                      <strong>{ondeParou(c.etapa, formulario.pede_veiculo)}</strong>
                    </p>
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
                        className="w-full sm:w-auto"
                      >
                        Chamar no WhatsApp
                      </BotaoLink>
                    )}
                  </li>
                ))}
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

function Numero({ rotulo, valor, nota, destaque }: { rotulo: string; valor: number | string; nota?: string; destaque?: boolean }) {
  return (
    <div className={`rounded-cartao border px-5 py-4 ${destaque ? "border-sol bg-aurora/40" : "border-linha bg-papel"}`}>
      <dt className="text-sm font-medium text-grafite">{rotulo}</dt>
      <dd className="mt-1 font-titulo text-3xl font-bold wrap-anywhere">{valor}</dd>
      {nota && <dd className="mt-1 text-sm text-grafite">{nota}</dd>}
    </div>
  );
}
