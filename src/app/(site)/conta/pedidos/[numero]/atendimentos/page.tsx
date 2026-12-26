import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NovoAtendimento } from "@/components/atendimento/novo-atendimento";
import { SeloDaSituacao, SeloDeNovidade } from "@/components/atendimento/selo";
import { TituloDaPagina } from "@/components/site/titulo-da-pagina";
import { Aviso } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { Toasts } from "@/components/ui/toast";
import {
  ASSUNTOS, ehAssunto, MOTIVOS, ordenarParaOCliente, podeEscrever, temNovidadeParaOCliente, type Atendimento, type Motivo,
} from "@/domain/atendimento";
import { veiculoDoPedido, type PedidoDoCliente } from "@/domain/conta";
import { atendimentosDoCliente } from "@/infrastructure/supabase/atendimentos";
import { exigirConta, lerMinhaConta } from "@/infrastructure/supabase/conta";
import { dataBr, hojeEmSaoPaulo } from "@/lib/formato";
import { abrirAtendimento } from "../../../atendimentos/acoes";

export const metadata: Metadata = { title: "Fale com o seu consultor", robots: { index: false } };

/** O dia de um instante, no calendário de São Paulo */
const diaDe = (iso: string) => dataBr(hojeEmSaoPaulo(new Date(iso)));

/**
 * RF46. Os atendimentos de um pedido e uma mensagem nova para o consultor, no lugar do WhatsApp.
 * `?assunto=` chega dos botões da área do cliente e já preenche o motivo, o título e a mensagem.
 * Tudo é lido pela conta logada: o número de um pedido de outra pessoa dá "não encontrado".
 */
export default async function AtendimentosDoPedido({ params, searchParams }: PageProps<"/conta/pedidos/[numero]/atendimentos">) {
  const conta = await exigirConta();
  const { numero: texto } = await params;
  if (!/^\d{1,9}$/.test(texto)) notFound();
  const numero = Number(texto);
  const { assunto } = await searchParams;

  let pedido: PedidoDoCliente | undefined;
  let todos: Atendimento[];
  try {
    const [pedidos, atendimentos] = await Promise.all([lerMinhaConta(), atendimentosDoCliente(conta.id)]);
    pedido = pedidos.find((p) => p.numero === numero);
    todos = atendimentos;
  } catch (e) {
    console.error("Atendimentos do pedido:", e instanceof Error ? e.message : e);
    return (
      <Moldura titulo="Fale com o seu consultor" pedido={numero}>
        <Aviso tom="perigo" titulo="Os atendimentos não carregaram agora." className="shadow-lg shadow-noite/5">
          <p>Atualize a página em alguns instantes. Nenhuma mensagem se perdeu.</p>
        </Aviso>
      </Moldura>
    );
  }
  if (!pedido) notFound();

  const doPedido = ordenarParaOCliente(todos.filter((a) => a.pedido === numero));
  const abertos: Partial<Record<Motivo, { numero: number; titulo: string }>> = {};
  for (const a of doPedido) if (podeEscrever(a.situacao)) abertos[a.motivo] ??= { numero: a.numero, titulo: a.titulo };
  const inicial = ehAssunto(assunto) ? ASSUNTOS[assunto] : undefined;
  const veiculo = veiculoDoPedido(pedido);

  const lista = doPedido.length > 0 && (
    <section aria-labelledby="titulo-lista" className="rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5">
      <h2 id="titulo-lista" className="px-5 pt-5 font-titulo text-2xl font-bold md:px-6 md:pt-6">
        Suas conversas com {pedido.vendedor}
      </h2>
      <ul className="mt-3 divide-y divide-linha border-t border-linha">
        {doPedido.map((a) => (
          <li key={a.numero}>
            <Link href={`/conta/atendimentos/${a.numero}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-nevoa md:px-6">
              <span className="min-w-0 space-y-1">
                <span className="block truncate font-semibold">{a.titulo}</span>
                <span className="block text-sm text-grafite">
                  {MOTIVOS[a.motivo]}. Nº {a.numero}, última mensagem em {diaDe(a.ultima_mensagem_em)}
                </span>
                <span className="flex flex-wrap gap-2 pt-1">
                  <SeloDaSituacao situacao={a.situacao} />
                  <SeloDeNovidade quantas={temNovidadeParaOCliente(a) ? 1 : 0} />
                </span>
              </span>
              <Icone nome="seguir" className="size-5 shrink-0 text-indigo-forte" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );

  const nova = (
    <section aria-labelledby="titulo-nova" className="rounded-cartao border border-linha bg-papel p-5 shadow-lg shadow-noite/5 md:p-6">
      <h2 id="titulo-nova" className="font-titulo text-2xl font-bold">
        {doPedido.length ? "Outro assunto" : `Escreva para ${pedido.vendedor}`}
      </h2>
      <p className="mt-1 mb-5 text-grafite">
        {pedido.vendedor} responde por aqui. Você vê a resposta nesta página e na sua área, sem precisar de WhatsApp.
      </p>
      <NovoAtendimento acao={abrirAtendimento.bind(null, numero)} inicial={inicial} abertos={abertos} enviarPara={`Enviar para ${pedido.vendedor}`} />
    </section>
  );

  return (
    <Moldura titulo={`Fale com ${pedido.vendedor}`} pedido={numero} veiculo={veiculo}>
      {inicial ? (
        <>
          {nova}
          {lista}
        </>
      ) : (
        <>
          {lista}
          {nova}
        </>
      )}
    </Moldura>
  );
}

function Moldura({ titulo, pedido, veiculo, children }: { titulo: string; pedido: number; veiculo?: string | null; children: React.ReactNode }) {
  return (
    <>
      <TituloDaPagina titulo={titulo}>
        Pedido nº {pedido}
        {veiculo ? `, ${veiculo}` : ""}. Tire dúvidas, peça uma proposta nova ou combine o pagamento, tudo registrado aqui.
      </TituloDaPagina>
      <div className="relative mx-auto -mt-12 max-w-3xl space-y-6 px-3 pb-16 md:-mt-16">
        {children}
        <div className="px-2">
          <BotaoLink estilo="discreto" icone="voltar" href="/conta">
            Voltar para os pedidos
          </BotaoLink>
        </div>
      </div>
      <Toasts />
    </>
  );
}
