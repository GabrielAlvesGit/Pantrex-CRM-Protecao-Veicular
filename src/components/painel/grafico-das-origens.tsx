import { CANAIS_DO_PEDIDO, fonteECampanha, resumoDosCanais, type ConversasDaCampanha, type ConversasDoCanal } from "@/domain/origem";

const pct = (parte: number, todo: number) => (todo ? Math.round((parte * 100) / todo) : 0);

interface Linha {
  chave: string;
  nome: string;
  /** O canal, embaixo do nome da campanha */
  detalhe?: string;
  abriram: number;
  enviaram: number;
}

/**
 * RF43. De onde vieram as conversas do período: por canal e, para os links marcados, por fonte e
 * campanha. Cada barra é quem abriu; a parte escura, quem enviou o pedido. Os números ficam ao lado,
 * e tudo também numa tabela.
 */
export function GraficoDasOrigens({ canais, campanhas, exemplo }: { canais: ConversasDoCanal[]; campanhas: ConversasDaCampanha[]; exemplo: string }) {
  // Do canal que mais trouxe para o que menos, empate em ordem alfabética. Sem registro vai por
  // último: é o que chegou antes de a origem ser anotada
  const nome = (c: ConversasDoCanal) => CANAIS_DO_PEDIDO[c.canal] ?? c.canal;
  const anotados = canais
    .filter((c) => c.canal !== "sem_registro")
    .sort((a, b) => b.abriram - a.abriram || b.enviaram - a.enviaram || nome(a).localeCompare(nome(b), "pt-BR"));
  const ordem = [...anotados, ...canais.filter((c) => c.canal === "sem_registro")];
  if (!ordem.length) return null;
  const porCanal: Linha[] = ordem.map((c) => ({ chave: c.canal, nome: nome(c), abriram: c.abriram, enviaram: c.enviaram }));
  const porCampanha: Linha[] = campanhas.map((c) => ({
    chave: JSON.stringify([c.canal, c.fonte, c.campanha]),
    nome: fonteECampanha(c) ?? "Sem nome",
    detalhe: CANAIS_DO_PEDIDO[c.canal] ?? c.canal,
    abriram: c.abriram,
    enviaram: c.enviaram,
  }));
  const semRegistro = ordem.some((c) => c.canal === "sem_registro");

  return (
    <figure data-tutorial="origens" aria-labelledby="titulo-origens" className="rounded-cartao border border-linha bg-papel px-3 py-6 md:px-6 md:py-8">
      <figcaption className="px-2">
        <h2 id="titulo-origens" className="text-xl font-bold">De onde vieram</h2>
        <p className="mt-1 text-grafite">{resumoDosCanais(canais)}</p>
        <ul aria-label="Legenda" className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-grafite">
          <ItemDaLegenda cor="bg-indigo-forte">Enviaram o pedido</ItemDaLegenda>
          <ItemDaLegenda cor="bg-prata">Abriram e não enviaram</ItemDaLegenda>
        </ul>
      </figcaption>

      <Barras rotulo="Por canal" linhas={porCanal} />

      <h3 className="mt-8 px-2 font-bold">Fontes e campanhas</h3>
      {porCampanha.length ? (
        <>
          <p className="mt-1 px-2 text-sm text-grafite">Só as conversas que vieram por um link com marcação (UTM).</p>
          <Barras rotulo="Por fonte e campanha" linhas={porCampanha} />
        </>
      ) : (
        <p className="mt-1 px-2 text-sm text-grafite">
          Nenhuma conversa veio por link com marcação neste período. Para separar por campanha, divulgue o link com a fonte e a campanha,
          como <span className="break-all text-noite">{exemplo}</span>.
        </p>
      )}

      {semRegistro && (
        <p className="mt-4 px-2 text-sm text-grafite">Sem registro: conversas abertas antes de 25/12, quando a origem ainda não era anotada.</p>
      )}
      <Tabela porCanal={porCanal} porCampanha={porCampanha} />
    </figure>
  );
}

/** Uma barra por linha, do tamanho de quem abriu, comparável entre as linhas da mesma lista */
function Barras({ rotulo, linhas }: { rotulo: string; linhas: Linha[] }) {
  const maior = Math.max(1, ...linhas.map((l) => l.abriram));
  return (
    <ul aria-label={rotulo} className="mt-4 divide-y divide-linha px-2">
      {linhas.map((l) => (
        <li key={l.chave} className="grid grid-cols-[minmax(0,1fr)_auto_3rem] items-center gap-x-3 gap-y-2 py-3 md:grid-cols-[14rem_minmax(0,1fr)_6rem_3rem]">
          <span className="min-w-0">
            <span className="block font-semibold wrap-anywhere">{l.nome}</span>
            {l.detalhe && <span className="block text-sm text-grafite">{l.detalhe}</span>}
          </span>
          <span className="col-span-3 row-start-2 flex h-3 md:col-span-1 md:col-start-2 md:row-start-1" aria-hidden="true">
            <span className="flex min-w-2 gap-0.5" style={{ width: `${(l.abriram / maior) * 100}%` }}>
              {l.enviaram > 0 && <span className="rounded-l-full bg-indigo-forte last:rounded-r-full" style={{ flex: `${l.enviaram} 1 0` }} />}
              {l.abriram > l.enviaram && <span className="rounded-r-full bg-prata first:rounded-l-full" style={{ flex: `${l.abriram - l.enviaram} 1 0` }} />}
            </span>
          </span>
          <span className="dinheiro text-right whitespace-nowrap text-grafite">
            <strong className="text-noite">{l.enviaram}</strong> de {l.abriram}
            <span className="sr-only"> enviaram o pedido</span>
          </span>
          <span className="dinheiro text-right font-semibold">{pct(l.enviaram, l.abriram)}%</span>
        </li>
      ))}
    </ul>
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

function Tabela({ porCanal, porCampanha }: { porCanal: Linha[]; porCampanha: Linha[] }) {
  const celula = "dinheiro py-2 pl-4 text-right";
  const partes = [
    { titulo: "Canal", legenda: "Conversas por canal", linhas: porCanal },
    { titulo: "Fonte e campanha", legenda: "Conversas por fonte e campanha", linhas: porCampanha },
  ].filter((p) => p.linhas.length);
  return (
    <details className="mt-6 border-t border-linha px-2 pt-2">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-indigo-forte underline-offset-4 hover:underline">
        Ver as origens em tabela
      </summary>
      {partes.map((p) => (
        <div key={p.titulo} className="overflow-x-auto pb-2">
          <table className="mt-2 w-full min-w-[24rem] text-sm">
            <caption className="sr-only">{p.legenda}</caption>
            <thead className="text-grafite">
              <tr className="border-b border-linha">
                <th scope="col" className="py-2 text-left font-medium">{p.titulo}</th>
                <th scope="col" className="py-2 pl-4 text-right font-medium">Abriram</th>
                <th scope="col" className="py-2 pl-4 text-right font-medium">Enviaram</th>
                <th scope="col" className="py-2 pl-4 text-right font-medium">De quem abriu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-linha">
              {p.linhas.map((l) => (
                <tr key={l.chave}>
                  <th scope="row" className="py-2 text-left font-semibold">
                    {l.nome}
                    {l.detalhe && <span className="block font-normal text-grafite">{l.detalhe}</span>}
                  </th>
                  <td className={celula}>{l.abriram}</td>
                  <td className={celula}>{l.enviaram}</td>
                  <td className={celula}>{pct(l.enviaram, l.abriram)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </details>
  );
}
