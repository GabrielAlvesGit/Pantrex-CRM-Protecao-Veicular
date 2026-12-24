"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { regraDoFormulario } from "@/application/pipelines";
import { etapasDeEntrada } from "@/domain/negociacao";
import { ErroDoBanco, lerPipelines, mudarFormularioAtivo, salvarFormulario } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { validar, type Retorno } from "@/lib/formulario";

const texto = (f: FormData, campo: string) => String(f.get(campo) ?? "");

/** RF34 */
export async function salvar(_: Retorno, f: FormData): Promise<Retorno> {
  await exigirSessao("admin");
  const { dados, erros } = validar(regraDoFormulario, {
    id: texto(f, "id"), nome: texto(f, "nome"), endereco: texto(f, "endereco"), titulo: texto(f, "titulo"), texto: texto(f, "texto"),
    etapa_id: texto(f, "etapa_id"), recebe: texto(f, "recebe"), base_id: texto(f, "base_id"), vendedor_id: texto(f, "vendedor_id"),
    pede_veiculo: f.get("pede_veiculo") === "sim", ativo: f.get("ativo") === "sim",
  });
  if (erros) return { erros };
  try {
    // O pedido cai numa etapa aberta de uma pipeline ativa: a pipeline vem da etapa
    const pipeline = etapasDeEntrada(await lerPipelines()).find((p) => p.etapas.some((e) => e.id === dados.etapa_id));
    if (!pipeline) return { erros: { etapa_id: "Escolha uma etapa aberta de uma pipeline ativa." } };
    await salvarFormulario({ ...dados, pipeline_id: pipeline.id });
  } catch (e) {
    if (e instanceof ErroDoBanco && e.codigo === "23505") return { erros: { endereco: "Esse endereço já é de outro formulário." } };
    console.error(e);
    return { erro: "Não deu para salvar agora. O que você preencheu continua aqui: tente de novo." };
  }
  redirect("/painel/config/formularios?salvo=sim");
}

export async function ligar(id: string, ativo: boolean): Promise<Retorno> {
  await exigirSessao("admin");
  if (!z.uuid().safeParse(id).success) return { erro: "Formulário inválido." };
  try {
    await mudarFormularioAtivo(id, ativo);
  } catch (e) {
    console.error(e);
    return { erro: "Não deu para mudar agora. Tente de novo." };
  }
  refresh();
  return {};
}
