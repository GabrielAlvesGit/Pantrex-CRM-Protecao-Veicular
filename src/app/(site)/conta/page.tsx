import type { Metadata } from "next";
import Link from "next/link";
import { COTACAO_DO_SITE } from "@/components/site/paginas";
import { TituloDaPagina } from "@/components/site/titulo-da-pagina";
import { Aviso, Vazio } from "@/components/ui/aviso";
import { Botao, BotaoLink } from "@/components/ui/botao";
import { Toasts } from "@/components/ui/toast";
import { novidadesDoPedido, temNovidadeParaOCliente, type Atendimento } from "@/domain/atendimento";
import type { PedidoDoCliente } from "@/domain/conta";
import { atendimentosDoCliente } from "@/infrastructure/supabase/atendimentos";
import { exigirConta, lerMinhaConta } from "@/infrastructure/supabase/conta";
import { hojeEmSaoPaulo } from "@/lib/formato";
import { sair } from "./acoes";
import { CartaoDoPedido } from "./pedido";

export const metadata: Metadata = { title: "Área do cliente", robots: { index: false } };

/**
 * RF47. A área do cliente: cada pedido com a situação e o próximo passo, sem precisar chamar ninguém.
 * `?pedido=N` chega do fim da conversa e confirma o pedido que acabou de entrar, se ele for desta conta.
 * `?pago=N` chega da proposta ou do pagamento quando o pagamento cai com a página aberta (RF57).
 * RF46: as respostas novas do consultor aparecem em cima, e o cartão de cada pedido conta as dele.
 */
export default async function AreaDoCliente({ searchParams }: PageProps<"/conta">) {
  const conta = await exigirConta();
  const { pedido: recemEnviado, pago: recemPago } = await searchParams;
  const [lidos, conversas] = await Promise.allSettled([lerMinhaConta(), atendimentosDoCliente(conta.id)]);
  const pedidos: PedidoDoCliente[] | null = lidos.status === "fulfilled" ? lidos.value : null;
  if (lidos.status === "rejected") console.error("Área do cliente:", lidos.reason instanceof Error ? lidos.reason.message : lidos.reason);
  // Sem os atendimentos, a área abre do mesmo jeito: só faltam os avisos de resposta nova
  const atendimentos: Atendimento[] = conversas.status === "fulfilled" ? conversas.value : [];
  if (conversas.status === "rejected") console.error("Atendimentos na área:", conversas.reason instanceof Error ? conversas.reason.message : conversas.reason);
  const primeiroNome = conta.nome.trim().split(/\s+/)[0];
  const hoje = hojeEmSaoPaulo();
  const enviado = typeof recemEnviado === "string" ? pedidos?.find((p) => String(p.numero) === recemEnviado) : undefined;
  const pago =
    typeof recemPago === "string"
      ? pedidos?.find((p) => String(p.numero) === recemPago && p.cobrancas.some((c) => c.status === "paga"))
      : undefined;
  const novas = atendimentos.filter(temNovidadeParaOCliente);
  const vendedorDo = (pedido: number) => pedidos?.find((p) => p.numero === pedido)?.vendedor ?? "O seu consultor";

  return (
    <>
      <TituloDaPagina titulo={primeiroNome ? `Olá, ${primeiroNome}` : "Área do cliente"}>
        Veja em que pé está cada cotação, pague a sua proteção e fale com o seu consultor quando quiser.
      </TituloDaPagina>
      <section className="relative mx-auto -mt-12 max-w-3xl space-y-6 px-3 pb-16 md:-mt-16">
        {enviado && (
          <Aviso tom="sucesso" titulo={`Pedido nº ${enviado.numero} enviado`} className="shadow-lg shadow-noite/5">
            <p>Ele já aparece aqui embaixo, com o próximo passo. Se precisar de algo, fale com {enviado.vendedor} pelo botão do pedido.</p>
          </Aviso>
        )}
        {pago && (
          <Aviso tom="sucesso" titulo={`Pagamento do pedido nº ${pago.numero} confirmado`} className="shadow-lg shadow-noite/5">
            <p>Não precisa mandar comprovante: ele fica nos pagamentos do pedido, aqui embaixo.</p>
          </Aviso>
        )}
        {novas.length > 0 && (
          <Aviso tom="atencao" titulo={novas.length === 1 ? "Você tem uma resposta nova" : `Você tem ${novas.length} respostas novas`} className="shadow-lg shadow-noite/5">
            <ul className="space-y-1">
              {novas.slice(0, 5).map((a) => (
                <li key={a.numero}>
                  <Link href={`/conta/atendimentos/${a.numero}`} className="font-semibold text-indigo-forte underline underline-offset-4 wrap-anywhere">
                    {vendedorDo(a.pedido)}: {a.titulo}
                  </Link>{" "}
                  <span className="text-grafite">(pedido nº {a.pedido})</span>
                </li>
              ))}
            </ul>
          </Aviso>
        )}
        {pedidos === null ? (
          <Aviso tom="perigo" titulo="Os seus pedidos não carregaram agora." className="shadow-lg shadow-noite/5">
            <p>Atualize a página em alguns instantes. Nada do que você já fez se perdeu.</p>
          </Aviso>
        ) : pedidos.length === 0 ? (
          <div className="rounded-cartao bg-papel shadow-lg shadow-noite/5">
            <Vazio titulo="Nenhuma cotação nesta conta ainda">
              <p>Faça uma cotação pelo site: leva poucos minutos e a proposta aparece aqui, na sua área.</p>
              <BotaoLink estilo="destaque" icone="cotacoes" href={COTACAO_DO_SITE}>
                Fazer uma cotação
              </BotaoLink>
            </Vazio>
          </div>
        ) : (
          pedidos.map((p) => <CartaoDoPedido key={p.id} pedido={p} hoje={hoje} novidades={novidadesDoPedido(atendimentos, p.numero)} />)
        )}

        <div className="flex flex-col gap-4 px-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
          {pedidos !== null && pedidos.length > 0 ? (
            <BotaoLink estilo="secundario" icone="mais" href={COTACAO_DO_SITE}>
              Cotar outro veículo
            </BotaoLink>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-grafite">
            <span className="wrap-anywhere">Entrou como {conta.email}</span>
            {/* RF58: o nome, o celular, o e-mail e a senha */}
            <BotaoLink estilo="discreto" icone="editar" href="/conta/dados">
              Meus dados
            </BotaoLink>
            <form action={sair}>
              <Botao type="submit" estilo="discreto" icone="sair">
                Sair
              </Botao>
            </form>
          </div>
        </div>
      </section>
      <Toasts />
    </>
  );
}
