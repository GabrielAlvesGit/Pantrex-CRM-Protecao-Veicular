import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Pagina } from "@/components/painel/pagina";
import { etapasDeEntrada } from "@/domain/negociacao";
import { listarPerfis } from "@/infrastructure/supabase/cadastros";
import { lerConfiguracao, lerPipelines, listarFormularios } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { EditorDoFormulario } from "../editor";

export const metadata: Metadata = { title: "Formulário" };

export default async function PaginaDoFormulario({ params }: PageProps<"/painel/config/formularios/[id]">) {
  await exigirSessao("admin");
  const [{ id }, formularios, pipelines, perfis, { bases }] = await Promise.all([
    params, listarFormularios(), lerPipelines(), listarPerfis(), lerConfiguracao(),
  ]);
  const formulario = formularios.find((f) => f.id === id);
  if (!formulario && id !== "novo") notFound();
  const entrada = etapasDeEntrada(pipelines)
    .filter((p) => p.etapas.length > 0)
    .map(({ id, nome, etapas }) => ({ id, nome, etapas: etapas.map(({ id, nome, tipo }) => ({ id, nome, tipo })) }));

  return (
    <Pagina
      icone="formularios"
      titulo={formulario?.nome ?? "Novo formulário"}
      descricao="O cliente vê o título e o texto. O resto decide para onde vai o pedido."
    >
      <EditorDoFormulario
        formulario={formulario}
        entrada={entrada}
        vendedores={perfis.filter((p) => p.ativo && p.papel === "vendedor").map(({ id, nome }) => ({ id, nome }))}
        bases={bases.map(({ id, nome }) => ({ id, nome }))}
      />
    </Pagina>
  );
}
