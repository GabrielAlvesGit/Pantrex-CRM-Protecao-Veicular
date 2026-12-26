"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { entrarNaArea, regraDaNovaSenha, regraDeEntrar, type Entrada } from "@/application/conta";
import { cancelarProtecao, trocarPlano, type SemTroca } from "@/application/protecao";
import { DETALHE_DO_CANCELAMENTO, motivosDoCancelamento, type MotivoDoCancelamento } from "@/domain/cobranca";
import { asaas } from "@/infrastructure/asaas";
import { contarAcesso, ipDe } from "@/infrastructure/supabase/bloqueio";
import { bancoDaProtecao } from "@/infrastructure/supabase/cobrancas";
import { contas, exigirConta, pedidoDaConta, sairDaConta, trocarSenhaPeloLink, type TrocaDeSenha } from "@/infrastructure/supabase/conta";
import { dataBr, hojeEmSaoPaulo, reais } from "@/lib/formato";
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

// ------------------------------------------------------------------ a proteção (RF49 e RF50)
const SEM_PEDIDO = "Não achamos este pedido na sua conta. Atualize a página.";
const FALE_COM_O_VENDEDOR = "Tente de novo em alguns minutos ou fale com o seu vendedor pelo WhatsApp.";
const MOTIVOS_DO_CLIENTE = motivosDoCancelamento("cliente") as [MotivoDoCancelamento, ...MotivoDoCancelamento[]];

const regraDoCancelamento = z.object({
  numero: z.number().int().positive(),
  motivo: z.enum(MOTIVOS_DO_CLIENTE, "Escolha o motivo do cancelamento."),
  detalhe: z.string().max(DETALHE_DO_CANCELAMENTO, `Escreva até ${DETALHE_DO_CANCELAMENTO} caracteres.`),
});

/**
 * RF49. O cliente cancela a proteção na área dele, sem precisar chamar ninguém. O pedido é lido
 * pela conta logada: o número de um pedido de outra pessoa não acha nada.
 */
export async function cancelarMinhaProtecao(numero: number, motivo: string, detalhe: string): Promise<Retorno> {
  const conta = await exigirConta();
  const r = regraDoCancelamento.safeParse({ numero, motivo, detalhe });
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "Escolha o motivo do cancelamento." };
  try {
    const pedido = await pedidoDaConta(conta.id, r.data.numero);
    if (!pedido) return { erro: SEM_PEDIDO };
    const c = await cancelarProtecao(
      { asaas, banco: bancoDaProtecao },
      { negociacao: pedido.id, quem: "cliente", autor: null, motivo: r.data.motivo, detalhe: r.data.detalhe },
    );
    if (c.situacao === "erro") {
      if (c.motivo === "ja_cancelada") return { erro: "Esta proteção já estava cancelada. Atualize a página." };
      if (c.motivo === "sem_assinatura") return { erro: "A mensalidade deste pedido ainda não começou. Para cancelar, fale com o seu vendedor." };
      return { erro: "Escolha o motivo do cancelamento." };
    }
    refresh();
    return { ok: `Proteção cancelada. Ela vale até ${dataBr(c.vale_ate)}, e nada mais será cobrado.` };
  } catch (e) {
    console.error("Cancelamento pela área do cliente:", e instanceof Error ? e.message : e);
    return { erro: `O cancelamento não foi feito agora. ${FALE_COM_O_VENDEDOR}` };
  }
}

const SEM_TROCA: Record<SemTroca, string> = {
  sem_assinatura: "A mensalidade deste pedido ainda não começou. Para trocar de plano, fale com o seu vendedor.",
  cancelada: "Esta proteção foi cancelada. Para voltar, peça uma proposta nova ao seu vendedor.",
  sem_plano: "Este plano não está na proposta mais recente. Atualize a página e escolha de novo.",
  antiga: "Chegou uma proposta mais nova. Atualize a página e escolha de novo.",
  vencida: "A proposta mais recente venceu. Peça uma nova ao seu vendedor para trocar de plano.",
};

/**
 * RF50. O cliente troca de plano entre os da proposta mais recente do pedido, ainda válida. Daqui
 * sai só o nome do plano: o valor vem do retrato da cotação, lido aqui no servidor.
 */
export async function trocarMeuPlano(numero: number, plano: string): Promise<Retorno> {
  const conta = await exigirConta();
  if (!Number.isSafeInteger(numero) || typeof plano !== "string" || !plano || plano.length > 80) return { erro: "Escolha o plano novo." };
  try {
    const pedido = await pedidoDaConta(conta.id, numero);
    if (!pedido) return { erro: SEM_PEDIDO };
    if (!pedido.cotacao) return { erro: SEM_TROCA.vencida };
    const r = await trocarPlano(
      { asaas, banco: bancoDaProtecao },
      // A cotação lida é a mais recente; o banco confere de novo na hora de gravar
      { negociacao: pedido, cotacao: pedido.cotacao, ultima: true, plano, hoje: hojeEmSaoPaulo(), quem: "cliente", autor: null },
    );
    if (r.situacao === "erro") return { erro: SEM_TROCA[r.motivo] };
    if (r.situacao === "igual") return { erro: "Esse já é o seu plano, com o mesmo valor." };
    refresh();
    return { ok: `Plano trocado para o ${r.plano_nome}. A mensalidade de ${reais(r.valor_centavos)} vale a partir da próxima cobrança.` };
  } catch (e) {
    console.error("Troca de plano pela área do cliente:", e instanceof Error ? e.message : e);
    return { erro: `O plano não foi trocado agora. ${FALE_COM_O_VENDEDOR}` };
  }
}
