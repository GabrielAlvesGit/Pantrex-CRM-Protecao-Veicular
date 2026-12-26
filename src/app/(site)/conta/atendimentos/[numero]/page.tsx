import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mensagens } from "@/components/atendimento/mensagens";
import { AtualizarAConversa, Responder } from "@/components/atendimento/responder";
import { SeloDaSituacao } from "@/components/atendimento/selo";
import { TituloDaPagina } from "@/components/site/titulo-da-pagina";
import { Aviso } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { ComOrdinais } from "@/components/ui/ordinais";
import { Toasts } from "@/components/ui/toast";
import { podeEscrever, SOBRE_O_MOTIVO, type Conversa } from "@/domain/atendimento";
import { primeiroNome } from "@/domain/conversa";
import { atendimentoDoCliente } from "@/infrastructure/supabase/atendimentos";
import { exigirConta } from "@/infrastructure/supabase/conta";
import { dataBr, hojeEmSaoPaulo } from "@/lib/formato";
import { responderAtendimento } from "../acoes";

export const metadata: Metadata = { title: "Atendimento", robots: { index: false } };

/**
 * RF46. A conversa de um atendimento na área do cliente. Abrir é ler: o aviso de resposta nova some.
 * Enquanto está aberta, a página confere sozinha a cada 3 segundos. Lida pela conta logada: o número
 * de um atendimento de outra pessoa dá "não encontrado".
 */
export default async function AtendimentoDoCliente({ params }: PageProps<"/conta/atendimentos/[numero]">) {
  const conta = await exigirConta();
  const { numero: texto } = await params;
  if (!/^\d{1,15}$/.test(texto)) notFound();
  const numero = Number(texto);

  let conversa: Conversa | null;
  try {
    conversa = await atendimentoDoCliente(conta.id, numero);
  } catch (e) {
    console.error("Atendimento na área do cliente:", e instanceof Error ? e.message : e);
    return (
      <Moldura numero={numero}>
        <Aviso tom="perigo" titulo="A conversa não carregou agora." className="shadow-lg shadow-noite/5">
          <p>Atualize a página em alguns instantes. Nenhuma mensagem se perdeu.</p>
        </Aviso>
      </Moldura>
    );
  }
  if (!conversa) notFound();
  const { atendimento: a, mensagens } = conversa;
  const aberto = podeEscrever(a.situacao);

  return (
    <Moldura numero={a.numero} pedido={a.pedido} sobre={SOBRE_O_MOTIVO[a.motivo]}>
      <section aria-labelledby="titulo-conversa" className="overflow-hidden rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-linha px-5 py-4 md:px-6">
          <div className="min-w-0">
            <h2 id="titulo-conversa" className="font-titulo text-2xl font-bold wrap-anywhere">
              <ComOrdinais>{a.titulo}</ComOrdinais>
            </h2>
            <p className="text-grafite">Com {a.vendedor}, da Pantrex</p>
          </div>
          <SeloDaSituacao situacao={a.situacao} />
        </div>
        {a.situacao === "resolvido" && (
          <Aviso tom="sucesso" className="mx-4 mt-4 md:mx-6">
            <p>
              {a.vendedor} marcou este atendimento como resolvido. Se ainda precisar de algo, é só responder: ele volta para análise.
            </p>
          </Aviso>
        )}
        <Mensagens mensagens={mensagens} meuLado="cliente" cliente={primeiroNome(a.cliente)} hoje={hojeEmSaoPaulo()} />
        {aberto ? (
          <Responder enviar={responderAtendimento.bind(null, a.numero)} rotulo={`Responder a ${a.vendedor}`} />
        ) : (
          <div className="space-y-2 border-t border-linha bg-nevoa px-5 py-4 md:px-6">
            <p className="font-semibold">
              Concluído{a.concluido_em ? ` em ${dataBr(hojeEmSaoPaulo(new Date(a.concluido_em)))}` : ""}
              {a.concluido_por ? ` por ${a.concluido_por}` : ""}
            </p>
            {a.resumo && <p className="whitespace-pre-wrap wrap-break-word">{a.resumo}</p>}
            <p className="text-grafite">
              Para outro assunto,{" "}
              <Link href={`/conta/pedidos/${a.pedido}/atendimentos`} className="font-semibold text-indigo-forte underline underline-offset-4">
                abra um novo atendimento
              </Link>
              .
            </p>
          </div>
        )}
      </section>
      {aberto && <AtualizarAConversa />}
    </Moldura>
  );
}

function Moldura({ numero, pedido, sobre, children }: { numero: number; pedido?: number; sobre?: string | null; children: React.ReactNode }) {
  return (
    <>
      <TituloDaPagina titulo={`Atendimento nº ${numero}`}>
        {pedido ? `Pedido nº ${pedido}${sobre ? `, ${sobre}` : ""}. ` : ""}As respostas aparecem aqui assim que chegam.
      </TituloDaPagina>
      <div className="relative mx-auto -mt-12 max-w-3xl space-y-6 px-3 pb-16 md:-mt-16">
        {children}
        <div className="flex flex-wrap gap-x-4 gap-y-2 px-2">
          {pedido && (
            <BotaoLink estilo="discreto" icone="voltar" href={`/conta/pedidos/${pedido}/atendimentos`}>
              Conversas deste pedido
            </BotaoLink>
          )}
          <BotaoLink estilo="discreto" icone="inicio" href="/conta">
            Área do cliente
          </BotaoLink>
        </div>
      </div>
      <Toasts />
    </>
  );
}
