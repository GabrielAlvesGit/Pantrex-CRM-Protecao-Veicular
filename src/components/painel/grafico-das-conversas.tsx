import type { CSSProperties } from "react";
import { type EtapaDaConversa, type Funil, NOME_DA_ETAPA } from "@/domain/conversa";
import { plural } from "@/lib/formato";

/** As três cores têm o mesmo sentido no resumo e no gráfico: seguiu, saiu sem deixar o celular, saiu depois dele */
export const COR = { seguiu: "bg-indigo-forte", semCelular: "bg-ceu", comCelular: "bg-sol-forte" } as const;

/** O nome curto de cada passo, embaixo do gráfico. O nome inteiro vai na dica e na tabela. */
const NOME_CURTO: Record<EtapaDaConversa, string> = {
  abriu: "Abriram",
  acordo: "De acordo",
  nome: "Nome",
  celular: "Celular",
  email: "E-mail",
  senha: "Senha",
  tipo: "Tipo do veículo",
  marca: "Marca",
  modelo: "Modelo",
  ano: "Ano",
  uf: "Estado",
  enviou: "Enviou",
};

interface Ponto {
  etapa: EtapaDaConversa;
  /** O nome inteiro, na dica e no leitor de tela */
  nome: string;
  chegaram: number;
  /** Quem respondeu e continua: a altura da curva */
  passaram: number;
  pararam: number;
  comCelular: boolean;
}

/** O passo da grade: 1, 2 ou 5 vezes uma potência de 10, para três ou quatro linhas no máximo */
export function passoDaGrade(alvo: number) {
  if (alvo <= 1) return 1;
  const base = 10 ** Math.floor(Math.log10(alvo));
  return [1, 2, 5, 10].map((m) => m * base).find((p) => p >= alvo) ?? 10 * base;
}

/**
 * RF42. Em cima, a curva de quantos continuam na conversa, etapa por etapa; embaixo, na mesma coluna,
 * quantos saíram em cada pergunta, na cor de quem já tinha deixado o celular ou não. A linha tracejada
 * marca a partir de onde quem sai já deixou o celular. No celular, o gráfico desliza dentro do quadro.
 */
export function GraficoDoFunil({ funil, nota }: { funil: Funil; nota: string | null }) {
  const maior = funil.linhas[funil.maiorParada];
  const pontos: Ponto[] = [
    { etapa: "abriu", nome: "Abriram a conversa", chegaram: funil.abriram, passaram: funil.abriram, pararam: 0, comCelular: false },
    ...funil.linhas.map((l) => ({
      etapa: l.etapa,
      nome: NOME_DA_ETAPA[l.etapa],
      chegaram: l.chegaram,
      passaram: l.passaram,
      pararam: l.pararam,
      comCelular: l.comCelular,
    })),
  ];
  const total = pontos.length;
  const passo = passoDaGrade(funil.abriram / 3);
  const grade = Array.from({ length: Math.floor(funil.abriram / passo) + 1 }, (_, i) => i * passo);
  // Um respiro acima de quem abriu, para o número caber sobre o primeiro ponto
  const teto = funil.abriram * 1.15;
  const y = (v: number) => 100 - (v / teto) * 100;
  const x = (i: number) => ((i + 0.5) / total) * 1000;
  const linha = pontos.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.passaram).toFixed(2)}`).join(" ");
  const area = `${linha} L${x(total - 1).toFixed(1)} 100 L${x(0).toFixed(1)} 100Z`;
  const maiorSaida = Math.max(1, ...pontos.map((p) => p.pararam));
  const limiar = pontos.findIndex((p) => p.comCelular);

  return (
    <figure data-tutorial="perguntas" aria-labelledby="titulo-funil" className="rounded-cartao border border-linha bg-papel px-3 py-6 md:px-6 md:py-8">
      <figcaption className="px-2">
        <h2 id="titulo-funil" className="text-xl font-bold">Etapa por etapa</h2>
        <p className="mt-1 text-grafite">
          {maior
            ? `A maior parada é ${maior.etapa === "enviou" ? "na conferência, antes de enviar" : `na etapa “${NOME_DA_ETAPA[maior.etapa]}”`}: ${maior.pararam} de ${maior.chegaram} ${plural(maior.pararam, "saiu", "saíram")} ali.`
            : "Ninguém saiu no meio da conversa."}
        </p>
        <ul aria-label="Legenda" className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-grafite">
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-0.5 w-4 shrink-0 rounded-full bg-indigo-forte" />
            Continuam na conversa
          </li>
          <ItemDaLegenda cor={COR.semCelular}>Saíram antes de deixar o celular</ItemDaLegenda>
          <ItemDaLegenda cor={COR.comCelular}>Saíram depois de deixar o celular</ItemDaLegenda>
        </ul>
      </figcaption>

      <div className="mt-4 overflow-x-auto px-2 pt-11 pb-1 [--h-curva:13rem] [--h-saidas:5rem] [--vao:1rem] sm:pt-8 md:[--h-curva:15rem]">
        <div className="flex" style={{ minWidth: `${total * 3 + 2}rem` }}>
          {/* A escala, à esquerda: quantas pessoas */}
          <div aria-hidden="true" className="relative h-(--h-curva) w-8 shrink-0">
            {grade.map((t) => (
              <span key={t} className="dinheiro absolute right-2 -translate-y-1/2 text-xs text-grafite" style={{ top: `${y(t)}%` }}>
                {t}
              </span>
            ))}
          </div>

          <div className="relative min-w-0 flex-1">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-(--h-curva)">
              {grade.map((t) => (
                <span key={t} className="absolute inset-x-0 border-t border-linha" style={{ top: `${y(t)}%` }} />
              ))}
              <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
                <path d={area} className="fill-indigo-forte/10" />
                <path
                  d={linha}
                  className="fill-none stroke-indigo-forte"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            </div>
            {limiar > 0 && <Limiar posicao={(limiar / total) * 100} />}

            <ol aria-label="Quantos continuam a cada pergunta" className="relative grid" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}>
              {pontos.map((p, i) => (
                <Coluna
                  key={p.etapa}
                  ponto={p}
                  y={y(p.passaram)}
                  saida={(p.pararam / maiorSaida) * 72}
                  lado={i <= 1 ? "left-0" : i >= total - 2 ? "right-0" : "left-1/2 -translate-x-1/2"}
                  numero={i === 0 || i === total - 1}
                  maior={p.etapa === maior?.etapa}
                />
              ))}
            </ol>
          </div>
        </div>
      </div>

      {total > 7 && <p className="mt-2 px-2 text-xs text-grafite sm:hidden">Deslize o gráfico para o lado para ver todas as perguntas.</p>}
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

/**
 * A linha tracejada entre a pergunta do celular e a seguinte, com o nome em cima. No celular, o gráfico
 * desliza e só o começo aparece: o nome vai à esquerda da linha, em duas linhas, onde cabe na tela.
 */
function Limiar({ posicao }: { posicao: number }) {
  const lado = posicao > 60 ? "right-2 text-right" : posicao <= 25 ? "left-2" : "right-2 text-right sm:right-auto sm:left-2 sm:text-left";
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-0 h-[calc(var(--h-curva)_+_var(--vao)_+_var(--h-saidas))]"
      style={{ left: `${posicao}%` }}
    >
      <span
        className="absolute inset-y-0 -left-px w-[1.5px]"
        style={{ backgroundImage: "repeating-linear-gradient(to bottom, var(--color-grafite) 0 6px, transparent 6px 10px)" }}
      />
      <span className={`absolute bottom-full mb-2 w-40 text-xs leading-tight text-grafite sm:w-max sm:whitespace-nowrap ${lado}`}>
        Daqui em diante, quem sai já deixou o celular
      </span>
    </div>
  );
}

interface ColunaProps {
  ponto: Ponto;
  /** A altura do ponto, de cima para baixo, em % da curva */
  y: number;
  /** A altura da barra de quem saiu, em % da faixa de baixo */
  saida: number;
  /** Onde a dica se apoia, para não sair do quadro nas pontas */
  lado: string;
  numero: boolean;
  maior: boolean;
}

/** Uma pergunta: o ponto na curva, a barra de quem saiu e o nome. A régua e a dica aparecem no mouse, no toque e no teclado. */
function Coluna({ ponto: p, y, saida, lado, numero, maior }: ColunaProps) {
  const seguiram = p.etapa === "enviou" ? plural(p.passaram, "enviou", "enviaram") : plural(p.passaram, "seguiu", "seguiram");
  const sairam = `${p.pararam} ${plural(p.pararam, "saiu", "saíram")}`;
  const resumo =
    p.etapa === "abriu"
      ? `${p.chegaram} ${plural(p.chegaram, "pessoa", "pessoas")}.`
      : `${p.chegaram} ${plural(p.chegaram, "chegou", "chegaram")}, ${p.passaram} ${seguiram}, ${sairam}${p.pararam ? (p.comCelular ? " depois de deixar o celular" : " antes de deixar o celular") : ""}.${maior ? " Maior parada." : ""}`;
  // No alto da curva, a dica fica embaixo do ponto; mais abaixo, em cima dele
  const posicaoDaDica: CSSProperties = y < 50 ? { top: `calc(${y}% + 0.875rem)` } : { bottom: `calc(${100 - y}% + 0.875rem)` };

  return (
    <li tabIndex={0} className="group/coluna relative rounded-campo outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-forte">
      <span className="sr-only">{`${p.nome}: ${resumo}`}</span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-1/2 h-[calc(var(--h-curva)_+_var(--vao)_+_var(--h-saidas))] w-px bg-noite/25 opacity-0 group-hover/coluna:opacity-100 group-focus/coluna:opacity-100"
      />

      <div aria-hidden="true" className="relative h-(--h-curva)">
        {numero && (
          <span className="dinheiro absolute left-1/2 -translate-x-1/2 text-sm font-semibold" style={{ top: `calc(${y}% - 1.75rem)` }}>
            {p.passaram}
          </span>
        )}
        <span
          className="suave absolute left-1/2 size-2.5 -translate-1/2 rounded-full bg-indigo-forte ring-2 ring-papel group-hover/coluna:scale-150 group-focus/coluna:scale-150"
          style={{ top: `${y}%` }}
        />
        <Dica ponto={p} seguiram={seguiram} lado={lado} posicao={posicaoDaDica} />
      </div>

      <div aria-hidden="true" className="relative mt-(--vao) h-(--h-saidas) border-b border-linha">
        {p.pararam > 0 && (
          <>
            <span
              className={`absolute bottom-0 left-1/2 w-[min(1.5rem,50%)] -translate-x-1/2 rounded-t-[4px] ${p.comCelular ? COR.comCelular : COR.semCelular}`}
              style={{ height: `max(2px, ${saida}%)` }}
            />
            <span
              className={`dinheiro absolute left-1/2 -translate-x-1/2 text-xs font-semibold whitespace-nowrap ${maior ? "rounded-full px-1.5 ring-2 ring-sol" : ""}`}
              style={{ bottom: `calc(${saida}% + 0.375rem)` }}
            >
              {p.pararam}
            </span>
          </>
        )}
      </div>

      <p aria-hidden="true" className="mt-2 px-0.5 text-center text-xs leading-tight text-grafite group-hover/coluna:text-noite group-focus/coluna:text-noite">
        {NOME_CURTO[p.etapa]}
      </p>
    </li>
  );
}

/** Os números da pergunta. O número vem primeiro; a cor ao lado diz de qual parte do gráfico ele é. */
function Dica({ ponto: p, seguiram, lado, posicao }: { ponto: Ponto; seguiram: string; lado: string; posicao: CSSProperties }) {
  return (
    <span
      className={`pointer-events-none invisible absolute z-20 w-max max-w-60 rounded-campo border border-linha bg-papel px-3 py-2 text-sm leading-relaxed text-noite opacity-0 shadow-lg group-hover/coluna:visible group-hover/coluna:opacity-100 group-focus/coluna:visible group-focus/coluna:opacity-100 ${lado}`}
      style={posicao}
    >
      <span className="block font-semibold">{p.nome}</span>
      {p.etapa === "abriu" ? (
        <span className="block">
          <strong>{p.chegaram}</strong> {plural(p.chegaram, "abriu", "abriram")} a conversa
        </span>
      ) : (
        <>
          <span className="block text-grafite">
            <strong className="text-noite">{p.chegaram}</strong> {plural(p.chegaram, "chegou", "chegaram")} a esta pergunta
          </span>
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className={`h-0.5 w-3 shrink-0 rounded-full ${COR.seguiu}`} />
            <span>
              <strong>{p.passaram}</strong> {seguiram}
            </span>
          </span>
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className={`h-1 w-3 shrink-0 rounded-full ${p.comCelular ? COR.comCelular : COR.semCelular}`} />
            <span>
              <strong>{p.pararam}</strong> {plural(p.pararam, "saiu", "saíram")} aqui
              {p.pararam > 0 && ` (${Math.round((p.pararam * 100) / p.chegaram)}%)`}
            </span>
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
          <caption className="sr-only">Etapa por etapa, em números</caption>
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
