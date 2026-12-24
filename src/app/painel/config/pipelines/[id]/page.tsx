import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Pagina } from "@/components/painel/pagina";
import { contarNasEtapas, lerPipelines, listarFormularios } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { EditorDaPipeline, type EtapaNoEditor } from "../editor";

export const metadata: Metadata = { title: "Pipeline" };

/** Uma pipeline nova já vem com um caminho comum, para o administrador só renomear */
const modelo = (): EtapaNoEditor[] => [
  { id: randomUUID(), nome: "Novo contato", tipo: "aberta" },
  { id: randomUUID(), nome: "Em andamento", tipo: "aberta" },
  { id: randomUUID(), nome: "Concluída", tipo: "ganha" },
  { id: randomUUID(), nome: "Perdida", tipo: "perdida" },
];

export default async function PaginaDaPipeline({ params }: PageProps<"/painel/config/pipelines/[id]">) {
  await exigirSessao("admin");
  const [{ id }, pipelines, formularios] = await Promise.all([params, lerPipelines(), listarFormularios()]);
  const pipeline = pipelines.find((p) => p.id === id);
  if (!pipeline && id !== "nova") notFound();
  const contagem = pipeline ? await contarNasEtapas(pipeline.etapas.map((e) => e.id)) : {};

  return (
    <Pagina
      icone="pipelines"
      titulo={pipeline?.nome ?? "Nova pipeline"}
      descricao={pipeline ? "As negociações seguem onde estão. Ao apagar uma etapa com negociações, você escolhe para onde elas vão." : undefined}
    >
      <EditorDaPipeline
        pipeline={pipeline}
        modelo={pipeline ? [] : modelo()}
        contagem={contagem}
        formularios={formularios.filter((f) => f.pipeline_id === id && f.ativo).map((f) => f.nome)}
      />
    </Pagina>
  );
}
