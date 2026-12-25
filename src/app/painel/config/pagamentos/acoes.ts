"use server";

import { refresh } from "next/cache";
import { criarChavePix, ErroDoAsaas, ligarAviso, listarAvisos } from "@/infrastructure/asaas";
import { enderecoDoAviso } from "@/infrastructure/site";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import type { Retorno } from "@/lib/formulario";

const falha = (e: unknown, padrao: string): Retorno => {
  console.error(padrao, e instanceof Error ? e.message : e);
  return { erro: e instanceof ErroDoAsaas && e.status !== 0 ? `O Asaas recusou: ${e.descricao}` : e instanceof ErroDoAsaas ? e.descricao : padrao };
};

/** Sem chave Pix na conta, o Asaas não gera o QR Code. A aleatória não expõe dado de ninguém. */
export async function criarChave(): Promise<Retorno> {
  await exigirSessao("admin");
  try {
    await criarChavePix();
  } catch (e) {
    return falha(e, "Não deu para criar a chave Pix agora. Tente de novo em um minuto.");
  }
  refresh();
  return { ok: "Chave Pix criada. O Asaas leva até um minuto para ativar." };
}

/** Liga o aviso de pagamento, ou atualiza o que já existe: o token sai da chave atual */
export async function ligar(): Promise<Retorno> {
  const perfil = await exigirSessao("admin");
  const url = enderecoDoAviso();
  if (!url) return { erro: "O aviso precisa do endereço publicado, com https. Ligue pela versão publicada do sistema." };
  try {
    const existente = (await listarAvisos()).find((a) => a.url === url);
    await ligarAviso(url, perfil.email, existente?.id);
  } catch (e) {
    return falha(e, "Não deu para ligar o aviso agora. Tente de novo.");
  }
  refresh();
  return { ok: "Aviso ligado. Cada pagamento chega aqui em segundos." };
}
