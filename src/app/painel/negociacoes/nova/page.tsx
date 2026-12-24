import type { Metadata } from "next";
import { Pagina } from "@/components/painel/pagina";
import { Vazio } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { etapasDeEntrada } from "@/domain/negociacao";
import { lerNomesDeMarcas, lerPipelines } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { FormularioDaNegociacao } from "../formulario";

export const metadata: Metadata = { title: "Nova negociação" };

/** RF33. Começa na pipeline de onde o vendedor veio (?pipeline=), na primeira etapa aberta. */
export default async function NovaNegociacao({ searchParams }: PageProps<"/painel/negociacoes/nova">) {
  const perfil = await exigirSessao();
  const [pipelines, marcas, { pipeline }] = await Promise.all([lerPipelines(), lerNomesDeMarcas(), searchParams]);
  const entrada = etapasDeEntrada(pipelines)
    .filter((p) => p.etapas.length > 0)
    .map(({ id, nome, etapas }) => ({ id, nome, etapas: etapas.map(({ id, nome, tipo }) => ({ id, nome, tipo })) }));

  return (
    <Pagina icone="mais" titulo="Nova negociação" descricao="Com o nome e o celular a negociação já fica salva. Com o veículo, já dá para cotar.">
      {entrada.length ? (
        <FormularioDaNegociacao marcas={marcas} entrada={entrada} pipelineInicial={typeof pipeline === "string" ? pipeline : undefined} />
      ) : (
        <Vazio titulo="Nenhuma pipeline recebe negociações agora">
          <p>Toda negociação começa numa etapa aberta de uma pipeline ativa. Peça ao administrador para criar ou reativar uma.</p>
          {perfil.papel === "admin" && <BotaoLink href="/painel/config/pipelines">Ver as pipelines</BotaoLink>}
        </Vazio>
      )}
    </Pagina>
  );
}
