import type { Metadata } from "next";
import { TituloDaPagina } from "@/components/site/titulo-da-pagina";
import { BotaoLink } from "@/components/ui/botao";
import { Toasts } from "@/components/ui/toast";
import { exigirConta } from "@/infrastructure/supabase/conta";
import { EmailDeAcesso, NomeECelular, SenhaDaArea } from "./formularios";

export const metadata: Metadata = { title: "Meus dados", robots: { index: false } };

/**
 * RF58. O cliente muda os próprios dados: o nome e o celular, o e-mail de acesso e a senha. Vale na
 * hora no login e em todos os pedidos da conta, e cada pedido guarda no histórico o que mudou.
 */
export default async function MeusDados() {
  const conta = await exigirConta();
  return (
    <>
      <TituloDaPagina titulo="Meus dados">
        O que você muda aqui vale na hora em todos os seus pedidos, e o seu consultor vê no histórico de cada um.
      </TituloDaPagina>
      <section className="relative mx-auto -mt-12 max-w-2xl space-y-6 px-3 pb-16 md:-mt-16">
        <NomeECelular nome={conta.nome} celular={conta.celular} />
        <EmailDeAcesso email={conta.email} />
        <SenhaDaArea email={conta.email} />
        <div className="px-2">
          <BotaoLink estilo="discreto" icone="voltar" href="/conta">
            Voltar para os pedidos
          </BotaoLink>
        </div>
      </section>
      <Toasts />
    </>
  );
}
