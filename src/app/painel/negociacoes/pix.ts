"use server";

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { gerarCobranca, programarMensalidade, type SemCobranca } from "@/application/cobranca";
import { cancelarProtecao } from "@/application/protecao";
import {
  DETALHE_DO_CANCELAMENTO,
  lerCpf,
  MOTIVOS_DO_CANCELAMENTO,
  pagosAConferir,
  pixQueFechou,
  primeiraCobranca,
  type MotivoDoCancelamento,
  type PixFeito,
  type PreparoDoPix,
} from "@/domain/cobranca";
import { primeiroNome } from "@/domain/conversa";
import { acharEtapa } from "@/domain/negociacao";
import { asaas, ErroDoAsaas, simularAtraso, simularPagamento, situacaoDaChave } from "@/infrastructure/asaas";
import { linkDaProposta } from "@/infrastructure/site";
import { aceitarNoBanco, acertarDiferencaNoBanco, bancoDaProtecao, bancoDeCobrancas, lerCobrancas } from "@/infrastructure/supabase/cobrancas";
import { ErroDoBanco, lerCotacoesDaNegociacao, lerNegociacao, lerPipelines, moverNegociacao } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { dataBr, hojeEmSaoPaulo, linkDoWhatsapp, reais } from "@/lib/formato";
import type { Retorno } from "@/lib/formulario";

const SEM_ASAAS = "O Asaas ainda não está ligado. O administrador liga em Pagamentos, no menu Configuração.";
const SUMIU = "Esta negociação não existe mais.";
const id = z.uuid();

const MOTIVO: Record<SemCobranca, string> = {
  sem_plano: "Esse plano não está na última cotação. Atualize a página.",
  antiga: "Só a última cotação gera Pix. Atualize a página.",
  vencida: "A última cotação venceu. Gere uma nova com a data de hoje para cobrar pelo Pix.",
  ja_pago: "O pagamento desta negociação já foi recebido.",
  precisa_cpf: "Informe o CPF de quem vai pagar.",
  sem_qr: "O Asaas não mandou o QR Code do Pix. Tente de novo em alguns minutos. Se continuar, confira a chave Pix em Pagamentos, no menu Configuração.",
  sem_link: "O Asaas não mandou a página de pagamento. Tente de novo em alguns minutos.",
};

function explicarFalha(e: unknown, padrao = "Não deu para gerar o Pix agora. Tente de novo."): Retorno {
  if (e instanceof ErroDoAsaas) {
    if (e.codigo === "sem_chave") return { erro: SEM_ASAAS };
    if (e.status === 400 && /cpf/i.test(`${e.codigo ?? ""} ${e.descricao}`)) return { erros: { cpf: "O Asaas não aceitou este CPF. Confira os números." } };
    // Quem lê é alguém do time: a explicação do Asaas ajuda a resolver
    if (e.status === 400) return { erro: `O Asaas recusou: ${e.descricao}` };
    return { erro: "O Asaas não respondeu agora. Tente de novo em alguns minutos." };
  }
  if (e instanceof ErroDoBanco && e.explicacao) return { erro: e.explicacao };
  return { erro: padrao };
}

/**
 * RF44. Antes de abrir a janela "Cobrar pelo Pix": os planos da última cotação, com o total que o
 * Pix cobra, e o que impede de cobrar. A negociação é lida com a sessão: a de outro vendedor não volta.
 */
export async function prepararPix(negociacao: string): Promise<Retorno & { preparo?: PreparoDoPix }> {
  await exigirSessao();
  if (!id.safeParse(negociacao).success) return { erro: SUMIU };
  const nao = (motivo: string) => ({ preparo: { pronto: false as const, motivo } });
  try {
    const n = await lerNegociacao(negociacao);
    if (!n) return { erro: SUMIU };
    const [[ultima], cobrancas] = await Promise.all([lerCotacoesDaNegociacao(negociacao), lerCobrancas(negociacao)]);
    const hoje = hojeEmSaoPaulo();

    const daVenda = cobrancas.filter((c) => c.negociacao_id === negociacao);
    const paga = pixQueFechou(daVenda);
    if (paga) return nao(`O pagamento desta negociação já foi recebido${paga.paga_em ? ` em ${dataBr(hojeEmSaoPaulo(new Date(paga.paga_em)))}` : ""}.`);
    if (pagosAConferir(daVenda).length) {
      return nao("Chegou um pagamento a conferir nesta negociação. Abra a negociação para aceitar ou devolver antes de gerar outro Pix.");
    }
    if (!ultima) return nao("Esta negociação ainda não tem cotação. Gere uma para cobrar pelo Pix.");
    const resultado = ultima.retrato.resultado;
    if (ultima.status !== "ok" || resultado.status !== "ok") return nao("A última cotação ficou sem planos. Gere uma nova para cobrar pelo Pix.");
    if (resultado.valida_ate < hoje) return nao(`A última cotação venceu em ${dataBr(resultado.valida_ate)}. Gere uma nova com a data de hoje para cobrar pelo Pix.`);
    if (situacaoDaChave() !== "ok") return nao(SEM_ASAAS);

    const pendente = cobrancas.find(
      (c) => c.tipo === "primeira" && c.status === "pendente" && c.cotacao_id === ultima.id && c.vencimento >= hoje,
    );
    // Uma cobrança no cartão em aberto também sai quando o Pix for gerado
    return {
      preparo: {
        pronto: true,
        planos: resultado.planos.flatMap((p) => {
          const conta = primeiraCobranca(resultado, p.plano);
          return conta ? [{ ...conta, escolhido: p.selecionado }] : [];
        }),
        pedeCpf: !n.asaas_cliente,
        pendente: pendente
          ? {
              plano: pendente.plano ?? "",
              plano_nome: pendente.plano_nome ?? "",
              forma: pendente.forma,
              valor_centavos: pendente.valor_centavos,
              vencimento: pendente.vencimento,
            }
          : null,
      },
    };
  } catch (e) {
    console.error(e);
    return { erro: "Não deu para abrir a cobrança agora. Tente de novo." };
  }
}

const regraDaCobranca = z.object({
  negociacao: id,
  plano: z.string().min(1, "Escolha o plano.").max(80),
  cpf: z.string().max(20).optional(),
  etapa: id.optional(),
});

/**
 * RF44. O vendedor gera o Pix pelo painel, e a negociação vai para a etapa do Pix. "etapa" é a que
 * ele escolheu ao mover; sem ela, a negociação anda sozinha para a etapa do Pix da pipeline dela.
 */
export async function cobrar(negociacao: string, plano: string, cpf: string, etapa?: string): Promise<Retorno & { feito?: PixFeito }> {
  const perfil = await exigirSessao();
  const r = regraDaCobranca.safeParse({ negociacao, plano, cpf: cpf || undefined, etapa });
  if (!r.success) return { erro: r.error.issues[0]?.message ?? MOTIVO.sem_plano };
  const numeros = r.data.cpf ? lerCpf(r.data.cpf) : null;
  if (r.data.cpf && !numeros) return { erros: { cpf: "Confira o CPF: os números não batem." } };

  let feito: PixFeito;
  try {
    const n = await lerNegociacao(r.data.negociacao);
    if (!n) return { erro: SUMIU };
    if (r.data.etapa) {
      const destino = acharEtapa(await lerPipelines(), r.data.etapa);
      if (!destino || destino.pipeline.arquivada) return { erro: "Essa etapa não existe mais. Atualize a página." };
      if (destino.etapa.tipo === "perdida") return { erro: "Uma negociação perdida não recebe Pix." };
    }
    const [ultima] = await lerCotacoesDaNegociacao(n.id);
    if (!ultima) return { erro: "Esta negociação ainda não tem cotação. Gere uma para cobrar pelo Pix." };

    const g = await gerarCobranca(
      { asaas, banco: bancoDeCobrancas },
      {
        negociacao: n,
        cotacao: ultima,
        ultima: true,
        plano: r.data.plano,
        forma: "pix",
        cpf: numeros,
        hoje: hojeEmSaoPaulo(),
        autor: perfil.id,
        avancar: !r.data.etapa,
        ip: null,
        volta: null,
      },
    );
    if (g.situacao === "erro") return g.motivo === "precisa_cpf" ? { erros: { cpf: MOTIVO.precisa_cpf } } : { erro: MOTIVO[g.motivo] };

    const mensagem = [
      `Olá, ${primeiroNome(n.cliente_nome)}! Aqui é ${perfil.nome}, da Pantrex.`,
      `O pagamento do plano ${g.cobranca.plano_nome} está pronto: ${reais(g.cobranca.valor_centavos)}, com a adesão e a 1ª mensalidade. Dá para pagar pela sua proposta, no Pix (QR Code ou copia e cola) ou no cartão:`,
      linkDaProposta(ultima.token),
      `Vence em ${dataBr(g.cobranca.vencimento)}.`,
    ].join("\n\n");
    feito = {
      plano_nome: g.cobranca.plano_nome ?? "",
      valor_centavos: g.cobranca.valor_centavos,
      vencimento: g.cobranca.vencimento,
      copia_e_cola: g.cobranca.pix_copia_e_cola,
      whatsapp: linkDoWhatsapp(n.cliente_celular, mensagem),
      novo: g.nova,
    };
  } catch (e) {
    console.error("Pix do painel não saiu:", e instanceof Error ? e.message : e);
    return explicarFalha(e);
  }

  if (r.data.etapa) {
    try {
      await moverNegociacao(r.data.negociacao, r.data.etapa);
    } catch (e) {
      console.error(e);
      feito.aviso = "O Pix saiu, mas a negociação não mudou de etapa. Mova de novo.";
    }
  }
  refresh();
  return { feito };
}

/** RF44. Se a mensalidade não foi programada logo depois do pagamento (o Asaas estava fora do ar), por aqui */
export async function programar(negociacao: string): Promise<Retorno> {
  await exigirSessao();
  if (!id.safeParse(negociacao).success) return { erro: SUMIU };
  try {
    if (!(await lerNegociacao(negociacao))) return { erro: SUMIU };
    const r = await programarMensalidade({ asaas, banco: bancoDeCobrancas }, negociacao);
    if (r === "sem_pagamento") return { erro: "A mensalidade é programada depois que o primeiro Pix é pago." };
    if (r === "em_andamento") return { erro: "A mensalidade está sendo programada agora. Atualize a página em alguns segundos." };
    refresh();
    return { ok: r === "programada" ? "Mensalidade programada no Asaas." : "A mensalidade já estava programada." };
  } catch (e) {
    console.error("Mensalidade não programada:", e instanceof Error ? e.message : e);
    return explicarFalha(e);
  }
}

/**
 * RF44. O pagamento que chegou por um Pix que já não valia passa a valer como a venda: quem cuida da
 * negociação aceita, e segue tudo como num pagamento que fecha a venda sozinho. Quem não aceita
 * devolve pelo Asaas.
 */
export async function aceitar(negociacao: string, cobranca: string): Promise<Retorno> {
  const perfil = await exigirSessao();
  if (!id.safeParse(negociacao).success || !id.safeParse(cobranca).success) return { erro: "Pagamento inválido." };
  let apagar: string[];
  try {
    // Com a sessão: o pagamento da negociação de outro vendedor não volta
    const alvo = (await lerCobrancas(negociacao)).find((c) => c.id === cobranca && c.negociacao_id === negociacao);
    if (!alvo) return { erro: "Esse pagamento não é desta negociação. Atualize a página." };
    const r = await aceitarNoBanco(cobranca, perfil.id);
    if (r === "ja_fechada") return { erro: "Outro Pix já fechou esta venda. Devolva este pagamento pelo Asaas." };
    if (r === "nada_a_conferir") return { erro: "Este pagamento já foi conferido. Atualize a página." };
    apagar = r.apagar;
  } catch (e) {
    console.error("Pagamento não aceito:", e instanceof Error ? e.message : e);
    return { erro: "O pagamento não foi aceito agora. Tente de novo." };
  }

  // Como depois do pagamento que fecha a venda: os outros Pix saem do Asaas e a mensalidade é programada
  if (apagar.length) {
    after(() =>
      Promise.all(
        apagar.map((pix) => asaas.cancelar(pix).catch((e) => console.error("Pix não saiu do Asaas:", pix, e instanceof Error ? e.message : e))),
      ),
    );
  }
  let programada = false;
  try {
    programada = (await programarMensalidade({ asaas, banco: bancoDeCobrancas }, negociacao)) !== "sem_pagamento";
  } catch (e) {
    console.error("Mensalidade não programada:", e instanceof Error ? e.message : e);
  }
  refresh();
  return {
    ok: programada
      ? "Pagamento aceito. A venda está paga, e a mensalidade, programada no Asaas."
      : "Pagamento aceito: a venda está paga. A mensalidade não foi programada agora; toque em Programar a mensalidade.",
  };
}

/**
 * Só no sandbox e só para o administrador: o Asaas finge o pagamento ou o vencimento e manda o
 * aviso, como faria de verdade. É assim que se testa o caminho inteiro sem dinheiro.
 */
/**
 * RF52. A mensalidade foi paga com um valor diferente do esperado, e a diferença foi combinada com o
 * cliente: ela deixa de ser pendência. Sem outra pendência, o caso de inadimplência vai sozinho para
 * a etapa de pago.
 */
export async function acertarDiferenca(cobranca: string): Promise<Retorno> {
  await exigirSessao();
  if (!id.safeParse(cobranca).success) return { erro: "Mensalidade inválida." };
  let regularizado: boolean;
  try {
    ({ regularizado } = await acertarDiferencaNoBanco(cobranca));
  } catch (e) {
    if (e instanceof ErroDoBanco && e.codigo === "DF001") {
      refresh();
      return { erro: "Esta mensalidade já não tem diferença para acertar. A página foi atualizada." };
    }
    if (e instanceof ErroDoBanco && e.codigo === "P0002") return { erro: "Não achamos esta mensalidade entre as suas. Atualize a página." };
    console.error("Diferença não acertada:", e instanceof Error ? e.message : e);
    return { erro: "A diferença não foi marcada agora. Tente de novo." };
  }
  refresh();
  return { ok: regularizado ? "Diferença acertada. Com tudo em dia, o caso foi para a etapa de pago." : "Diferença acertada e registrada no histórico." };
}

export async function simular(negociacao: string, cobranca: string, oque: "pagamento" | "atraso"): Promise<Retorno> {
  await exigirSessao("admin");
  if (!id.safeParse(negociacao).success || !id.safeParse(cobranca).success || !["pagamento", "atraso"].includes(oque)) {
    return { erro: "Cobrança inválida." };
  }
  try {
    const alvo = (await lerCobrancas(negociacao)).find((c) => c.id === cobranca);
    if (!alvo) return { erro: "Essa cobrança não é desta negociação. Atualize a página." };
    if (oque === "pagamento" && !["pendente", "vencida"].includes(alvo.status)) return { erro: "Só uma cobrança em aberto pode ser paga." };
    // O Pix da venda que venceu já saiu do Asaas: para testar o pagamento, gere outro
    if (oque === "pagamento" && alvo.tipo === "primeira" && alvo.status !== "pendente") return { erro: "Este Pix venceu e saiu do Asaas. Gere outro para testar." };
    if (oque === "atraso" && alvo.status !== "pendente") return { erro: "Só uma cobrança que espera pagamento pode vencer." };
    await (oque === "pagamento" ? simularPagamento : simularAtraso)(alvo.asaas_id);
  } catch (e) {
    console.error("Simulação no Asaas:", e instanceof Error ? e.message : e);
    return explicarFalha(e);
  }
  return { ok: oque === "pagamento" ? "Pagamento simulado. O aviso do Asaas chega em alguns segundos." : "Vencimento simulado. O aviso do Asaas chega em alguns segundos." };
}

const regraDoCancelamento = z.object({
  negociacao: id,
  motivo: z.enum(Object.keys(MOTIVOS_DO_CANCELAMENTO) as [MotivoDoCancelamento, ...MotivoDoCancelamento[]], "Escolha o motivo do cancelamento."),
  detalhe: z.string().max(DETALHE_DO_CANCELAMENTO, `Escreva até ${DETALHE_DO_CANCELAMENTO} caracteres.`),
});

/**
 * RF49. Quem cuida da venda (o vendedor dela ou o administrador) cancela a proteção pelo painel. A
 * negociação é lida com a sessão: a de outro vendedor não volta, e o cancelamento não acontece.
 * Em até 7 dias do primeiro pagamento, o servidor devolve o pagamento pelo Asaas antes de cancelar.
 */
export async function cancelarAProtecao(negociacao: string, motivo: string, detalhe: string): Promise<Retorno> {
  const perfil = await exigirSessao();
  const r = regraDoCancelamento.safeParse({ negociacao, motivo, detalhe });
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "Escolha o motivo do cancelamento." };
  try {
    if (!(await lerNegociacao(r.data.negociacao))) return { erro: SUMIU };
    const c = await cancelarProtecao(
      { asaas, banco: bancoDaProtecao },
      { negociacao: r.data.negociacao, quem: "equipe", autor: perfil.id, motivo: r.data.motivo, detalhe: r.data.detalhe, hoje: hojeEmSaoPaulo() },
    );
    if (c.situacao === "erro") {
      if (c.motivo === "ja_cancelada") return { erro: "Esta proteção já estava cancelada. Atualize a página." };
      if (c.motivo === "sem_assinatura") return { erro: "Esta venda ainda não tem mensalidade programada no Asaas: não há o que cancelar." };
      if (c.motivo === "ocupada") return { erro: "Outra mudança desta mensalidade está em andamento no Asaas. Espere um instante e tente de novo." };
      if (c.motivo === "devolvido_sem_cancelar") {
        refresh();
        return { erro: "A devolução ao cliente já foi feita no Asaas, mas o cancelamento não terminou agora. Tente de novo em alguns minutos: a devolução não se repete." };
      }
      if (c.motivo === "devolucao_sem_confirmacao") {
        refresh();
        return { erro: "O Asaas não confirmou a devolução agora, e a proteção não foi cancelada. Tente de novo em alguns minutos: se a devolução já saiu, ela não se repete." };
      }
      if (c.motivo === "motivo") return { erro: "Escolha o motivo do cancelamento." };
      const semTexto: never = c.motivo;
      return semTexto;
    }
    refresh();
    if (c.reembolso) {
      return {
        ok: c.reembolso.ja_devolvido
          ? `Proteção cancelada. O pagamento de ${reais(c.reembolso.valor_centavos)} já tinha voltado para o cliente, a proteção acaba hoje e as mensalidades em aberto saíram do Asaas.`
          : `Proteção cancelada. ${reais(c.reembolso.valor_centavos)} voltam para o cliente pelo Asaas, a proteção acaba hoje e as mensalidades em aberto saíram do Asaas.`,
      };
    }
    return { ok: `Proteção cancelada. Ela vale até ${dataBr(c.vale_ate)}, e as mensalidades em aberto saíram do Asaas.` };
  } catch (e) {
    console.error("Proteção não cancelada:", e instanceof Error ? e.message : e);
    // A devolução vem antes de tudo: se o Asaas recusou (falta de saldo, por exemplo), nada mudou
    if (e instanceof ErroDoAsaas && e.status === 400) {
      return { erro: `O Asaas recusou: ${e.descricao.replace(/[.\s]+$/, "")}. A proteção não foi cancelada.` };
    }
    return explicarFalha(e, "Não deu para cancelar agora. Tente de novo.");
  }
}
