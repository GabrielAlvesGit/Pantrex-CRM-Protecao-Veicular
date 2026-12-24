"use client";

import Link from "next/link";
import { useOptimistic, useRef, useState, useTransition, type PointerEvent as EventoDoPonteiro } from "react";
import { destinoNosGrupos, MotivoDaPerda, MoverEtapa, type AcaoDeMover } from "@/components/painel/mover-etapa";
import { Botao } from "@/components/ui/botao";
import { CampoDeBusca, Selecao } from "@/components/ui/campo";
import { ComIcone, Icone, type NomeDoIcone } from "@/components/ui/icone";
import { fazer } from "@/components/ui/toast";
import type { Etapa, GrupoDeEtapas, TipoDeEtapa } from "@/domain/negociacao";
import { normalizar } from "@/domain/motor/basico";
import type { TipoDeVeiculo } from "@/domain/tipos";
import { dataBr, reais } from "@/lib/formato";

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
  validaAte: string | null;
  situacao: Situacao;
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



/** Quanto o mouse anda, com o botão apertado, até deixar de ser um clique */
const FOLGA = 6;

/** Arrastar no computador; no celular e no teclado, o "Mover" de cada cartão faz o mesmo. */
export function Quadro({ etapas, pipeline, grupos, cartoes, mover }: {
  etapas: EtapaDoQuadro[];
  pipeline: string;
  grupos: GrupoDeEtapas[];
  cartoes: CartaoDoFunil[];
  mover: AcaoDeMover;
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
  const [aberta, setAberta] = useState(etapas[0]?.id ?? "");
  const [levando, setLevando] = useState<{ cartao: CartaoDoFunil; largura: number; translate: string } | null>(null);
  const [destino, setDestino] = useState<string | null>(null);
  const [perdendo, setPerdendo] = useState<{ cartao: CartaoDoFunil; para: string } | null>(null);
  const fantasma = useRef<HTMLDivElement>(null);
  const quadro = useRef<HTMLDivElement>(null);

  const termo = normalizar(busca);
  const vendedores = [...new Set(cartoes.flatMap((c) => c.vendedor ?? []))].sort((a, b) => a.localeCompare(b));
  const achados = atuais.filter(
    (c) => (!termo || [c.cliente, c.placa, c.veiculo].some((t) => normalizar(t).includes(termo))) && (!vendedor || c.vendedor === vendedor),
  );
  const visiveis = situacao ? achados.filter((c) => esta(c, situacao)) : achados;
  const filtrando = Boolean(termo || situacao || vendedor);
  const daEtapa = (e: string) => visiveis.filter((c) => c.etapa === e);

  const soltar = (cartao: CartaoDoFunil, para: string | null) => {
    const alvo = para && cartao.etapa !== para ? destinoNosGrupos(grupos, para, pipeline) : null;
    if (!alvo) return;
    if (alvo.tipo === "perdida") return setPerdendo({ cartao, para: alvo.id });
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
      <div data-tutorial="filtros" className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <CampoDeBusca rotulo="Cliente, placa ou veículo" value={busca} onChange={(e) => setBusca(e.target.value)} className="w-full sm:w-72" />
        <div role="group" aria-label="Filtrar pela cotação" className="flex flex-wrap gap-2">
          {(Object.keys(SITUACOES) as Situacao[]).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={situacao === s}
              onClick={() => setSituacao(situacao === s ? null : s)}
              className="flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-linha bg-papel px-3 font-medium hover:border-indigo aria-pressed:border-indigo-forte aria-pressed:bg-indigo-forte aria-pressed:text-white"
            >
              <Icone nome={ICONE_DA_SITUACAO[s]} className="size-4" />
              {SITUACOES[s]} <span className="dinheiro opacity-75">{achados.filter((c) => esta(c, s)).length}</span>
            </button>
          ))}
        </div>
        {vendedores.length > 1 && (
          <Selecao rotulo="Vendedor" rotuloOculto value={vendedor} onChange={(e) => setVendedor(e.target.value)} className="w-52">
            <option value="">Toda a equipe</option>
            {vendedores.map((v) => <option key={v}>{v}</option>)}
          </Selecao>
        )}
        {filtrando && (
          <Botao
            estilo="discreto"
            onClick={() => {
              setBusca("");
              setSituacao(null);
              setVendedor("");
            }}
          >
            Limpar filtros
          </Botao>
        )}
      </div>

      <div role="tablist" aria-label="Etapas" className="mb-5 flex flex-wrap gap-2 lg:hidden">
        {etapas.map((e, i) => (
          <button
            key={e.id}
            type="button"
            role="tab"
            aria-selected={aberta === e.id}
            onClick={() => setAberta(e.id)}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-linha bg-papel px-4 font-medium aria-selected:border-indigo-forte aria-selected:bg-ceu-claro aria-selected:text-indigo-fundo"
          >
            <span aria-hidden="true" className={`size-2.5 rounded-full ${corDa(e, i)}`} />
            {e.nome} <span className="dinheiro opacity-75">{daEtapa(e.id).length}</span>
          </button>
        ))}
      </div>

      <div
        ref={quadro}
        data-tutorial="etapas"
        data-levando={levando ? "" : undefined}
        className="select-none data-levando:**:cursor-grabbing lg:grid lg:min-h-0 lg:flex-1 lg:auto-cols-[minmax(12.5rem,1fr)] lg:grid-flow-col lg:grid-rows-[minmax(0,1fr)] lg:gap-3 lg:overflow-x-auto"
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
              className={`suave flex flex-col rounded-cartao lg:overflow-clip lg:border lg:bg-ceu-claro ${aberta === etapa.id ? "" : "max-lg:hidden"} ${
                recebe ? "lg:border-indigo lg:bg-ceu/45" : "lg:border-transparent"
              }`}
            >
              <span aria-hidden="true" className={`hidden h-1 shrink-0 lg:block ${corDa(etapa, i)}`} />
              <div className="px-4 pt-3 pb-2 max-lg:hidden">
                <h2 className="flex items-center gap-2 font-texto font-semibold">
                  <Icone nome={iconeDa(etapa, i)} className="size-5 shrink-0 text-indigo-forte" />
                  <span className="min-w-0 truncate">{etapa.nome}</span>
                  <span className="dinheiro ml-auto grid h-6 min-w-6 place-items-center rounded-full bg-papel px-2 text-sm text-indigo-fundo">{lista.length}</span>
                </h2>
                <p className="dinheiro min-h-5 text-sm text-grafite">{soma ? `${reais(soma)} por mês` : null}</p>
              </div>
              <ul className="space-y-2.5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-2.5 lg:pt-1 lg:pb-3 lg:scrollbar-thin">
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
                    <Cartao cartao={c} mover={mover} pipeline={pipeline} grupos={grupos} encerrada={encerrada(c)} />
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
          <Cartao cartao={levando.cartao} mover={mover} pipeline={pipeline} grupos={grupos} encerrada={encerrada(levando.cartao)} />
        </div>
      )}

      <MotivoDaPerda
        cliente={perdendo?.cartao.cliente ?? ""}
        aberto={perdendo !== null}
        aoFechar={() => setPerdendo(null)}
        aoConfirmar={(motivo) => mover(perdendo?.cartao.id ?? "", perdendo?.para ?? "", motivo)}
      />
    </>
  );
}

function Cartao({ cartao: c, mover, pipeline, grupos, encerrada }: {
  cartao: CartaoDoFunil;
  mover: AcaoDeMover;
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
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
        <Validade cartao={c} encerrada={encerrada} />
        <MoverEtapa compacto negociacao={c.id} cliente={c.cliente} etapa={c.etapa} pipeline={pipeline} grupos={grupos} mover={mover} />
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
