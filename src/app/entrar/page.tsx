import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TelaDeEntrada } from "@/components/site/tela-de-entrada";
import { Aviso } from "@/components/ui/aviso";
import { obterSessao } from "@/infrastructure/supabase/sessao";
import { FormularioDeEntrada } from "./formulario";

export const metadata: Metadata = { title: "Entrar", robots: { index: false } };

export default async function Entrar({ searchParams }: PageProps<"/entrar">) {
  if (await obterSessao()) redirect("/painel");
  const { volta, motivo } = await searchParams;

  return (
    <TelaDeEntrada lado="equipe">
      {motivo === "sessao" && (
        <Aviso tom="atencao" titulo="Entre de novo" className="mt-6">
          Sua conta entrou em outro lugar, ou já passaram 3 dias do último login.
        </Aviso>
      )}
      <FormularioDeEntrada volta={typeof volta === "string" ? volta : ""} />
    </TelaDeEntrada>
  );
}
