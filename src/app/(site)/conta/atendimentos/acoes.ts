"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { regraDaMensagem, regraDeAbrir } from "@/application/atendimento";
import { abrirAtendimentoDoCliente, responderAtendimentoDoCliente } from "@/infrastructure/supabase/atendimentos";
import { contarAcesso, ipDe } from "@/infrastructure/supabase/bloqueio";
import { exigirConta } from "@/infrastructure/supabase/conta";
import { ErroDoBanco } from "@/infrastructure/supabase/repositorios";
import { validar, type Retorno } from "@/lib/formulario";

const NAO_SAIU = "A mensagem não saiu agora. Confira a internet e tente de novo.";
const SEM_PEDIDO = "Não achamos este pedido na sua conta. Atualize a página.";
const SEM_ATENDIMENTO = "Não achamos este atendimento na sua conta. Atualize a página.";
const espere = (segundos: number) => `Muitas mensagens seguidas da sua rede. Espere ${Math.ceil(segundos / 60)} min e tente de novo.`;
const codigo = (e: unknown) => (e instanceof ErroDoBanco ? e.codigo : "");

const numeroValido = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;

/**
 * RF46. O cliente abre um atendimento no pedido dele, ou escreve no que já está aberto com o mesmo
 * motivo. O pedido é lido pela conta logada: o número de um pedido de outra pessoa não acha nada.
 */
export async function abrirAtendimento(pedido: number, _: Retorno, formulario: FormData): Promise<Retorno> {
  const conta = await exigirConta();
  if (!numeroValido(pedido)) return { erro: SEM_PEDIDO };
  const { dados, erros } = validar(regraDeAbrir, Object.fromEntries(formulario));
  if (erros) return { erros };

  const espera = await contarAcesso("mensagens", ipDe(await headers()));
  if (espera) return { erro: espere(espera) };

  try {
    const { numero } = await abrirAtendimentoDoCliente(conta.id, { pedido, ...dados });
    // Voltar no navegador leva à lista do pedido, já com este atendimento nela
    return { seguir: { para: `/conta/atendimentos/${numero}`, voltar: `/conta/pedidos/${pedido}/atendimentos` } };
  } catch (e) {
    if (codigo(e) === "P0002") return { erro: SEM_PEDIDO };
    console.error("Atendimento aberto pela área do cliente:", e instanceof Error ? e.message : e);
    return { erro: NAO_SAIU };
  }
}

/** RF46. A resposta do cliente. No resolvido, ela devolve o atendimento para a análise do consultor. */
export async function responderAtendimento(numero: number, texto: unknown): Promise<Retorno> {
  const conta = await exigirConta();
  if (!numeroValido(numero)) return { erro: SEM_ATENDIMENTO };
  const r = regraDaMensagem.safeParse(texto);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "Escreva a mensagem." };

  const espera = await contarAcesso("mensagens", ipDe(await headers()));
  if (espera) return { erro: espere(espera) };

  try {
    await responderAtendimentoDoCliente(conta.id, numero, r.data);
  } catch (e) {
    if (codigo(e) === "P0002") return { erro: SEM_ATENDIMENTO };
    if (codigo(e) === "AT001") {
      refresh();
      return { erro: "Este atendimento foi concluído. Para outro assunto, abra um novo pelo pedido." };
    }
    console.error("Resposta do cliente no atendimento:", e instanceof Error ? e.message : e);
    return { erro: NAO_SAIU };
  }
  refresh();
  return { ok: "Mensagem enviada." };
}
