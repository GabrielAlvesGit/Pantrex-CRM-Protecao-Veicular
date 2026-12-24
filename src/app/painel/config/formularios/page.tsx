import type { Metadata } from "next";
import { acharEtapa } from "@/domain/negociacao";
import { listarPerfis } from "@/infrastructure/supabase/cadastros";
import { contarPedidos, lerConfiguracao, lerPipelines, listarFormularios } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { Lista } from "../lista";
import { AcoesDoFormulario } from "./acoes-da-linha";

export const metadata: Metadata = { title: "Formulários" };

const pedidos = (n: number) => (n === 1 ? "1 pedido" : `${n} pedidos`);

/** RF34. Cada formulário tem um link público e manda o pedido para uma pipeline e uma etapa. */
export default async function Formularios({ searchParams }: PageProps<"/painel/config/formularios">) {
  await exigirSessao("admin");
  const [{ salvo }, formularios, pipelines, perfis, { bases }] = await Promise.all([
    searchParams, listarFormularios(), lerPipelines(), listarPerfis(), lerConfiguracao(),
  ]);
  const contagem = await contarPedidos(formularios.map((f) => f.id));

  return (
    <Lista
      titulo="Formulários"
      icone="formularios"
      descricao="O cliente preenche sem login, e o pedido cai direto no funil, com o vendedor certo."
      novo={{ rotulo: "Novo formulário", endereco: "novo" }}
      caminho="/painel/config/formularios"
      salvo={salvo}
      aviso="Já vale no próximo pedido."
      itens={formularios.map((f) => {
        const onde = acharEtapa(pipelines, f.etapa_id);
        const quem = f.vendedor_id
          ? (perfis.find((p) => p.id === f.vendedor_id)?.nome ?? "Vendedor")
          : f.base_id
            ? `Rodízio: ${bases.find((b) => b.id === f.base_id)?.nome ?? f.base_id}`
            : "Rodízio na equipe";
        return {
          id: f.id,
          nome: f.nome,
          detalhe: (
            <>
              /f/{f.endereco}
              {onde && <span className="block">Cai em {onde.pipeline.nome}, {onde.etapa.nome}</span>}
            </>
          ),
          lado: (
            <>
              <span className="block">{quem}</span>
              {pedidos(contagem[f.id] ?? 0)}
            </>
          ),
          alerta: !f.ativo
            ? "Desligado: o link mostra que não recebe pedidos"
            : onde?.pipeline.arquivada
              ? "A pipeline está arquivada: não recebe pedidos"
              : undefined,
          acoes: <AcoesDoFormulario id={f.id} nome={f.nome} endereco={f.endereco} ativo={f.ativo} />,
        };
      })}
    />
  );
}
