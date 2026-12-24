import type { Metadata } from "next";
import { contarNasEtapas, lerPipelines } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { Lista } from "../lista";
import { Ordem } from "./ordem";

export const metadata: Metadata = { title: "Pipelines" };

const emAndamento = (n: number) => (n === 1 ? "1 em andamento" : `${n} em andamento`);

/** RF30. A ordem daqui é a do seletor do Funil. */
export default async function Pipelines({ searchParams }: PageProps<"/painel/config/pipelines">) {
  await exigirSessao("admin");
  const [{ salvo }, pipelines] = await Promise.all([searchParams, lerPipelines()]);
  const contagem = await contarNasEtapas(pipelines.flatMap((p) => p.etapas.filter((e) => e.tipo === "aberta").map((e) => e.id)));

  return (
    <Lista
      titulo="Pipelines"
      icone="pipelines"
      descricao="Cada pipeline é um funil com as suas etapas, como vendas, reuniões ou clientes que faltaram. A primeira abre no Funil."
      novo={{ rotulo: "Nova pipeline", endereco: "nova" }}
      caminho="/painel/config/pipelines"
      salvo={salvo}
      aviso="Já vale no Funil e nas negociações novas."
      itens={pipelines.map((p, i) => ({
        id: p.id,
        nome: p.nome,
        detalhe: p.etapas.map((e) => e.nome).join(" › "),
        lado: emAndamento(p.etapas.reduce((soma, e) => soma + (contagem[e.id] ?? 0), 0)),
        alerta: p.arquivada ? "Arquivada: não aparece no Funil" : undefined,
        acoes: <Ordem id={p.id} nome={p.nome} primeira={i === 0} ultima={i === pipelines.length - 1} />,
      }))}
    />
  );
}
