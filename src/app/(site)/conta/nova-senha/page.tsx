import type { Metadata } from "next";
import { TituloDaPagina } from "@/components/site/titulo-da-pagina";
import { Toasts } from "@/components/ui/toast";
import { FormularioDaNovaSenha } from "./formulario";

export const metadata: Metadata = { title: "Nova senha", robots: { index: false } };

/**
 * RF47. Quem esqueceu a senha abre aqui o link que o consultor mandou. Abrir a página não gasta o
 * link: só o envio do formulário usa o código, e a prévia do link no WhatsApp não chega a vê-lo.
 */
export default function NovaSenha() {
  return (
    <>
      <TituloDaPagina titulo="Nova senha">Crie a senha nova da sua área do cliente. Depois, é com ela que você entra.</TituloDaPagina>
      <section className="relative mx-auto -mt-12 max-w-md px-3 pb-16 md:-mt-16">
        <div className="rounded-cartao border border-linha bg-papel p-6 shadow-lg shadow-noite/5 md:p-8">
          <h2 className="text-2xl font-bold">Criar a senha nova</h2>
          <p className="mt-1 text-grafite">O link serve uma vez só. Se ele vencer, peça outro ao seu consultor.</p>
          <FormularioDaNovaSenha />
        </div>
      </section>
      <Toasts />
    </>
  );
}
