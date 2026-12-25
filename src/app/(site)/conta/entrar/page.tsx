import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { COTACAO_DO_SITE } from "@/components/site/paginas";
import { TituloDaPagina } from "@/components/site/titulo-da-pagina";
import { Toasts } from "@/components/ui/toast";
import { obterConta } from "@/infrastructure/supabase/conta";
import { FormularioDaArea } from "./formulario";

export const metadata: Metadata = { title: "Área do cliente", robots: { index: false } };

const LINK = "font-semibold text-indigo-forte underline underline-offset-4";

/** RF47. A porta da área do cliente. Quem já entrou vai direto para os pedidos. */
export default async function EntrarNaArea() {
  if (await obterConta().catch(() => null)) redirect("/conta");

  return (
    <>
      <TituloDaPagina titulo="Área do cliente">
        Acompanhe as suas cotações, pague e fale com o seu consultor quando quiser.
      </TituloDaPagina>
      <section className="relative mx-auto -mt-12 max-w-md px-3 pb-16 md:-mt-16">
        <div className="rounded-cartao border border-linha bg-papel p-6 shadow-lg shadow-noite/5 md:p-8">
          <h2 className="text-2xl font-bold">Entrar</h2>
          <p className="mt-1 text-grafite">Use o e-mail e a senha que você criou na cotação.</p>
          <FormularioDaArea />
        </div>
        <div className="mt-6 space-y-3 px-3 text-grafite">
          <p>
            Ainda não tem conta? <Link href={COTACAO_DO_SITE} className={LINK}>Faça uma cotação</Link>: depois do e-mail, a conversa
            pede uma senha.
          </p>
          <p>Esqueceu a senha? Peça ao seu consultor pelo WhatsApp: ele manda um link para você criar outra.</p>
          <p>
            É da equipe da Pantrex? <Link href="/entrar" prefetch={false} className={LINK}>Entre no painel</Link>.
          </p>
        </div>
      </section>
      <Toasts />
    </>
  );
}
