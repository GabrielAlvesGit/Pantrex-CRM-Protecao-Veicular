import Link from "next/link";
import { Icone } from "@/components/ui/icone";
import type { Negociacao } from "@/domain/negociacao";
import { APARELHOS, CANAIS_DO_PEDIDO, CLIQUES, canalDoPedido, duracao, fonteECampanha, type CanalDoPedido } from "@/domain/origem";
import { dataHoraBr } from "@/lib/formato";

/** Os canais que não dizem muito pelo nome ganham uma frase */
const EXPLICACAO: Partial<Record<CanalDoPedido, string>> = {
  direto: "Abriu o link sem marcação e sem passar por outro site: digitou o endereço, usou um favorito ou recebeu o link numa mensagem.",
  outras: "Veio por um link marcado que não é de anúncio, rede social, busca, WhatsApp nem e-mail, como um QR code impresso.",
  painel: "Cadastrado no painel, sem passar pela conversa do site.",
  sem_registro: "Chegou antes de o sistema anotar a origem dos pedidos.",
};

type Linha = [rotulo: string, valor: string | null | undefined, dica?: string];

/** RF43. De onde o cliente veio: o canal, as marcações do link (UTM) e o caminho até o pedido */
export function DeOndeVeio({ negociacao: n, formulario, venda }: {
  negociacao: Negociacao;
  formulario: string | null;
  /** RF45: o caso de inadimplência veio de uma venda, não de um canal */
  venda?: { id: string; numero: number | null } | null;
}) {
  if (venda) {
    return (
      <section aria-labelledby="titulo-origem" className="rounded-cartao border border-linha bg-papel p-5">
        <h2 id="titulo-origem" className="text-xl font-bold">De onde veio</h2>
        <p className="mt-3 text-grafite">
          Aberto sozinho quando uma mensalidade da venda do{" "}
          <Link href={`/painel/negociacoes/${venda.id}`} className="font-semibold text-indigo-forte underline underline-offset-4">
            pedido {venda.numero ?? ""}
          </Link>{" "}
          venceu sem pagamento.
        </p>
      </section>
    );
  }
  const canal = canalDoPedido(n);
  const o = n.origem ?? {};
  const resumo = fonteECampanha(o);
  const marcacoes = ([
    ["Fonte", o.fonte, "utm_source"],
    ["Mídia", o.midia, "utm_medium"],
    ["Campanha", o.campanha, "utm_campaign"],
    ["Termo", o.termo, "utm_term"],
    ["Conteúdo", o.conteudo, "utm_content"],
  ] satisfies Linha[]).filter(([, valor]) => valor);
  const caminho = ([
    ["Clique de anúncio", o.clique && CLIQUES[o.clique]],
    ["Site de origem", o.site],
    ["Página de entrada", o.pagina],
    ["Formulário", formulario],
    ["Aparelho", o.aparelho && APARELHOS[o.aparelho]],
    ["Abriu a conversa", o.conversa_em && dataHoraBr(o.conversa_em)],
    ["Tempo até o pedido", o.conversa_em && duracao(o.conversa_em, n.criado_em)],
  ] satisfies Linha[]).filter(([, valor]) => valor);

  return (
    <section data-tutorial="origem" aria-labelledby="titulo-origem" className="rounded-cartao border border-linha bg-papel p-5">
      <h2 id="titulo-origem" className="text-xl font-bold">De onde veio</h2>
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-ceu-claro px-3 py-1 text-sm font-semibold text-indigo-fundo">
          <Icone nome="externo" className="size-4" />
          {CANAIS_DO_PEDIDO[canal]}
        </span>
        {resumo && <span className="font-medium wrap-anywhere">{resumo}</span>}
      </p>
      {EXPLICACAO[canal] && <p className="mt-3 text-sm text-grafite">{EXPLICACAO[canal]}</p>}
      {marcacoes.length > 0 && (
        <>
          <h3 className="mt-5 text-sm font-semibold text-grafite">Marcações do link (UTM)</h3>
          <Lista linhas={marcacoes} />
        </>
      )}
      {caminho.length > 0 && <Lista linhas={caminho} className={marcacoes.length ? "mt-4" : "mt-5"} />}
    </section>
  );
}

function Lista({ linhas, className = "mt-2" }: { linhas: Linha[]; className?: string }) {
  return (
    <dl className={`divide-y divide-linha border-t border-linha ${className}`}>
      {linhas.map(([rotulo, valor, dica]) => (
        <div key={rotulo} className="flex justify-between gap-6 py-2.5">
          <dt className="shrink-0 text-grafite" title={dica}>{rotulo}</dt>
          <dd className="min-w-0 text-right font-medium wrap-anywhere">{valor}</dd>
        </div>
      ))}
    </dl>
  );
}
