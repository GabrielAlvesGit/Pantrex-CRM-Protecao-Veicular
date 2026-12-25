"use client";

import { Fragment, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import type { ConversasDoDia } from "@/domain/conversa";
import { plural } from "@/lib/formato";
import { passoDaGrade } from "./grafico-das-conversas";

const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

// As datas chegam prontas do banco ("aaaa-mm-dd"): os nomes saem da própria data, iguais no servidor e no navegador
const semanaDe = (dia: string) => SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()] ?? "";
const curto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const comMaiuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
/** "Quinta, 24 de dezembro" */
function porExtenso(dia: string) {
  const numero = Number(dia.slice(8, 10));
  return `${comMaiuscula(semanaDe(dia))}, ${numero === 1 ? "1º" : numero} de ${MESES[Number(dia.slice(5, 7)) - 1]}`;
}
const pct = (parte: number, todo: number) => (todo ? Math.round((parte * 100) / todo) : 0);
const abriramNo = (d: ConversasDoDia, curto = false) => `${d.abriram} ${plural(d.abriram, "abriu", "abriram")}${curto ? "" : " a conversa"}`;
const enviaramNo = (d: ConversasDoDia, curto = false) =>
  `${d.enviaram} ${plural(d.enviaram, "enviou", "enviaram")}${curto ? "" : " o pedido"}${d.abriram ? ` (${pct(d.enviaram, d.abriram)}%)` : ""}`;

/** As teclas do gráfico: uma seta anda um dia; Page Up e Page Down, uma semana */
const PULO: Record<string, (atual: number, ultimo: number) => number> = {
  ArrowLeft: (a) => a - 1,
  ArrowDown: (a) => a - 1,
  ArrowRight: (a) => a + 1,
  ArrowUp: (a) => a + 1,
  PageDown: (a) => a - 7,
  PageUp: (a) => a + 7,
  Home: () => 0,
  End: (_, u) => u,
};

/**
 * RF42, dia a dia. Duas linhas na mesma escala: quantas pessoas abriram a conversa (cinza, o total) e
 * quantas delas enviaram o pedido (índigo, a mesma cor de "enviaram" no resumo). A conversa conta no
 * dia em que foi aberta. A régua e os números do dia seguem o mouse, o dedo e as setas do teclado:
 * no computador, numa caixa ao lado da régua; no celular, numa linha fixa acima do gráfico, que o
 * dedo não cobre.
 */
export function GraficoDiaADia({ dias }: { dias: ConversasDoDia[] }) {
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const total = dias.length;
  const ultimo = total - 1;
  const ativo = escolhido !== null && escolhido <= ultimo ? escolhido : null;
  if (total === 0) return null;

  const maior = Math.max(1, ...dias.map((d) => d.abriram));
  const passo = passoDaGrade(maior / 4);
  const grade = Array.from({ length: Math.floor(maior / passo) + 1 }, (_, i) => i * passo);
  // Um respiro acima do dia mais cheio, para o número caber sobre o ponto
  const teto = maior * 1.15;
  const y = (v: number) => 100 - (v / teto) * 100;
  const x = (i: number) => ((i + 0.5) / total) * 100;
  const tracar = (valor: (d: ConversasDoDia) => number) =>
    dias.map((d, i) => `${i ? "L" : "M"}${(x(i) * 10).toFixed(1)} ${y(valor(d)).toFixed(2)}`).join(" ");
  const fechar = (linha: string) => `${linha} L${(x(ultimo) * 10).toFixed(1)} 100 L${(x(0) * 10).toFixed(1)} 100Z`;
  const abriram = tracar((d) => d.abriram);
  const enviaram = tracar((d) => d.enviaram);

  // O dia mais cheio; no empate, o mais recente
  const pico = dias.reduce((m, d, i) => (d.abriram >= (dias[m]?.abriram ?? 0) ? i : m), 0);
  const melhor = dias[pico]!;
  const quando = (i: number) => (i === ultimo ? "hoje" : i === ultimo - 1 ? "ontem" : `${semanaDe(dias[i]!.dia)}, ${curto(dias[i]!.dia)}`);
  // As datas embaixo contam de hoje para trás: todo dia, a cada 5 ou a cada 15
  const intervalo = total <= 7 ? 1 : total <= 31 ? 5 : 15;
  const marcas = dias.map((_, i) => i).filter((i) => (ultimo - i) % intervalo === 0);
  const d = ativo === null ? null : dias[ativo];

  const diaNoPonto = (e: PointerEvent<HTMLElement>) => {
    const caixa = e.currentTarget.getBoundingClientRect();
    return Math.min(ultimo, Math.max(0, Math.floor(((e.clientX - caixa.left) / caixa.width) * total)));
  };
  const andar = (e: KeyboardEvent<HTMLElement>) => {
    const pulo = PULO[e.key];
    if (!pulo) return;
    e.preventDefault();
    setEscolhido(Math.min(ultimo, Math.max(0, pulo(ativo ?? ultimo, ultimo))));
  };

  return (
    <figure aria-labelledby="titulo-dia-a-dia" className="rounded-cartao border border-linha bg-papel px-3 py-6 md:px-6 md:py-8">
      <figcaption className="px-2">
        <h2 id="titulo-dia-a-dia" className="text-xl font-bold">Dia a dia</h2>
        <p className="mt-1 text-grafite">
          {`O dia com mais movimento foi ${quando(pico)}: ${melhor.abriram} ${plural(melhor.abriram, "pessoa abriu", "pessoas abriram")} a conversa e ${melhor.enviaram} ${plural(melhor.enviaram, "enviou", "enviaram")} o pedido.`}
        </p>
        <ul aria-label="Legenda" className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-grafite">
          <ItemDaLegenda cor="bg-prata">Abriram a conversa</ItemDaLegenda>
          <ItemDaLegenda cor="bg-indigo-forte">Enviaram o pedido</ItemDaLegenda>
        </ul>
      </figcaption>

      {/* No celular, os números do dia escolhido ficam aqui, fora do alcance do dedo */}
      <div aria-hidden="true" className="mt-4 min-h-12 px-2 text-sm leading-snug md:hidden">
        {d ? (
          <>
            <p className="font-semibold">{`${porExtenso(d.dia)}${ativo === ultimo ? " (hoje)" : ""}`}</p>
            <p className="flex flex-wrap gap-x-4">
              <Valor cor="bg-prata">{abriramNo(d, true)}</Valor>
              <Valor cor="bg-indigo-forte">{enviaramNo(d, true)}</Valor>
            </p>
          </>
        ) : (
          <p className="pt-3 text-grafite">Toque no gráfico e arraste o dedo para ver cada dia.</p>
        )}
      </div>

      <div className="mt-6 flex px-2 md:mt-8">
        {/* A escala, à esquerda: quantas pessoas */}
        <div aria-hidden="true" className="relative h-48 w-8 shrink-0 md:h-56">
          {grade.map((t) => (
            <span key={t} className="dinheiro absolute right-2 -translate-y-1/2 text-xs text-grafite" style={{ top: `${y(t)}%` }}>
              {t}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div className="relative h-48 md:h-56">
            <div aria-hidden="true" className="absolute inset-0">
              {grade.map((t) => (
                <span key={t} className="absolute inset-x-0 border-t border-linha" style={{ top: `${y(t)}%` }} />
              ))}
              <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
                <path d={fechar(abriram)} className="fill-prata/10" />
                <path d={fechar(enviaram)} className="fill-indigo-forte/10" />
                <Traco d={abriram} className="stroke-prata" />
                <Traco d={enviaram} className="stroke-indigo-forte" />
              </svg>
              {/* Na semana, um ponto por dia; no mês e no trimestre, só no dia escolhido */}
              {total <= 14 &&
                dias.map((dia, i) => (
                  <Fragment key={dia.dia}>
                    <Ponto x={x(i)} y={y(dia.abriram)} cor="bg-prata" />
                    <Ponto x={x(i)} y={y(dia.enviaram)} cor="bg-indigo-forte" />
                  </Fragment>
                ))}
              <span
                className="dinheiro absolute -translate-x-1/2 text-sm font-semibold"
                style={{ left: `${x(pico)}%`, top: `calc(${y(melhor.abriram)}% - 1.75rem)` }}
              >
                {melhor.abriram}
              </span>
              {d && ativo !== null && (
                <>
                  <span className="absolute inset-y-0 w-px -translate-x-1/2 bg-noite/25" style={{ left: `${x(ativo)}%` }} />
                  <Ponto x={x(ativo)} y={y(d.abriram)} cor="bg-prata" grande />
                  <Ponto x={x(ativo)} y={y(d.enviaram)} cor="bg-indigo-forte" grande />
                  <Dica
                    dia={d}
                    hoje={ativo === ultimo}
                    posicao={x(ativo) > 50 ? { right: `calc(${100 - x(ativo)}% + 0.75rem)` } : { left: `calc(${x(ativo)}% + 0.75rem)` }}
                  />
                </>
              )}
            </div>

            <div
              role="slider"
              tabIndex={0}
              aria-label="Dia do gráfico"
              aria-valuemin={0}
              aria-valuemax={ultimo}
              aria-valuenow={ativo ?? ultimo}
              aria-valuetext={`${porExtenso(dias[ativo ?? ultimo]!.dia)}: ${abriramNo(dias[ativo ?? ultimo]!)}, ${enviaramNo(dias[ativo ?? ultimo]!)}.`}
              onPointerDown={(e) => setEscolhido(diaNoPonto(e))}
              onPointerMove={(e) => {
                // O mouse só passando; o dedo, arrastando
                if (e.pointerType === "mouse" || e.buttons > 0) setEscolhido(diaNoPonto(e));
              }}
              onPointerLeave={(e) => {
                // No toque, os números ficam até tocar fora do gráfico
                if (e.pointerType === "mouse") setEscolhido(null);
              }}
              onFocus={() => setEscolhido((atual) => atual ?? ultimo)}
              onBlur={() => setEscolhido(null)}
              onKeyDown={andar}
              className="absolute inset-0 cursor-crosshair touch-pan-y rounded-campo outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-forte"
            />
          </div>

          <div aria-hidden="true" className="relative mt-2 h-4 text-xs text-grafite">
            {marcas.map((i) => (
              <span key={i} className="dinheiro absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${x(i)}%` }}>
                {i === ultimo ? "Hoje" : curto(dias[i]!.dia)}
              </span>
            ))}
          </div>
        </div>
      </div>

      <TabelaDosDias dias={dias} />
    </figure>
  );
}

function Traco({ d, className }: { d: string; className: string }) {
  return (
    <path d={d} className={`fill-none ${className}`} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
  );
}

function Ponto({ x, y, cor, grande }: { x: number; y: number; cor: string; grande?: boolean }) {
  return (
    <span
      className={`absolute -translate-1/2 rounded-full ring-2 ring-papel ${grande ? "size-3" : "size-2"} ${cor}`}
      style={{ left: `${x}%`, top: `${y}%` }}
    />
  );
}

function ItemDaLegenda({ cor, children }: { cor: string; children: string }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden="true" className={`h-0.5 w-4 shrink-0 rounded-full ${cor}`} />
      {children}
    </li>
  );
}

/** Um número com o traço da linha de onde ele vem */
function Valor({ cor, children }: { cor: string; children: string }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className={`h-0.5 w-3 shrink-0 rounded-full ${cor}`} />
      {children}
    </span>
  );
}

/** Os números do dia, ao lado da régua (computador). O número vem primeiro; o traço diz de qual linha ele é. */
function Dica({ dia: d, hoje, posicao }: { dia: ConversasDoDia; hoje: boolean; posicao: CSSProperties }) {
  return (
    <span
      className="pointer-events-none absolute top-0 z-20 w-max max-w-64 rounded-campo border border-linha bg-papel px-3 py-2 text-sm leading-relaxed text-noite shadow-lg max-md:hidden"
      style={posicao}
    >
      <span className="block font-semibold">{`${porExtenso(d.dia)}${hoje ? " (hoje)" : ""}`}</span>
      <Valor cor="bg-prata">{abriramNo(d)}</Valor>
      <Valor cor="bg-indigo-forte">{enviaramNo(d)}</Valor>
    </span>
  );
}

/** Para quem prefere ler os números: só os dias com conversa, do mais recente ao mais antigo */
function TabelaDosDias({ dias }: { dias: ConversasDoDia[] }) {
  const comConversa = dias.filter((d) => d.abriram > 0).reverse();
  const celula = "dinheiro py-2 pl-4 text-right";
  return (
    <details className="mt-6 border-t border-linha px-2 pt-2">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-indigo-forte underline-offset-4 hover:underline">
        Ver os dias em tabela
      </summary>
      <div className="overflow-x-auto pb-2">
        <table className="w-full min-w-[24rem] text-sm">
          <caption className="sr-only">Conversas por dia, do mais recente ao mais antigo</caption>
          <thead className="text-grafite">
            <tr className="border-b border-linha">
              <th scope="col" className="py-2 text-left font-medium">Dia</th>
              <th scope="col" className="py-2 pl-4 text-right font-medium">Abriram</th>
              <th scope="col" className="py-2 pl-4 text-right font-medium">Enviaram</th>
              <th scope="col" className="py-2 pl-4 text-right font-medium">De quem abriu</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-linha">
            {comConversa.map((d) => (
              <tr key={d.dia}>
                <th scope="row" className="py-2 text-left font-semibold">{`${comMaiuscula(semanaDe(d.dia))}, ${curto(d.dia)}`}</th>
                <td className={celula}>{d.abriram}</td>
                <td className={celula}>{d.enviaram}</td>
                <td className={celula}>{pct(d.enviaram, d.abriram)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-sm text-grafite">Os dias em que ninguém abriu a conversa ficam de fora.</p>
    </details>
  );
}
