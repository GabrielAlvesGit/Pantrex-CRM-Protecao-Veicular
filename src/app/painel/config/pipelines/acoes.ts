"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { regraDaPipeline } from "@/application/pipelines";
import { ErroDoBanco, moverPipeline, salvarPipeline } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { validar, type Retorno } from "@/lib/formulario";

/** RF30 e RF32. A tela manda a pipeline inteira; o banco confere de novo e move as negociações das etapas apagadas. */
export async function salvar(_: Retorno, f: FormData): Promise<Retorno> {
  await exigirSessao("admin");
  let enviado: unknown;
  try {
    enviado = { ...JSON.parse(String(f.get("json") ?? "")), nome: String(f.get("nome") ?? "") };
  } catch {
    return { erro: "Não deu para ler o que foi preenchido. Atualize a página e tente de novo." };
  }
  const { dados, erros } = validar(regraDaPipeline, enviado);
  if (erros) return { erros };
  try {
    await salvarPipeline(dados);
  } catch (e) {
    if (e instanceof ErroDoBanco && e.explicacao) return { erro: e.explicacao };
    console.error(e);
    return { erro: "Não deu para salvar agora. O que você preencheu continua aqui: tente de novo." };
  }
  redirect("/painel/config/pipelines?salvo=sim");
}

/** A ordem é a do seletor do Funil: a primeira abre sozinha */
export async function mover(pipeline: string, paraCima: boolean): Promise<Retorno> {
  await exigirSessao("admin");
  if (!z.uuid().safeParse(pipeline).success) return { erro: "Pipeline inválida." };
  try {
    await moverPipeline(pipeline, paraCima);
  } catch (e) {
    if (e instanceof ErroDoBanco && e.explicacao) return { erro: e.explicacao };
    console.error(e);
    return { erro: "Não deu para mudar a ordem. Tente de novo." };
  }
  refresh();
  return {};
}
