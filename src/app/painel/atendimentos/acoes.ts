"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { regraDaMensagem, regraDaMudanca, regraDeAbrir } from "@/application/atendimento";
import type { AcaoDaEquipe } from "@/domain/atendimento";
import { abrirAtendimentoDaEquipe, atendimentosEsperando, mudarAtendimento, responderAtendimentoDaEquipe } from "@/infrastructure/supabase/atendimentos";
import { ErroDoBanco } from "@/infrastructure/supabase/repositorios";
import { exigirSessao, obterSessao } from "@/infrastructure/supabase/sessao";
import { validar, type Retorno } from "@/lib/formulario";

const NAO_SAIU = "A mensagem não saiu agora. Confira a internet e tente de novo.";
const SEM_ATENDIMENTO = "Não achamos este atendimento entre os seus. Atualize a página.";
const codigo = (e: unknown) => (e instanceof ErroDoBanco ? e.codigo : "");
const numeroValido = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;

/**
 * RF46. O consultor chama o cliente pela negociação: abre um atendimento, ou escreve no que já está
 * aberto com o mesmo motivo. O banco confere que a negociação é de quem pede (ou que é o
 * administrador) e que o cliente tem área, que é por onde ele lê.
 */
export async function abrirComoEquipe(negociacao: string, _: Retorno, formulario: FormData): Promise<Retorno> {
  await exigirSessao();
  if (!z.uuid().safeParse(negociacao).success) return { erro: "Negociação inválida." };
  const { dados, erros } = validar(regraDeAbrir, Object.fromEntries(formulario));
  if (erros) return { erros };

  try {
    const { numero } = await abrirAtendimentoDaEquipe({ negociacao, ...dados });
    // Voltar no navegador leva à negociação, já com este atendimento nela
    return { seguir: { para: `/painel/atendimentos/${numero}`, voltar: `/painel/negociacoes/${negociacao}` } };
  } catch (e) {
    if (codigo(e) === "AT002") return { erro: "Este cliente ainda não tem área do cliente. Quando ele criar o acesso, vocês conversam por aqui." };
    if (codigo(e) === "P0002") return { erro: "Não achamos esta negociação entre as suas. Atualize a página." };
    console.error("Atendimento aberto pela equipe:", e instanceof Error ? e.message : e);
    return { erro: NAO_SAIU };
  }
}

/** RF46. A resposta da equipe: o cliente vê o aviso de resposta nova na área dele */
export async function responderComoEquipe(numero: number, texto: unknown): Promise<Retorno> {
  await exigirSessao();
  if (!numeroValido(numero)) return { erro: SEM_ATENDIMENTO };
  const r = regraDaMensagem.safeParse(texto);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "Escreva a mensagem." };

  try {
    await responderAtendimentoDaEquipe(numero, r.data);
  } catch (e) {
    if (codigo(e) === "P0002") return { erro: SEM_ATENDIMENTO };
    if (codigo(e) === "AT001") {
      refresh();
      return { erro: "Este atendimento foi concluído. Para outro assunto, abra um novo pela negociação." };
    }
    console.error("Resposta da equipe no atendimento:", e instanceof Error ? e.message : e);
    return { erro: NAO_SAIU };
  }
  refresh();
  return { ok: "Mensagem enviada." };
}

const FEITO: Record<AcaoDaEquipe, string> = {
  resolver: "Atendimento marcado como resolvido. Se o cliente responder, ele volta para análise.",
  reabrir: "Atendimento de volta para análise.",
  concluir: "Atendimento concluído, com o resumo no histórico da negociação.",
};

/**
 * RF46. Resolver, reabrir ou concluir, com o resumo. `ultima` é o id da última mensagem que a tela
 * mostrava: se o cliente escreveu depois, o banco recusa, para ninguém concluir sem ler.
 */
export async function mudarComoEquipe(numero: number, ultima: number | null, mudanca: unknown): Promise<Retorno> {
  await exigirSessao();
  if (!numeroValido(numero) || (ultima !== null && !numeroValido(ultima))) return { erro: SEM_ATENDIMENTO };
  const r = regraDaMudanca.safeParse(mudanca);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "Escolha o que fazer com o atendimento." };

  try {
    await mudarAtendimento({ numero, ...r.data, ultima });
  } catch (e) {
    if (codigo(e) === "P0002") return { erro: SEM_ATENDIMENTO };
    if (codigo(e) === "AT003") {
      refresh();
      return { erro: "A situação deste atendimento mudou agora há pouco. A página foi atualizada: confira antes de mexer de novo." };
    }
    if (codigo(e) === "AT004") {
      refresh();
      return { erro: "O cliente acabou de escrever. Leia a mensagem nova antes de mudar a situação." };
    }
    if (codigo(e) === "22023") return { erro: "Escreva em uma frase o que foi feito, de 10 a 500 caracteres." };
    console.error("Situação do atendimento:", e instanceof Error ? e.message : e);
    return { erro: "A situação não mudou agora. Confira a internet e tente de novo." };
  }
  refresh();
  return { ok: FEITO[r.data.acao] };
}

/** O número no menu: quantos atendimentos esperam resposta de quem está logado. Sem sessão, zero. */
export async function contarEsperando(): Promise<number> {
  if (!(await obterSessao())) return 0;
  return atendimentosEsperando().catch(() => 0);
}
