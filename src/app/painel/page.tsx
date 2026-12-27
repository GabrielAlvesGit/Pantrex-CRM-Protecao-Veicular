import type { Metadata } from "next";
import Link from "next/link";
import { listarPendencias, MOTIVOS, type MotivoDaPendencia } from "@/application/pendencias";
import { Pagina } from "@/components/painel/pagina";
import { Rodizio } from "@/components/painel/rodizio";
import { Aviso, Vazio } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { BotaoDoTutorial } from "@/components/ui/tutorial";
import { ComIcone, Icone, type NomeDoIcone } from "@/components/ui/icone";
import { acharEtapa, antesDoEnvio, ehDeVenda, etapasDoTipo, nomeDoVeiculo, pipelinesAtivas } from "@/domain/negociacao";
import type { FilaDoRodizio } from "@/domain/rodizio";
import { lerFilaDoRodizio, lerNumerosDoInicio, lerPipelines, listarNegociacoes } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { dataBr, hojeEmSaoPaulo, inicioDoMes, reais } from "@/lib/formato";

export const metadata: Metadata = { title: "Início" };

const MOSTRADAS = 12;

const ICONE_DO_MOTIVO: Record<MotivoDaPendencia, NomeDoIcone> = {
  vence_hoje: "relogio",
  vencendo: "relogio",
  vencida: "calendario",
  sem_envio: "enviadas",
  sem_cotacao: "cotacoes",
};

function cumprimentar(): string {
  const hora = Number(new Intl.DateTimeFormat("pt-BR", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date()));
  return hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
}

export default async function Inicio({ searchParams }: PageProps<"/painel">) {
  const perfil = await exigirSessao();
  const hoje = hojeEmSaoPaulo();
  const [pipelines, { aviso }] = await Promise.all([lerPipelines(), searchParams]);
  // As arquivadas somem do funil: os números também não contam com elas
  const ativas = pipelinesAtivas(pipelines);
  const [numeros, abertas, rodizio] = await Promise.all([
    lerNumerosDoInicio(inicioDoMes(hoje), ativas),
    listarNegociacoes(etapasDoTipo(ativas, "aberta"), 500),
    // RF55: só o administrador vê o rodízio. Se não carregar, o resto da página segue
    perfil.papel === "admin"
      ? lerFilaDoRodizio().catch((e: unknown): FilaDoRodizio | null => {
          console.error("Fila do rodízio:", e instanceof Error ? e.message : e);
          return null;
        })
      : undefined,
  ]);
  const pendencias = listarPendencias(
    abertas.map((n) => {
      const pipeline = acharEtapa(ativas, n.etapa_id)?.pipeline;
      return { ...n, deVenda: pipeline ? ehDeVenda(pipeline) : false, antesDoEnvio: antesDoEnvio(ativas, n.etapa_id) };
    }),
    hoje,
  );
  const mes = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "America/Sao_Paulo" }).format(new Date());

  const resumo = [
    { nome: "Negociações abertas", valor: numeros.abertas, href: "/painel/funil", icone: "funil" },
    { nome: `Propostas enviadas em ${mes}`, valor: numeros.enviadas, href: "/painel/cotacoes?enviadas=mes", icone: "enviadas" },
    { nome: `Vendas em ${mes}`, valor: numeros.vendas, href: "/painel/funil", icone: "vendas" },
  ] as const;

  // O funil da pipeline principal (a primeira), etapa por etapa; as outras, só com o total de abertas
  const [principal, ...outras] = ativas;
  const etapas = (principal?.etapas ?? [])
    .filter((e) => e.tipo === "aberta")
    .map((etapa) => {
      const daEtapa = abertas.filter((n) => n.etapa_id === etapa.id);
      return { etapa, quantas: daEtapa.length, soma: daEtapa.reduce((t, n) => t + (n.cotacoes[0]?.mensalidade_centavos ?? 0), 0) };
    });
  const maior = Math.max(1, ...etapas.map((e) => e.quantas));
  const abertasDe = (id: string) => abertas.filter((n) => n.pipeline_id === id).length;

  return (
    <Pagina>
      {aviso === "so-administrador" && (
        <Aviso tom="atencao" className="mb-8">Essa área é só do administrador. Se precisar mudar algo lá, fale com ele.</Aviso>
      )}

      <div className="amanhecer-faixa flex flex-wrap items-start justify-between gap-4 rounded-3xl px-6 pt-8 pb-20 text-white md:px-10 md:pt-10 md:pb-24">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold text-balance wrap-anywhere md:text-4xl">{cumprimentar()}, {perfil.nome.split(" ")[0]}</h1>
          <p className="mt-2 max-w-xs sm:max-w-md">{perfil.papel === "admin" ? "O resumo de toda a equipe." : "O resumo das suas negociações."}</p>
        </div>
        <BotaoDoTutorial className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/50 px-4 font-semibold hover:bg-white/15" />
      </div>

      {/* Os números sobem em cima da faixa */}
      <ul data-tutorial="resumo" className="relative -mt-12 grid gap-4 px-3 sm:grid-cols-3 md:px-6">
        {resumo.map(({ nome, valor, href, icone }) => (
          <li key={nome}>
            <Link href={href} className="group flex h-full items-center gap-4 rounded-cartao border border-linha bg-papel px-5 py-5 shadow-[0_10px_28px_rgb(61_73_173/0.1)] hover:border-indigo">
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-ceu-claro text-indigo-forte"><Icone nome={icone} className="size-6" /></span>
              <span>
                <strong className="dinheiro block text-3xl leading-none font-bold">{valor}</strong>
                <span className="mt-1.5 block leading-snug text-grafite group-hover:text-indigo-forte">{nome}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="mt-10 grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <section data-tutorial="hoje" aria-labelledby="titulo-hoje">
          <h2 id="titulo-hoje" className="flex items-center gap-2.5 text-2xl font-bold"><Icone nome="relogio" className="size-6 text-indigo-forte" /> Para fazer hoje</h2>
          {pendencias.length === 0 ? (
            <div className="mt-5">
              <Vazio titulo={numeros.abertas ? "Tudo em dia" : "Comece pelo primeiro cliente"}>
                <p>
                  {numeros.abertas
                    ? "Nenhuma proposta vencendo e nenhum contato esperando cotação."
                    : "Cadastre o contato e o veículo. Em um minuto você tem os preços na tela."}
                </p>
              </Vazio>
            </div>
          ) : (
            <>
              <ul className="mt-4 divide-y divide-linha overflow-clip rounded-cartao border border-linha bg-papel">
                {pendencias.slice(0, MOSTRADAS).map(({ negociacao: n, motivo }) => {
                  const ultima = n.cotacoes[0];
                  const cotar = motivo === "sem_cotacao" || motivo === "vencida";
                  return (
                    <li key={n.id} className="grid items-center gap-x-6 gap-y-3 px-5 py-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
                      <div className="flex min-w-0 items-center gap-4">
                        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ceu-claro text-indigo-forte"><Icone nome={n.tipo ?? "cliente"} /></span>
                        <div className="min-w-0">
                          <Link href={`/painel/negociacoes/${n.id}`} className="font-semibold hover:text-indigo-forte">{n.cliente_nome}</Link>
                          <p className="truncate text-sm text-grafite">{nomeDoVeiculo(n)}</p>
                        </div>
                      </div>
                      <div>
                        <p className={`flex items-center gap-1.5 ${motivo === "vence_hoje" || motivo === "vencida" ? "font-medium text-perigo" : ""}`}>
                          <Icone nome={ICONE_DO_MOTIVO[motivo]} className="size-4" />
                          {MOTIVOS[motivo]}
                          {motivo === "vencendo" && ultima?.valida_ate && `: ${dataBr(ultima.valida_ate)}`}
                        </p>
                        <p className="dinheiro text-sm text-grafite">
                          {ultima?.mensalidade_centavos ? (
                            <ComIcone nome="valor">{reais(ultima.mensalidade_centavos)} por mês</ComIcone>
                          ) : (
                            <ComIcone nome="cliente">Contato de {dataBr(hojeEmSaoPaulo(new Date(n.criado_em)))}</ComIcone>
                          )}
                        </p>
                      </div>
                      <BotaoLink
                        estilo="secundario"
                        icone={cotar ? "cotacoes" : motivo === "sem_envio" ? "enviadas" : "conversa"}
                        href={`/painel/negociacoes/${n.id}${cotar ? "/cotar" : ""}`}
                        className="max-md:justify-self-start md:w-48"
                      >
                        {cotar ? "Cotar agora" : motivo === "sem_envio" ? "Enviar proposta" : "Chamar o cliente"}
                      </BotaoLink>
                    </li>
                  );
                })}
              </ul>
              {pendencias.length > MOSTRADAS && (
                <p className="mt-4 text-grafite">
                  E mais {pendencias.length - MOSTRADAS}.{" "}
                  <Link href="/painel/funil" className="font-semibold text-indigo-forte underline underline-offset-4">Ver todas no funil</Link>
                </p>
              )}
            </>
          )}
        </section>

        <div className="space-y-8">
          <section data-tutorial="agora" aria-labelledby="titulo-funil" className="rounded-cartao border border-linha bg-papel p-6">
            <h2 id="titulo-funil" className="flex items-center gap-2.5 text-xl font-bold">
              <Icone nome="funil" className="size-5 text-indigo-forte" /> {principal ? principal.nome : "Funil"} agora
            </h2>
            <ul className="mt-4 space-y-5">
              {etapas.map(({ etapa, quantas, soma }) => (
                <li key={etapa.id}>
                  <p className="flex justify-between gap-3 font-medium">
                    {etapa.nome} <span className="dinheiro">{quantas}</span>
                  </p>
                  <div aria-hidden="true" className="mt-1.5 h-2 overflow-clip rounded-full bg-ceu-claro">
                    <div className="h-full rounded-full bg-indigo" style={{ width: `${(quantas / maior) * 100}%` }} />
                  </div>
                  <p className="dinheiro mt-1 text-sm text-grafite">{soma ? `${reais(soma)} por mês em jogo` : "Sem valores ainda"}</p>
                </li>
              ))}
            </ul>
            {outras.length > 0 && (
              <ul className="mt-6 divide-y divide-linha border-t border-linha">
                {outras.map((p) => (
                  <li key={p.id}>
                    <Link href={`/painel/funil?pipeline=${p.id}`} className="flex justify-between gap-3 py-3 font-medium hover:text-indigo-forte">
                      {p.nome} <span className="dinheiro text-grafite">{abertasDe(p.id)} {abertasDe(p.id) === 1 ? "aberta" : "abertas"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <BotaoLink estilo="secundario" icone="seguir" href="/painel/funil" className="mt-6 w-full">Abrir o funil</BotaoLink>
          </section>
          {rodizio !== undefined && <Rodizio fila={rodizio} />}
        </div>
      </div>
    </Pagina>
  );
}
