import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { COTACAO_DO_SITE } from "@/components/site/paginas";
import { TelaDeEntrada } from "@/components/site/tela-de-entrada";
import { destinoDaArea } from "@/domain/conta";
import { obterConta } from "@/infrastructure/supabase/conta";
import { FormularioDaArea } from "./formulario";

export const metadata: Metadata = { title: "Área do cliente", robots: { index: false } };

const LINK = "font-semibold text-indigo-forte underline underline-offset-4";

/**
 * RF47. A porta da área do cliente, na mesma tela do login da equipe. Quem já entrou vai direto para os
 * pedidos, ou para a conversa que o link da proposta pediu (RF51).
 */
export default async function EntrarNaArea({ searchParams }: PageProps<"/conta/entrar">) {
  const destino = destinoDaArea((await searchParams).para);
  if (await obterConta().catch(() => null)) redirect(destino ?? "/conta");

  return (
    <TelaDeEntrada lado="cliente">
      <FormularioDaArea para={destino} />
      <div className="mt-8 space-y-3 text-grafite">
        <p>
          Ainda não tem conta? Ela nasce na cotação: <Link href={COTACAO_DO_SITE} className={LINK}>na conversa do site</Link>, depois do
          e-mail, ou na proposta do seu consultor, ao tocar em Quero este plano.
        </p>
        <p>Esqueceu a senha? Peça ao seu consultor pelo WhatsApp: ele manda um link para você criar outra.</p>
      </div>
    </TelaDeEntrada>
  );
}
