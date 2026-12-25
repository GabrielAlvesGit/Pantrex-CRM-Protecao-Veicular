"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { entrarNaArea, regraDaNovaSenha, regraDeEntrar, type Entrada } from "@/application/conta";
import { contarAcesso, ipDe } from "@/infrastructure/supabase/bloqueio";
import { contas, sairDaConta, trocarSenhaPeloLink, type TrocaDeSenha } from "@/infrastructure/supabase/conta";
import { validar, type Retorno } from "@/lib/formulario";

/**
 * RF47. Entrar na área do cliente. O limite de senhas erradas é o mesmo do login da equipe, por IP,
 * e a tentativa certa é devolvida. Conta da equipe recebe a resposta de senha errada.
 */
export async function entrar(_: Retorno, formulario: FormData): Promise<Retorno> {
  const { dados, erros } = validar(regraDeEntrar, Object.fromEntries(formulario));
  if (erros) return { erros };

  const ip = ipDe(await headers());
  const espera = await contarAcesso("senhas", ip);
  if (espera) return { erro: `Muitas senhas erradas seguidas. Espere ${Math.ceil(espera / 60)} min e tente de novo.` };

  let entrada: Entrada;
  try {
    entrada = await entrarNaArea(contas, dados);
  } catch (e) {
    console.error("Login da área do cliente:", e instanceof Error ? e.message : e);
    return { erro: "Não deu para entrar agora. Confira a internet e tente de novo." };
  }
  if (entrada === "senha_errada") return { erro: "E-mail ou senha não conferem. Confira e tente de novo." };
  if (entrada === "muitas_tentativas") return { erro: "Muitas tentativas seguidas. Espere um minuto e tente de novo." };
  await contarAcesso("senhas", ip, -1);
  redirect("/conta");
}

const PECA_OUTRO = "Peça um link novo ao seu consultor pelo WhatsApp.";

/**
 * RF47. A senha nova pelo link do consultor. O código só vale uma vez: a regra da senha é conferida
 * antes, para um erro de digitação não gastar o link. Cada tentativa conta no limite de senhas do IP.
 */
export async function criarNovaSenha(_: Retorno, formulario: FormData): Promise<Retorno> {
  const { dados, erros } = validar(regraDaNovaSenha, Object.fromEntries(formulario));
  if (erros) return erros.codigo ? { erro: erros.codigo } : { erros };

  const ip = ipDe(await headers());
  const espera = await contarAcesso("senhas", ip);
  if (espera) return { erro: `Muitas tentativas seguidas. Espere ${Math.ceil(espera / 60)} min e tente de novo.` };

  let troca: TrocaDeSenha;
  try {
    troca = await trocarSenhaPeloLink(dados.codigo, dados.senha);
  } catch (e) {
    console.error("Nova senha da área do cliente:", e instanceof Error ? e.message : e);
    return { erro: "A senha não foi trocada agora. Confira a internet e tente de novo." };
  }
  if (troca === "vencido") return { erro: `Este link venceu ou já foi usado. ${PECA_OUTRO}` };
  if (troca === "muitas_tentativas") return { erro: "Muitas tentativas seguidas. Espere um minuto e tente de novo." };
  if (troca === "recusada") return { erro: `Essa senha não foi aceita, e o link já foi usado. ${PECA_OUTRO} Na hora, misture letras e números.` };
  await contarAcesso("senhas", ip, -1);
  redirect("/conta");
}

export async function sair() {
  await sairDaConta();
  redirect("/conta/entrar");
}
