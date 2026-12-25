"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { linkDaNovaSenha } from "@/infrastructure/site";
import { codigoDeNovaSenha, temPedidoDeOutroConsultor } from "@/infrastructure/supabase/conta";
import { ErroDoBanco, lerNegociacao, registrarLinkDeSenha } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";

export type LinkDeNovaSenha = { link: string } | { erro: string };

const SEM_AREA = "Este pedido não tem área do cliente.";

/**
 * RF47. O cliente esqueceu a senha da área do cliente: o consultor gera aqui um link de uso único e
 * manda pelo WhatsApp. O link abre a conta inteira, com todos os pedidos dela, então o consultor só
 * o gera quando todos são dele; com pedido de outro consultor, quem gera é o administrador. O banco
 * confere que a negociação é de quem pede e escreve no histórico antes de o link existir. Um link
 * novo invalida o anterior.
 */
export async function linkDeNovaSenha(negociacao: string): Promise<LinkDeNovaSenha> {
  const quem = await exigirSessao();
  if (!z.uuid().safeParse(negociacao).success) return { erro: "Negociação inválida." };
  let link: string;
  try {
    const conta = (await lerNegociacao(negociacao))?.conta_id;
    if (!conta) return { erro: SEM_AREA };
    if (quem.papel !== "admin" && (await temPedidoDeOutroConsultor(conta, quem.id))) {
      return { erro: "Peça este link ao administrador: a conta deste cliente também tem pedido com outro consultor." };
    }
    const codigo = await codigoDeNovaSenha(await registrarLinkDeSenha(negociacao));
    if (!codigo) return { erro: "A conta deste cliente não existe mais. Na próxima cotação pelo site, ele pode criar outra." };
    link = linkDaNovaSenha(codigo);
  } catch (e) {
    if (e instanceof ErroDoBanco && e.codigo === "P0002") return { erro: SEM_AREA };
    console.error("Link de nova senha:", e instanceof Error ? e.message : e);
    return { erro: "O link não saiu agora. Tente de novo." };
  }
  refresh();
  return { link };
}
