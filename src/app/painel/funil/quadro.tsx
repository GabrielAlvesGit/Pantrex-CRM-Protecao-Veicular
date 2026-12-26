"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useOptimistic, useRef, useState, useTransition, type ComponentProps, type PointerEvent as EventoDoPonteiro } from "react";
import { CobrarPeloPix, type AcoesDoPix } from "@/components/painel/cobrar-pelo-pix";
import { destinoNosGrupos, MotivoDaPerda, MoverEtapa, type AcaoDeMover } from "@/components/painel/mover-etapa";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { CampoDeBusca } from "@/components/ui/campo";
import { ComIcone, Icone, type NomeDoIcone } from "@/components/ui/icone";
import { fazer } from "@/components/ui/toast";
import type { SeloDoPagamento } from "@/domain/cobranca";
import type { Etapa, GrupoDeEtapas, TipoDeEtapa } from "@/domain/negociacao";
import { normalizar } from "@/domain/motor/basico";
import { CANAIS_DO_PEDIDO, fonteECampanha, type CanalDoPedido } from "@/domain/origem";
import type { TipoDeVeiculo } from "@/domain/tipos";
import { dataBr, hojeEmSaoPaulo, plural, reais } from "@/lib/formato";

export interface CartaoDoFunil {
  id: string;
  /** Id da etapa */
  etapa: string;
  tipo: TipoDeVeiculo | null;
  cliente: string;
  placa: string;
  veiculo: string;
  vendedor: string | null;
  mensalidade: number | null;
  /** O plano escolhido na última cotação. A da conversa do site mostra todos e não escolhe */
  plano: string | null;
  validaAte: string | null;
  situacao: Situacao;
  /** RF43: de onde veio, para o filtro Origem */
  origem: { canal: CanalDoPedido; fonte: string | null; campanha: string | null };
  /** RF45: um caso de inadimplência, que nasceu de uma venda e não tem cotação */
  caso: boolean;
  /** RF44 e RF45: a situação do Pix ou das mensalidades */
  pagamento: SeloDoPagamento | null;
}

const SITUACOES = {
  sem_cotacao: "Sem cotação",
  valendo: "Valendo",
  vencendo: "Vencendo",
  vencida: "Vencidas",
  fora: "Fora da tabela",
};
export type Situacao = keyof typeof SITUACOES;

type EtapaDoQuadro = Pick<Etapa, "id" | "nome" | "tipo">;

// As abertas seguem o amanhecer, da primeira à última; ganha é verde e perdida, vermelha
const CORES_DAS_ABERTAS = ["bg-ceu", "bg-indigo", "bg-sol", "bg-indigo-fundo", "bg-aurora"];
const corDa = (e: EtapaDoQuadro, i: number) =>
  e.tipo === "ganha" ? "bg-sucesso" : e.tipo === "perdida" ? "bg-perigo" : CORES_DAS_ABERTAS[i % CORES_DAS_ABERTAS.length];
const iconeDa = (e: EtapaDoQuadro, i: number): NomeDoIcone =>
  e.tipo === "ganha" ? "vendas" : e.tipo === "perdida" ? "perdida" : i === 0 ? "cliente" : "conversa";
const ICONE_DA_SITUACAO: Record<Situacao, NomeDoIcone> = {
  sem_cotacao: "cotacoes",
  valendo: "visto",
  vencendo: "relogio",
  vencida: "calendario",
  fora: "alerta",
};

/** RF43. A fonte e a campanha dentro do canal; o JSON não confunde "a|b" com "a" e "b" */
const chaveDaCampanha = (o: CartaoDoFunil["origem"]) => JSON.stringify([o.canal, o.fonte, o.campanha]);

/** O filtro Origem: "" (todas), "canal:anuncio" ou "campanha:" com a chave acima */
const daOrigem = (c: CartaoDoFunil, escolha: string) =>
  !escolha || (escolha.startsWith("canal:") ? c.origem.canal === escolha.slice(6) : chaveDaCampanha(c.origem) === escolha.slice(9));

/** Os canais na ordem de sempre, cada um com as campanhas, da que mais trouxe à que menos trouxe */
function origensDos(cartoes: CartaoDoFunil[]) {
  const porCanal = new Map<CanalDoPedido, Map<string, { nome: string; quantos: number }>>();
  for (const { origem } of cartoes) {
    const campanhas = porCanal.get(origem.canal) ?? new Map<string, { nome: string; quantos: number }>();
    porCanal.set(origem.canal, campanhas);
    const nome = fonteECampanha(origem);
    if (!nome) continue;
    const chave = chaveDaCampanha(origem);
    campanhas.set(chave, { nome, quantos: (campanhas.get(chave)?.quantos ?? 0) + 1 });
  }
  return (Object.keys(CANAIS_DO_PEDIDO) as CanalDoPedido[]).flatMap((canal) => {
    const campanhas = porCanal.get(canal);
    if (!campanhas) return [];
    const ordem = [...campanhas].sort(([, a], [, b]) => b.quantos - a.quantos || a.nome.localeCompare(b.nome));
    return [{ canal, campanhas: ordem.map(([chave, { nome }]) => ({ chave, nome })) }];
  });
}

/** Quanto o mouse anda, com o botão apertado, até deixar de ser um clique */
const FOLGA = 6;

/**
 * Arrastar no computador; no celular e no teclado, o "Mover" de cada cartão faz o mesmo. As colunas
 * ficam lado a lado em qualquer tela: no celular, o quadro desliza para o lado e cada coluna rola
 * para baixo, sem barra de rolagem à vista.
 */
export function Quadro({ etapas, pipeline, pipelines, grupos, cartoes, mover, pix }: {
  etapas: EtapaDoQuadro[];
  pipeline: string;
  /** As pipelines ativas, na ordem do menu de escolha */
  pipelines: { id: string; nome: string }[];
  grupos: GrupoDeEtapas[];
  cartoes: CartaoDoFunil[];
  mover: AcaoDeMover;
  pix: AcoesDoPix;
}) {
  const [atuais, moverNaTela] = useOptimistic(cartoes, (lista, { id, para }: { id: string; para: string }) =>
    lista.map((c) => (c.id === id ? { ...c, etapa: para } : c)),
  );
  const tipoDa = new Map<string, TipoDeEtapa>(etapas.map((e) => [e.id, e.tipo]));
  // Negócio encerrado: a validade da proposta não pede mais nada de ninguém
  const encerrada = (c: CartaoDoFunil) => tipoDa.get(c.etapa) !== "aberta";
  const esta = (c: CartaoDoFunil, situacao: Situacao) => c.situacao === situacao && !encerrada(c);
  const [, iniciar] = useTransition();
  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState<Situacao | null>(null);
  const [vendedor, setVendedor] = useState("");
  const [origem, setOrigem] = useState("");
  const router = useRouter();
  const [trocando, trocar] = useTransition();
  const [escolhida, setEscolhida] = useState(pipeline);
  // No celular, a cotação, o vendedor e a origem ficam atrás do botão Filtros; a busca fica sempre à vista
  const [verFiltros, setVerFiltros] = useState(false);
  const idDosFiltros = useId();
  const [levando, setLevando] = useState<{ cartao: CartaoDoFunil; largura: number; translate: string } | null>(null);
  const [destino, setDestino] = useState<string | null>(null);
  const [perdendo, setPerdendo] = useState<{ cartao: CartaoDoFunil; para: string } | null>(null);
  const [cobrando, setCobrando] = useState<{ cartao: CartaoDoFunil; para: { id: string; texto: string } } | null>(null);
  const fantasma = useRef<HTMLDivElement>(null);
  const quadro = useRef<HTMLDivElement>(null);

  const termo = normalizar(busca);
  const vendedores = [...new Set(cartoes.flatMap((c) => c.vendedor ?? []))].sort((a, b) => a.localeCompare(b));
  const origens = origensDos(cartoes);
  const variasOrigens = origens.length > 1 || origens.some((o) => o.campanhas.length > 0);
  const daBusca = (c: CartaoDoFunil) => !termo || [c.cliente, c.placa, c.veiculo].some((t) => normalizar(t).includes(termo));
  const doVendedor = (c: CartaoDoFunil) => !vendedor || c.vendedor === vendedor;
  const achados = atuais.filter((c) => daBusca(c) && doVendedor(c) && daOrigem(c, origem));
  const visiveis = situacao ? achados.filter((c) => esta(c, situacao)) : achados;
  // A contagem de cada origem vale com os outros filtros, como a da cotação
  const paraOrigem = atuais.filter((c) => daBusca(c) && doVendedor(c) && (!situacao || esta(c, situacao)));
  const naOrigem = (escolha: string) => paraOrigem.filter((c) => daOrigem(c, escolha)).length;
  const filtrando = Boolean(termo || situacao || vendedor || origem);
  const escondidosEmUso = Number(situacao !== null) + Number(vendedor !== "") + Number(origem !== "");
  const daEtapa = (e: string) => visiveis.filter((c) => c.etapa === e);

  const soltar = (cartao: CartaoDoFunil, para: string | null) => {
    const alvo = para && cartao.etapa !== para ? destinoNosGrupos(grupos, para, pipeline) : null;
    if (!alvo) return;
    if (alvo.tipo === "perdida") return setPerdendo({ cartao, para: alvo.id });
    // RF44: a etapa do Pix pergunta o plano antes de mover
    if (alvo.pix) return setCobrando({ cartao, para: { id: alvo.id, texto: alvo.texto } });
    iniciar(async () => {
      moverNaTela({ id: cartao.id, para: alvo.id });
      await fazer(() => mover(cartao.id, alvo.id), `${cartao.cliente} foi para ${alvo.texto}.`);
    });
  };

  const pegar = (e: EventoDoPonteiro<HTMLElement>, cartao: CartaoDoFunil) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || (e.target as Element).closest("select")) return;
    const caixa = e.currentTarget.getBoundingClientRect();
    const [x, y] = [e.clientX, e.clientY];
    const lugar = (m: PointerEvent) => `${caixa.left + m.clientX - x}px ${caixa.top + m.clientY - y}px`;
    const ouvintes = new AbortController();
    const { signal } = ouvintes;
    let andou = false;
    let para: string | null = null;

    const largar = () => {
      ouvintes.abort();
      setLevando(null);
      setDestino(null);
    };
    addEventListener("pointermove", (m) => {
      if (!andou) {
        if (Math.hypot(m.clientX - x, m.clientY - y) < FOLGA) return;
        andou = true;
        setLevando({ cartao, largura: caixa.width, translate: lugar(m) });
      }
      if (fantasma.current) fantasma.current.style.translate = lugar(m);
      para = document.elementFromPoint(m.clientX, m.clientY)?.closest<HTMLElement>("[data-etapa]")?.dataset.etapa ?? null;
      setDestino(para);
      // Tela estreita: levar o cartão até a borda traz as colunas escondidas
      const borda = quadro.current?.getBoundingClientRect();
      if (borda && m.clientX > borda.right - 40) quadro.current?.scrollBy(16, 0);
      if (borda && m.clientX < borda.left + 40) quadro.current?.scrollBy(-16, 0);
    }, { signal });
    addEventListener("pointerup", () => {
      largar();
      if (!andou) return;
      // Soltar em cima do próprio cartão não é clicar nele
      const engolir = (c: MouseEvent) => {
        c.preventDefault();
        c.stopPropagation();
      };
      addEventListener("click", engolir, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", engolir, { capture: true }));
      soltar(cartao, para);
    }, { signal });
    addEventListener("pointercancel", largar, { signal });
    addEventListener("keydown", (t) => t.key === "Escape" && largar(), { signal });
  };

  return (
    <>
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-start">
        {pipelines.length > 1 && (
          <div data-tutorial="pipelines" className="sm:w-64 lg:w-52 lg:shrink-0">
            <Filtro
              rotulo="Pipeline"
              icone="funil"
              destaque
              value={escolhida}
              onChange={(e) => {
                const id = e.target.value;
                setEscolhida(id);
                trocar(() => router.push(`/painel/funil?pipeline=${id}`));
              }}
            >
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>{p.nome}</option>
              ))}
            </Filtro>
          </div>
        )}
        <div
          data-tutorial="filtros"
          className={`flex flex-wrap items-center gap-3 lg:min-w-0 lg:flex-1 ${pipelines.length > 1 ? "lg:border-l lg:border-linha lg:pl-3" : ""}`}
        >
          <CampoDeBusca
            rotulo="Cliente, placa ou veículo"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="min-w-0 flex-1 sm:w-64 sm:flex-none lg:max-w-80 lg:min-w-56 lg:flex-1"
          />
          <button
            type="button"
            aria-label={escondidosEmUso ? `Filtros, ${escondidosEmUso} em uso` : "Filtros"}
            title="Filtros"
            aria-expanded={verFiltros}
            aria-controls={idDosFiltros}
            onClick={() => setVerFiltros(!verFiltros)}
            className="relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border border-[#8f919b] bg-papel text-indigo-forte hover:border-indigo aria-expanded:border-indigo-forte aria-expanded:bg-ceu-claro sm:hidden"
          >
            <Icone nome="pipelines" className="size-5" />
            {escondidosEmUso > 0 && (
              <span className="dinheiro absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-indigo-forte text-xs font-semibold text-white">
                {escondidosEmUso}
              </span>
            )}
          </button>
          <div id={idDosFiltros} className={`w-full flex-col gap-3 sm:flex sm:w-auto sm:flex-row sm:flex-wrap sm:items-center ${verFiltros ? "flex" : "hidden"}`}>
            <Filtro
              rotulo="Cotação"
              icone="cotacoes"
              ativo={situacao !== null}
              value={situacao ?? ""}
              onChange={(e) => setSituacao(e.target.value ? (e.target.value as Situacao) : null)}
              className="sm:w-56"
            >
              <option value="">Todas as cotações</option>
              {(Object.keys(SITUACOES) as Situacao[]).map((s) => (
                <option key={s} value={s}>{`${SITUACOES[s]} (${achados.filter((c) => esta(c, s)).length})`}</option>
              ))}
            </Filtro>
            {vendedores.length > 1 && (
              <Filtro rotulo="Vendedor" icone="cliente" ativo={vendedor !== ""} value={vendedor} onChange={(e) => setVendedor(e.target.value)} className="sm:w-52">
                <option value="">Toda a equipe</option>
                {vendedores.map((v) => <option key={v}>{v}</option>)}
              </Filtro>
            )}
            {variasOrigens && (
              <Filtro rotulo="Origem" icone="externo" ativo={origem !== ""} value={origem} onChange={(e) => setOrigem(e.target.value)} className="sm:w-56">
                <option value="">Todas as origens</option>
                {/* Canal sem campanha é uma linha só; canal com campanha vira grupo, com o total e cada campanha */}
                {origens.map(({ canal, campanhas }) => {
                  const todo = <option key={canal} value={`canal:${canal}`}>{`${CANAIS_DO_PEDIDO[canal]} (${naOrigem(`canal:${canal}`)})`}</option>;
                  return campanhas.length === 0 ? todo : (
                    <optgroup key={canal} label={CANAIS_DO_PEDIDO[canal]}>
                      {todo}
                      {campanhas.map((k) => (
                        <option key={k.chave} value={`campanha:${k.chave}`}>{`${k.nome} (${naOrigem(`campanha:${k.chave}`)})`}</option>
                      ))}
                    </optgroup>
                  );
                })}
              </Filtro>
            )}
          </div>
          {filtrando && (
            <Botao
              estilo="discreto"
              className="max-sm:basis-full max-sm:justify-start"
              onClick={() => {
                setBusca("");
                setSituacao(null);
                setVendedor("");
                setOrigem("");
              }}
            >
              Limpar filtros
            </Botao>
          )}
        </div>
      </div>

      {cartoes.length === 0 && (
        <Aviso className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <span>Ninguém em {pipelines.find((p) => p.id === pipeline)?.nome ?? "esta pipeline"} ainda. Cada cliente aparece na etapa em que a conversa está.</span>
          <Link href={`/painel/negociacoes/nova?pipeline=${pipeline}`} className="font-semibold text-indigo-forte underline underline-offset-4">
            Cadastrar um cliente aqui
          </Link>
        </Aviso>
      )}

      <div
        ref={quadro}
        data-tutorial="etapas"
        data-levando={levando ? "" : undefined}
        aria-busy={trocando || undefined}
        className={`suave grid auto-cols-[min(82vw,18rem)] grid-flow-col grid-rows-[minmax(0,1fr)] gap-3 overflow-x-auto overscroll-x-contain select-none scrollbar-none data-levando:snap-none! data-levando:**:cursor-grabbing max-lg:-mx-4 max-lg:h-[calc(100dvh-6rem)] max-lg:min-h-96 max-lg:snap-x max-lg:snap-mandatory max-lg:scroll-px-4 max-lg:px-4 md:max-lg:-mx-8 md:max-lg:scroll-px-8 md:max-lg:px-8 lg:min-h-0 lg:flex-1 lg:auto-cols-[minmax(12.5rem,1fr)] lg:scrollbar-thin ${trocando ? "opacity-60" : ""}`}
      >
        {etapas.map((etapa, i) => {
          const lista = daEtapa(etapa.id);
          const soma = lista.reduce((t, c) => t + (c.mensalidade ?? 0), 0);
          const recebe = levando !== null && destino === etapa.id && levando.cartao.etapa !== etapa.id;
          return (
            <section
              key={etapa.id}
              data-etapa={etapa.id}
              aria-label={etapa.nome}
              className={`suave flex min-h-0 flex-col overflow-clip rounded-cartao border max-lg:snap-start ${
                recebe ? "border-indigo bg-ceu/45" : "border-transparent bg-ceu-claro"
              }`}
            >
              <span aria-hidden="true" className={`h-1 shrink-0 ${corDa(etapa, i)}`} />
              <div className="px-4 pt-3 pb-2">
                <h2 className="flex items-center gap-2 font-texto font-semibold">
                  <Icone nome={iconeDa(etapa, i)} className="size-5 shrink-0 text-indigo-forte" />
                  <span className="min-w-0 truncate">{etapa.nome}</span>
                  <span className="dinheiro ml-auto grid h-6 min-w-6 place-items-center rounded-full bg-papel px-2 text-sm text-indigo-fundo">{lista.length}</span>
                </h2>
                <p className="dinheiro min-h-5 text-sm text-grafite">{soma ? `${reais(soma)} por mês` : null}</p>
              </div>
              <ul className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-2.5 pt-1 pb-3 scrollbar-none lg:scrollbar-thin">
                {recebe && (
                  <li aria-hidden="true" className="grid h-20 place-items-center rounded-cartao border-2 border-dashed border-indigo font-medium text-indigo-fundo">
                    Solte aqui
                  </li>
                )}
                {lista.map((c) => (
                  <li
                    key={c.id}
                    onPointerDown={(e) => pegar(e, c)}
                    className={`suave rounded-cartao border border-linha bg-papel hover:border-ceu lg:cursor-grab ${levando?.cartao.id === c.id ? "opacity-35" : ""}`}
                  >
                    <Cartao cartao={c} mover={mover} pix={pix} pipeline={pipeline} grupos={grupos} encerrada={encerrada(c)} />
                  </li>
                ))}
                {lista.length === 0 && !recebe && (
                  <li className="rounded-cartao border border-dashed border-ceu px-3 py-8 text-center text-sm text-grafite">
                    {filtrando ? "Nada aqui com esse filtro." : "Nenhuma negociação nesta etapa."}
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>

      {levando && (
        <div
          ref={fantasma}
          aria-hidden="true"
          inert
          style={{ width: levando.largura, translate: levando.translate }}
          className="pointer-events-none fixed top-0 left-0 z-30 rotate-2 rounded-cartao border border-indigo bg-papel shadow-[0_18px_40px_rgb(61_73_173/0.3)]"
        >
          <Cartao cartao={levando.cartao} mover={mover} pix={pix} pipeline={pipeline} grupos={grupos} encerrada={encerrada(levando.cartao)} />
        </div>
      )}

      <MotivoDaPerda
        cliente={perdendo?.cartao.cliente ?? ""}
        aberto={perdendo !== null}
        aoFechar={() => setPerdendo(null)}
        aoConfirmar={(motivo) => mover(perdendo?.cartao.id ?? "", perdendo?.para ?? "", motivo)}
      />
      <CobrarPeloPix
        negociacao={cobrando?.cartao.id ?? ""}
        cliente={cobrando?.cartao.cliente ?? ""}
        etapa={cobrando?.para}
        aberto={cobrando !== null}
        aoFechar={() => setCobrando(null)}
        aoMoverSemPix={() => mover(cobrando?.cartao.id ?? "", cobrando?.para.id ?? "")}
        acoes={pix}
      />
    </>
  );
}

/** Uma lista de escolha em pílula, com o ícone dentro, igual à busca. O nome é lido em voz alta e aparece no mouse. */
function Filtro({ rotulo, icone, destaque, ativo, className = "", children, ...select }: {
  rotulo: string;
  icone: NomeDoIcone;
  /** A pipeline: o que se está vendo, não um filtro */
  destaque?: boolean;
  /** Filtro em uso: a borda fica mais forte */
  ativo?: boolean;
} & ComponentProps<"select">) {
  const id = useId();
  const tom = destaque
    ? "border-transparent bg-ceu-claro font-semibold text-indigo-fundo"
    : ativo
      ? "border-indigo-forte bg-papel font-semibold text-indigo-fundo"
      : "border-[#8f919b] bg-papel";
  return (
    <div className={`relative ${className}`}>
      <label htmlFor={id} className="sr-only">{rotulo}</label>
      <Icone nome={icone} className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-5 -translate-y-1/2 text-indigo-forte" />
      <select id={id} title={rotulo} {...select} className={`min-h-11 w-full rounded-full border pr-3 pl-11 hover:border-indigo ${tom}`}>
        {children}
      </select>
    </div>
  );
}

function Cartao({ cartao: c, mover, pix, pipeline, grupos, encerrada }: {
  cartao: CartaoDoFunil;
  mover: AcaoDeMover;
  pix: AcoesDoPix;
  pipeline: string;
  grupos: GrupoDeEtapas[];
  encerrada: boolean;
}) {
  return (
    <div className="p-3">
      {/* Sem prefetch: um funil cheio pediria centenas de páginas de uma vez */}
      <Link href={`/painel/negociacoes/${c.id}`} prefetch={false} draggable={false} className="block hover:text-indigo-forte">
        <strong className="block leading-snug wrap-anywhere">{c.cliente}</strong>
        <span className="mt-1 flex items-center gap-1.5 text-sm text-grafite" title={c.veiculo}>
          <Icone nome={c.tipo ?? "cliente"} className="size-4 text-indigo" />
          <span className="truncate">{c.veiculo}</span>
        </span>
      </Link>
      {c.mensalidade !== null && (
        <p className="dinheiro mt-2.5 text-lg font-bold">
          {reais(c.mensalidade)} <span className="text-sm font-normal text-grafite">por mês</span>
        </p>
      )}
      {c.pagamento?.tipo === "atrasado" && (
        <p className={`dinheiro font-bold text-perigo ${c.caso ? "mt-2.5 text-lg" : "mt-1 text-sm"}`}>
          {reais(c.pagamento.total_centavos)} <span className="font-normal">em atraso</span>
        </p>
      )}
      {c.plano && <p className="mt-0.5 text-sm text-grafite"><ComIcone nome="planos">Plano {c.plano}</ComIcone></p>}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
        {c.pagamento ? <SeloDoPix selo={c.pagamento} /> : !c.caso && <Validade cartao={c} encerrada={encerrada} />}
        <MoverEtapa compacto negociacao={c.id} cliente={c.cliente} etapa={c.etapa} pipeline={pipeline} grupos={grupos} mover={mover} pix={pix} />
      </div>
      {c.vendedor && <p className="mt-2 border-t border-linha pt-2 text-sm text-grafite"><ComIcone nome="cliente">{c.vendedor}</ComIcone></p>}
    </div>
  );
}

const TOM: Record<Situacao, string> = {
  sem_cotacao: "bg-ceu-claro text-indigo-fundo",
  valendo: "bg-sucesso-claro text-sucesso",
  vencendo: "bg-aurora text-noite",
  vencida: "bg-perigo-claro text-perigo",
  fora: "bg-aurora text-noite",
};

function Validade({ cartao, encerrada }: { cartao: CartaoDoFunil; encerrada: boolean }) {
  const { situacao, validaAte } = cartao;
  const dia = validaAte && dataBr(validaAte).slice(0, 5);
  const texto = !dia ? (situacao === "fora" ? "Fora da tabela" : "Sem cotação") : situacao === "vencida" ? `Venceu ${dia}` : `Até ${dia}`;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold whitespace-nowrap ${encerrada ? "bg-nevoa text-grafite" : TOM[situacao]}`}>
      <Icone nome={ICONE_DA_SITUACAO[situacao]} className="size-3.5" />
      {texto}
    </span>
  );
}

/** RF44 e RF45. No lugar da validade: depois do Pix, o que importa é o pagamento */
function SeloDoPix({ selo }: { selo: SeloDoPagamento }) {
  const [tom, icone, texto]: [string, NomeDoIcone, string] =
    selo.tipo === "aguardando"
      ? ["bg-ceu-claro text-indigo-fundo", "pix", `Pix até ${dataBr(selo.vencimento).slice(0, 5)}`]
      : selo.tipo === "pago"
        ? ["bg-sucesso-claro text-sucesso", "visto", `Pago ${dataBr(hojeEmSaoPaulo(new Date(selo.em))).slice(0, 5)}`]
        : selo.tipo === "conferir"
          ? ["bg-aurora text-noite", "alerta", "Conferir pagamento"]
          : selo.tipo === "vencido"
            ? ["bg-perigo-claro text-perigo", "pix", "Pix vencido"]
            : selo.tipo === "contestado"
              ? ["bg-perigo-claro text-perigo", "cartao", selo.devolvido ? "Devolvido pelo cartão" : "Contestado no cartão"]
              : [
                "bg-perigo-claro text-perigo",
                "alerta",
                `${selo.quantas > 1 ? `${selo.quantas} atrasadas` : "Atrasada"} há ${selo.dias} ${plural(selo.dias, "dia", "dias")}`,
              ];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold whitespace-nowrap ${tom}`}>
      <Icone nome={icone} className="size-3.5" />
      {texto}
    </span>
  );
}
