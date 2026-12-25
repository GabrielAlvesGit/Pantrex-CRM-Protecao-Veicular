"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { linkDaNovaSenha } from "@/infrastructure/site";
import { codigoDeNovaSenha } from "@/infrastructure/supabase/conta";
import { ErroDoBanco, registrarLinkDeSenha } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";

export type LinkDeNovaSenha = { link: string } | { erro: string };

/**
 * RF47. O cliente esqueceu a senha da área do cliente: o consultor gera aqui um link de uso único e
 * manda pelo WhatsApp. O banco confere que a negociação é de quem pede e escreve no histórico antes
 * de o link existir. Um link novo invalida o anterior.
 */
export async function linkDeNovaSenha(negociacao: string): Promise<LinkDeNovaSenha> {
  await exigirSessao();
  if (!z.uuid().safeParse(negociacao).success) return { erro: "Negociação inválida." };
  let link: string;
  try {
    const codigo = await codigoDeNovaSenha(await registrarLinkDeSenha(negociacao));
    if (!codigo) return { erro: "A conta deste cliente não existe mais. Na próxima cotação pelo site, ele pode criar outra." };
    link = linkDaNovaSenha(codigo);
  } catch (e) {
    if (e instanceof ErroDoBanco && e.codigo === "P0002") return { erro: "Este pedido não tem área do cliente." };
    console.error("Link de nova senha:", e instanceof Error ? e.message : e);
    return { erro: "O link não saiu agora. Tente de novo." };
  }
  refresh();
  return { link };
}
