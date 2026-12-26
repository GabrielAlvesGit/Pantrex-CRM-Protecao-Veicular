import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { COTACAO_DO_SITE } from "@/components/site/paginas";
import { TelaDeEntrada } from "@/components/site/tela-de-entrada";
import { obterConta } from "@/infrastructure/supabase/conta";
import { FormularioDaArea } from "./formulario";

export const metadata: Metadata = { title: "Área do cliente", robots: { index: false } };

const LINK = "font-semibold text-indigo-forte underline underline-offset-4";

/** RF47. A porta da área do cliente, na mesma tela do login da equipe. Quem já entrou vai direto para os pedidos. */
export default async function EntrarNaArea() {
  if (await obterConta().catch(() => null)) redirect("/conta");

  return (
    <TelaDeEntrada lado="cliente">
      <FormularioDaArea />
      <div className="mt-8 space-y-3 text-grafite">
        <p>
          Ainda não tem conta? <Link href={COTACAO_DO_SITE} className={LINK}>Faça uma cotação</Link>: depois do e-mail, a conversa pede
          uma senha.
        </p>
        <p>Esqueceu a senha? Peça ao seu consultor pelo WhatsApp: ele manda um link para você criar outra.</p>
      </div>
    </TelaDeEntrada>
  );
}
