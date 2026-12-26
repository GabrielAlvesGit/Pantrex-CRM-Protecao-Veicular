"use server";

import { randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { cancelarPixDeOutraCotacao } from "@/application/cobranca";
import { calcularCotacao, gerarCotacao, montarEntrada, resumoDosPrecos } from "@/application/cotacao";
import { regraDaNegociacao, regraDoMovimento, regraDosAjustes } from "@/application/negociacao";
import { acharEtapa, etapasDeEntrada, MENSAGEM_DE_ERRO, podeCotar, type Ajustes } from "@/domain/negociacao";
import type { ResultadoDaCotacao } from "@/domain/tipos";
import { asaas } from "@/infrastructure/asaas";
import { bancoDeCobrancas } from "@/infrastructure/supabase/cobrancas";
import {
  ErroDoBanco, fontesDePreco, gravadorDeCotacao, lerCotacoesDaNegociacao, lerNegociacao, lerPipelines, moverNegociacao, registrarEnvio,
  salvarNegociacao,
} from "@/infrastructure/supabase/repositorios";
import { exigirSessao, type Perfil } from "@/infrastructure/supabase/sessao";
import { validar, type Retorno } from "@/lib/formulario";

const FALHOU = "Não deu para salvar agora. O que você preencheu continua aqui: tente de novo.";
const SEM_VEICULO = "Falta o veículo ou o estado desta negociação. Complete os dados para cotar.";

export async function salvar(_: Retorno, formulario: FormData): Promise<Retorno> {
  await exigirSessao();
  const { dados, erros } = validar(regraDaNegociacao, Object.fromEntries(formulario));
  if (erros) return { erros };
  let id: string;
  try {
    // RF33: a negociação nova começa numa etapa aberta de uma pipeline ativa
    if (!dados.id) {
      const entrada = etapasDeEntrada(await lerPipelines()).find((p) => p.id === dados.pipeline_id);
      if (!entrada) return { erros: { pipeline_id: "Escolha a pipeline." } };
      if (!entrada.etapas.some((e) => e.id === dados.etapa_id)) return { erros: { etapa_id: "Escolha a etapa." } };
    }
    id = await salvarNegociacao(dados);
  } catch (e) {
    console.error(e);
    return { erro: FALHOU };
  }
  const negociacao = `/painel/negociacoes/${id}`;
  // Sem veículo não há o que cotar: vai para a negociação
  const cotar = !formulario.get("depois") && dados.marca !== null;
  return { seguir: { para: cotar ? `${negociacao}/cotar` : negociacao, voltar: `${negociacao}/editar` } };
}

/** RF31. "para" é a etapa de destino, que pode ser de outra pipeline. */
export async function mover(negociacao: string, para: string, motivo?: string): Promise<Retorno> {
  await exigirSessao();
  const { dados, erros } = validar(regraDoMovimento, { negociacao, para, motivo });
  if (erros) return { erros };
  try {
    const destino = acharEtapa(await lerPipelines(), dados.para);
    if (!destino || destino.pipeline.arquivada) return { erro: "Essa etapa não existe mais. Atualize a página." };
    if (destino.etapa.tipo === "perdida" && (dados.motivo?.length ?? 0) < 2) return { erros: { motivo: "Escreva o motivo da perda." } };
    await moverNegociacao(dados.negociacao, dados.para, dados.motivo);
  } catch (e) {
    console.error(e);
    if (e instanceof ErroDoBanco && e.explicacao) return { erro: e.explicacao };
    return { erro: "Não deu para mover a negociação. Tente de novo." };
  }
  refresh();
  return {};
}

/**
 * O veículo ficou fora da tabela e não há outro dado a corrigir: a negociação vai para a etapa de perda
 * da própria pipeline, com o motivo já escrito. Só vale enquanto a cotação mais recente é a sem plano.
 */
export async function encerrarForaDaTabela(negociacao: string): Promise<Retorno> {
  await exigirSessao();
  if (!z.uuid().safeParse(negociacao).success) return { erro: "Negociação inválida." };
  try {
    const [n, pipelines, cotacoes] = await Promise.all([lerNegociacao(negociacao), lerPipelines(), lerCotacoesDaNegociacao(negociacao)]);
    if (!n) return { erro: "Essa negociação não existe mais. Atualize a página." };
    if (cotacoes[0]?.status !== "fora_da_tabela") return { erro: "A cotação mais recente já tem plano. Atualize a página." };
    const onde = acharEtapa(pipelines, n.etapa_id);
    if (onde?.etapa.tipo !== "aberta" || onde.pipeline.arquivada) return { erro: "Esta negociação já saiu das etapas em aberto. Atualize a página." };
    const perda = [...onde.pipeline.etapas].sort((a, b) => a.ordem - b.ordem).find((e) => e.tipo === "perdida");
    if (!perda) return { erro: `A pipeline ${onde.pipeline.nome} não tem etapa de perda. Mova a negociação pela lista de etapas.` };
    await moverNegociacao(n.id, perda.id, "Veículo fora da tabela");
  } catch (e) {
    console.error(e);
    if (e instanceof ErroDoBanco && e.explicacao) return { erro: e.explicacao };
    return { erro: "Não deu para encerrar a negociação. Tente de novo." };
  }
  refresh();
  return { ok: "Negociação encerrada: veículo fora da tabela." };
}

export async function marcarEnvio(cotacao: string, meio: "whatsapp" | "link"): Promise<Retorno> {
  await exigirSessao();
  if (!z.uuid().safeParse(cotacao).success || !["whatsapp", "link"].includes(meio)) return { erro: "Cotação inválida." };
  try {
    await registrarEnvio(cotacao, meio);
  } catch (e) {
    console.error(e);
    return { erro: "O envio não ficou registrado no histórico. Mova a negociação à mão, se precisar." };
  }
  refresh();
  return {};
}

/** O vendedor usa a base do cadastro dele; só o administrador escolhe outra (RF07). */
function lerAjustes(recebido: unknown, perfil: Perfil): Ajustes | null {
  const r = regraDosAjustes.safeParse(recebido);
  if (!r.success) return null;
  return perfil.papel === "admin" ? r.data : { ...r.data, base: perfil.base_id };
}

export type Calculo = { resultado: ResultadoDaCotacao; resumo: string } | { falha: string };

export async function calcular(negociacaoId: string, recebido: Ajustes): Promise<Calculo> {
  const perfil = await exigirSessao();
  const ajustes = lerAjustes(recebido, perfil);
  if (!ajustes) return { resultado: { status: "erro", codigo: "entrada_invalida" }, resumo: "" };
  try {
    const negociacao = await lerNegociacao(negociacaoId);
    if (!negociacao) return { falha: "Esta negociação não existe mais." };
    if (!podeCotar(negociacao)) return { falha: SEM_VEICULO };
    const { resultado } = await calcularCotacao(fontesDePreco, montarEntrada(negociacao, ajustes));
    return { resultado, resumo: resumoDosPrecos(resultado) };
  } catch (e) {
    console.error(e);
    return { falha: "Não deu para calcular agora. Confira a internet e tente de novo." };
  }
}

export type Geracao = { erro: string; novo?: { resultado: ResultadoDaCotacao; resumo: string } };

export async function gerar(negociacaoId: string, recebido: Ajustes, chave: string, resumoVisto: string): Promise<Geracao> {
  const perfil = await exigirSessao();
  const ajustes = lerAjustes(recebido, perfil);
  if (!ajustes || !z.uuid().safeParse(chave).success) return { erro: MENSAGEM_DE_ERRO.entrada_invalida };

  let numero: number;
  try {
    // Com o cliente da sessão: se a negociação for de outro vendedor, não volta nada
    const negociacao = await lerNegociacao(negociacaoId);
    if (!negociacao) return { erro: "Esta negociação não existe mais." };
    if (!podeCotar(negociacao)) return { erro: SEM_VEICULO };
    const r = await gerarCotacao(
      { fontes: fontesDePreco, gravador: gravadorDeCotacao, sortearToken: () => randomBytes(18).toString("base64url") },
      { negociacao, ajustes, chave, resumoVisto, autor: perfil },
    );
    if (r.situacao === "erro") return { erro: MENSAGEM_DE_ERRO[r.codigo] };
    if (r.situacao === "preco_mudou")
      return {
        erro: "Os preços mudaram desde que você abriu esta tela. Confira os valores novos e gere de novo.",
        novo: { resultado: r.resultado, resumo: resumoDosPrecos(r.resultado) },
      };
    numero = r.numero;
  } catch (e) {
    console.error(e);
    return { erro: "A cotação não foi gravada. Seus ajustes continuam aqui: tente de novo." };
  }
  // RF44: o Pix das cotações anteriores perde o valor e sai do Asaas, para o cliente não pagar o
  // preço velho. A mais recente vem do banco. Se o Asaas falhar agora, fica o registro no log, e um
  // pagamento desse Pix chega "a conferir", sem fechar a venda
  try {
    await cancelarPixDeOutraCotacao({ asaas, banco: bancoDeCobrancas }, { negociacao: negociacaoId, autor: perfil.id });
  } catch (e) {
    console.error("Pix da cotação anterior não saiu do Asaas:", e instanceof Error ? e.message : e);
  }
  redirect(`/painel/negociacoes/${negociacaoId}?gerada=${numero}`);
}
