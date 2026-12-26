import type { Metadata } from "next";
import { COTACAO_DO_SITE } from "@/components/site/paginas";
import { TituloDaPagina } from "@/components/site/titulo-da-pagina";
import { Aviso, Vazio } from "@/components/ui/aviso";
import { Botao, BotaoLink } from "@/components/ui/botao";
import { Toasts } from "@/components/ui/toast";
import type { PedidoDoCliente } from "@/domain/conta";
import { exigirConta, lerMinhaConta } from "@/infrastructure/supabase/conta";
import { hojeEmSaoPaulo } from "@/lib/formato";
import { sair } from "./acoes";
import { CartaoDoPedido } from "./pedido";

export const metadata: Metadata = { title: "Área do cliente", robots: { index: false } };

/**
 * RF47. A área do cliente: cada pedido com a situação e o próximo passo, sem precisar chamar ninguém.
 * `?pedido=N` chega do fim da conversa e confirma o pedido que acabou de entrar, se ele for desta conta.
 */
export default async function AreaDoCliente({ searchParams }: PageProps<"/conta">) {
  const conta = await exigirConta();
  const { pedido: recemEnviado } = await searchParams;
  let pedidos: PedidoDoCliente[] | null = null;
  try {
    pedidos = await lerMinhaConta();
  } catch (e) {
    console.error("Área do cliente:", e instanceof Error ? e.message : e);
  }
  const primeiroNome = conta.nome.trim().split(/\s+/)[0];
  const hoje = hojeEmSaoPaulo();
  const enviado = typeof recemEnviado === "string" ? pedidos?.find((p) => String(p.numero) === recemEnviado) : undefined;

  return (
    <>
      <TituloDaPagina titulo={primeiroNome ? `Olá, ${primeiroNome}` : "Área do cliente"}>
        Veja em que pé está cada cotação, pague a sua proteção e fale com o seu consultor quando quiser.
      </TituloDaPagina>
      <section className="relative mx-auto -mt-12 max-w-3xl space-y-6 px-3 pb-16 md:-mt-16">
        {enviado && (
          <Aviso tom="sucesso" titulo={`Pedido nº ${enviado.numero} enviado`} className="shadow-lg shadow-noite/5">
            <p>Ele já aparece aqui embaixo, com o próximo passo. {enviado.vendedor} também fala com você pelo WhatsApp.</p>
          </Aviso>
        )}
        {pedidos === null ? (
          <Aviso tom="perigo" titulo="Os seus pedidos não carregaram agora." className="shadow-lg shadow-noite/5">
            <p>Atualize a página em alguns instantes. Nada do que você já fez se perdeu.</p>
          </Aviso>
        ) : pedidos.length === 0 ? (
          <div className="rounded-cartao bg-papel shadow-lg shadow-noite/5">
            <Vazio titulo="Nenhuma cotação nesta conta ainda">
              <p>Faça uma cotação pelo site: leva poucos minutos e a proposta chega pelo WhatsApp.</p>
              <BotaoLink estilo="destaque" icone="cotacoes" href={COTACAO_DO_SITE}>
                Fazer uma cotação
              </BotaoLink>
            </Vazio>
          </div>
        ) : (
          pedidos.map((p) => <CartaoDoPedido key={p.id} pedido={p} hoje={hoje} />)
        )}

        <div className="flex flex-col gap-4 px-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
          {pedidos !== null && pedidos.length > 0 ? (
            <BotaoLink estilo="secundario" icone="mais" href={COTACAO_DO_SITE}>
              Cotar outro veículo
            </BotaoLink>
          ) : (
            <span />
          )}
          <form action={sair} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-grafite">
            <span className="break-all">Entrou como {conta.email}</span>
            <Botao type="submit" estilo="discreto" icone="sair">
              Sair
            </Botao>
          </form>
        </div>
      </section>
      <Toasts />
    </>
  );
}
