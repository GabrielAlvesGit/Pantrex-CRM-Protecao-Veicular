"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { cancelarPixDeOutraCotacao } from "@/application/cobranca";
import { ajustesDoCliente, calcularCotacao, gerarCotacao, montarEntrada, resumoDosPrecos } from "@/application/cotacao";
import { regraDaEscolha } from "@/application/negociacao";
import type { ResultadoDaCotacao } from "@/domain/tipos";
import { asaas } from "@/infrastructure/asaas";
import { contarAcesso } from "@/infrastructure/supabase/bloqueio";
import { bancoDeCobrancas } from "@/infrastructure/supabase/cobrancas";
import { exigirConta } from "@/infrastructure/supabase/conta";
import { fontesDoServidor, gravadorDeCotacao } from "@/infrastructure/supabase/repositorios";
import { erroParaOCliente, lerMontagem, semMontagem } from "./montagem";

type Calculado = { resultado: ResultadoDaCotacao; resumo: string };
export type CalculoDoCliente = Calculado | { falha: string };
export type GeracaoDoCliente = { erro: string; novo?: Calculado };

const ESCOLHA_INVALIDA = "A sua escolha não chegou inteira. Marque o plano de novo.";
const esperar = (segundos: number) => `Muitas mudanças seguidas. Espere ${Math.ceil(segundos / 60)} min e tente de novo.`;

/**
 * RF56. Os preços da montagem do plano pela área do cliente, a cada plano ou adicional marcado. Da
 * tela vêm só o número do pedido e a escolha; o veículo e as condições da proposta são lidos aqui,
 * presos à conta logada.
 */
export async function calcularMeuPlano(numero: number, recebido: unknown): Promise<CalculoDoCliente> {
  const conta = await exigirConta();
  const escolha = regraDaEscolha.safeParse(recebido);
  if (!Number.isSafeInteger(numero) || numero < 1 || !escolha.success) return { falha: ESCOLHA_INVALIDA };
  const espera = await contarAcesso("montagens", conta.id);
  if (espera) return { falha: esperar(espera) };
  try {
    const m = await lerMontagem(conta.id, numero);
    if (!m.pode) return { falha: semMontagem(m) };
    const ajustes = ajustesDoCliente(m.ultima, m.hoje, m.base, escolha.data);
    const { resultado } = await calcularCotacao(fontesDoServidor, montarEntrada(m.negociacao, ajustes));
    return { resultado, resumo: resumoDosPrecos(resultado) };
  } catch (e) {
    console.error("Montagem do plano:", e instanceof Error ? e.message : e);
    return { falha: "Não deu para calcular agora. Confira a internet e tente de novo." };
  }
}

/**
 * RF56. O cliente fecha a montagem: a cotação é refeita aqui, com a tabela deste momento, e gravada
 * em nome do consultor, com a origem "area" no histórico. As cobranças das propostas anteriores saem
 * do Asaas (RF44), e o cliente segue para a proposta nova, onde paga.
 */
export async function gerarMeuPlano(numero: number, recebido: unknown, chave: string, resumoVisto: string): Promise<GeracaoDoCliente> {
  const conta = await exigirConta();
  const escolha = regraDaEscolha.safeParse(recebido);
  const valido =
    Number.isSafeInteger(numero) && numero >= 1 && escolha.success && z.uuid().safeParse(chave).success &&
    typeof resumoVisto === "string" && resumoVisto.length <= 20_000;
  if (!valido || !escolha.success) return { erro: ESCOLHA_INVALIDA };
  if (!escolha.data.plano) return { erro: "Escolha um dos planos para seguir." };
  const espera = await contarAcesso("cotacoes", conta.id);
  if (espera) return { erro: esperar(espera) };

  let gerada: { negociacao: string; token: string };
  try {
    const m = await lerMontagem(conta.id, numero);
    if (!m.pode) return { erro: semMontagem(m) };
    const r = await gerarCotacao(
      {
        fontes: fontesDoServidor,
        gravador: { gravar: (p) => gravadorDeCotacao.gravar({ ...p, origem: "area" }) },
        sortearToken: () => randomBytes(18).toString("base64url"),
      },
      { negociacao: m.negociacao, ajustes: ajustesDoCliente(m.ultima, m.hoje, m.base, escolha.data), chave, resumoVisto, autor: m.autor },
    );
    if (r.situacao === "erro") return { erro: erroParaOCliente(r.codigo, m.vendedor) };
    if (r.situacao === "preco_mudou") {
      return {
        erro: "Os preços mudaram agora há pouco. Confira os valores novos e siga de novo.",
        novo: { resultado: r.resultado, resumo: resumoDosPrecos(r.resultado) },
      };
    }
    if (r.status !== "ok") return { erro: `O seu veículo ficou fora da nossa tabela de preços. Fale com ${m.vendedor} pelo botão do pedido.` };
    gerada = { negociacao: m.negociacao.id, token: r.token };
  } catch (e) {
    console.error("Proposta da montagem do plano:", e instanceof Error ? e.message : e);
    return { erro: "A proposta não foi gerada agora. A sua escolha continua aqui: tente de novo." };
  }
  // RF44: o Pix ou o cartão das propostas anteriores sai do Asaas, para o preço velho não ser pago. Se
  // o Asaas falhar agora, fica o registro no log, e um pagamento desse chega "a conferir", sem fechar a venda
  try {
    await cancelarPixDeOutraCotacao({ asaas, banco: bancoDeCobrancas }, { negociacao: gerada.negociacao, autor: null });
  } catch (e) {
    console.error("Cobrança da proposta anterior não saiu do Asaas:", e instanceof Error ? e.message : e);
  }
  redirect(`/p/${gerada.token}?contratar=1#contratar`);
}
