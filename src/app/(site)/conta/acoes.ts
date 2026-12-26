"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { entrarNaArea, regraDaNovaSenha, regraDeEntrar, type Entrada } from "@/application/conta";
import { cotarPeloSite } from "@/application/cotacao";
import { regraDoVeiculoDaFipe } from "@/application/pipelines";
import { cancelarProtecao, desfazerTroca, trocarPlano, type Desistencia, type SemTroca } from "@/application/protecao";
import { avisoDoCancelamento } from "@/domain/atendimento";
import { destinoDaArea } from "@/domain/conta";
import { DETALHE_DO_CANCELAMENTO, motivosDoCancelamento, type MotivoDoCancelamento } from "@/domain/cobranca";
import { asaas } from "@/infrastructure/asaas";
import { veiculoPelosCodigos } from "@/infrastructure/fipe";
import { avisarCancelamento } from "@/infrastructure/supabase/atendimentos";
import { contarAcesso, ipDe } from "@/infrastructure/supabase/bloqueio";
import { bancoDaProtecao } from "@/infrastructure/supabase/cobrancas";
import {
  contas, corrigirVeiculoDoCliente, exigirConta, pedidoDaConta, sairDaConta, trocarSenhaPeloLink, type TrocaDeSenha,
} from "@/infrastructure/supabase/conta";
import { ErroDoBanco, fontesDoServidor, gravadorDeCotacao } from "@/infrastructure/supabase/repositorios";
import { dataBr, hojeEmSaoPaulo, reais } from "@/lib/formato";
import { validar, type Retorno } from "@/lib/formulario";

/**
 * RF47. Entrar na área do cliente. O limite de senhas erradas é o mesmo do login da equipe, por IP,
 * e a tentativa certa é devolvida. Conta da equipe recebe a resposta de senha errada. Depois, a área
 * abre no começo ou na conversa que o link da proposta pediu (RF51), se for um endereço dela.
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
  redirect(destinoDaArea(formulario.get("para")) ?? "/conta");
}

const PECA_OUTRO = "Peça um link novo ao seu consultor.";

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
const FALE_COM_O_VENDEDOR = "Tente de novo em alguns minutos ou fale com o seu consultor pelo botão do pedido.";
const OCUPADA = "Outra mudança desta proteção está sendo feita agora. Espere um instante e tente de novo.";
const MOTIVOS_DO_CLIENTE = motivosDoCancelamento("cliente") as [MotivoDoCancelamento, ...MotivoDoCancelamento[]];

const regraDoCancelamento = z.object({
  numero: z.number().int().positive(),
  motivo: z.enum(MOTIVOS_DO_CLIENTE, "Escolha o motivo do cancelamento."),
  detalhe: z.string().max(DETALHE_DO_CANCELAMENTO, `Escreva até ${DETALHE_DO_CANCELAMENTO} caracteres.`),
});

/**
 * RF49. O cliente cancela a proteção na área dele, sem precisar chamar ninguém. O pedido é lido
 * pela conta logada: o número de um pedido de outra pessoa não acha nada. Em até 7 dias do primeiro
 * pagamento, o dinheiro volta inteiro antes do cancelamento.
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
      { negociacao: pedido.id, quem: "cliente", autor: null, motivo: r.data.motivo, detalhe: r.data.detalhe, hoje: hojeEmSaoPaulo() },
    );
    if (c.situacao === "erro") {
      if (c.motivo === "ja_cancelada") return { erro: "Esta proteção já estava cancelada. Atualize a página." };
      if (c.motivo === "sem_assinatura") return { erro: "A mensalidade deste pedido ainda não começou. Para cancelar, fale com o seu consultor." };
      if (c.motivo === "ocupada") return { erro: OCUPADA };
      if (c.motivo === "devolvido_sem_cancelar") {
        refresh();
        return { erro: "A devolução do seu pagamento já foi feita, mas o cancelamento não terminou agora. Tente de novo em alguns minutos para encerrar a proteção." };
      }
      if (c.motivo === "devolucao_sem_confirmacao") {
        refresh();
        return { erro: "Não deu para confirmar a devolução do seu pagamento agora, e a proteção não foi cancelada. Tente de novo em alguns minutos: se a devolução já tiver saído, ela não se repete." };
      }
      if (c.motivo === "motivo") return { erro: "Escolha o motivo do cancelamento." };
      const semTexto: never = c.motivo;
      return semTexto;
    }
    // RF53: o consultor fica sabendo por um atendimento de Cancelamento. Se o aviso falhar, o cancelamento já valeu
    await avisarCancelamento(
      conta.id,
      r.data.numero,
      avisoDoCancelamento({ motivo: r.data.motivo, detalhe: r.data.detalhe, vale_ate: c.vale_ate, reembolso: c.reembolso }),
    ).catch((e: unknown) => console.error("Aviso do cancelamento ao consultor:", e instanceof Error ? e.message : e));
    refresh();
    if (c.reembolso) {
      return {
        ok: c.reembolso.ja_devolvido
          ? `Proteção cancelada. Os ${reais(c.reembolso.valor_centavos)} do primeiro pagamento já tinham voltado para você, e nada mais será cobrado.`
          : `Proteção cancelada. Os ${reais(c.reembolso.valor_centavos)} voltam para você pelo mesmo meio do pagamento, e nada mais será cobrado.`,
      };
    }
    return { ok: `Proteção cancelada. Ela vale até ${dataBr(c.vale_ate)}, e nada mais será cobrado.` };
  } catch (e) {
    console.error("Cancelamento pela área do cliente:", e instanceof Error ? e.message : e);
    // Nada mudou: a devolução, quando há, vem antes de tudo
    return { erro: `O cancelamento não foi feito agora, e a proteção segue valendo. ${FALE_COM_O_VENDEDOR}` };
  }
}

/** A mensalidade vencida já tem o valor do plano pedido: pagá-la põe esse plano em vigor */
const VENCIDA_NA_TROCA =
  "Há uma mensalidade vencida no valor do plano que você pediu. Pague essa mensalidade primeiro: com ela paga, esse plano passa a valer, e depois dá para pedir outra troca.";

const SEM_TROCA: Record<SemTroca, string> = {
  sem_assinatura: "A mensalidade deste pedido ainda não começou. Para trocar de plano, fale com o seu consultor.",
  cancelada: "Esta proteção foi cancelada. Para voltar, peça uma proposta nova ao seu consultor.",
  sem_plano: "Este plano não está na proposta mais recente. Atualize a página e escolha de novo.",
  antiga: "Chegou uma proposta mais nova. Atualize a página e escolha de novo.",
  vencida: "A proposta mais recente venceu. Peça uma nova ao seu consultor para trocar de plano.",
  vencida_na_troca: VENCIDA_NA_TROCA,
  em_atraso: "Há uma mensalidade vencida neste pedido. Pague essa mensalidade primeiro: com ela paga, dá para trocar de plano aqui.",
  ocupada: OCUPADA,
};

/**
 * RF50. O cliente pede a troca de plano entre os da proposta mais recente do pedido, ainda válida.
 * Daqui sai só o nome do plano: o valor vem do retrato da cotação, lido aqui no servidor. O plano
 * novo vale quando a primeira mensalidade no valor novo for paga.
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
    if (r.situacao === "igual") return { erro: "Nada mudou: esse já é o seu plano, ou a troca que você pediu. Atualize a página." };
    refresh();
    if (r.situacao === "desfeita") return { ok: `Troca desfeita. Continua o plano ${r.plano_nome}, de ${reais(r.valor_centavos)} por mês.` };
    return { ok: `Troca pedida para o ${r.plano_nome}. Ele começa a valer quando a primeira mensalidade de ${reais(r.valor_centavos)} for paga.` };
  } catch (e) {
    console.error("Troca de plano pela área do cliente:", e instanceof Error ? e.message : e);
    return { erro: `A troca não foi pedida agora. ${FALE_COM_O_VENDEDOR}` };
  }
}

const SEM_DESISTENCIA: Record<Extract<Desistencia, { situacao: "erro" }>["motivo"], string> = {
  sem_assinatura: SEM_TROCA.sem_assinatura,
  cancelada: SEM_TROCA.cancelada,
  sem_troca: "Não há troca pedida para desfazer. Se a mensalidade no valor novo já foi paga, o plano novo já vale. Atualize a página.",
  vencida_na_troca: VENCIDA_NA_TROCA,
  ocupada: OCUPADA,
};

/** RF50. O cliente desiste da troca pedida, antes de ela valer: fica o plano de hoje */
export async function desfazerMinhaTroca(numero: number): Promise<Retorno> {
  const conta = await exigirConta();
  if (!Number.isSafeInteger(numero)) return { erro: SEM_PEDIDO };
  try {
    const pedido = await pedidoDaConta(conta.id, numero);
    if (!pedido) return { erro: SEM_PEDIDO };
    const r = await desfazerTroca({ asaas, banco: bancoDaProtecao }, { negociacao: pedido, quem: "cliente", autor: null });
    if (r.situacao === "erro") return { erro: SEM_DESISTENCIA[r.motivo] };
    refresh();
    return { ok: `Troca desfeita. Continua o plano ${r.plano_nome}, de ${reais(r.valor_centavos)} por mês.` };
  } catch (e) {
    console.error("Troca desfeita pela área do cliente:", e instanceof Error ? e.message : e);
    return { erro: `A troca não foi desfeita agora. ${FALE_COM_O_VENDEDOR}` };
  }
}

// ------------------------------------------------------------------ o veículo do pedido (RF47, 26/12)
/**
 * RF47 (26/12). O cliente corrige o veículo de um pedido fora da tabela, ou informa o de um pedido que
 * chegou sem ele, e a cotação é refeita na hora. Da tela vêm só o número do pedido e os códigos da
 * escolha na FIPE: o valor é buscado aqui, e o preço sai do motor. O banco confere de novo que o
 * pedido é desta conta e ainda está nesse caso.
 */
export async function corrigirMeuVeiculo(numero: number, escolha: unknown): Promise<Retorno> {
  const conta = await exigirConta();
  if (!Number.isSafeInteger(numero) || numero < 1) return { erro: SEM_PEDIDO };
  const campos: Record<string, unknown> = typeof escolha === "object" && escolha !== null ? { ...escolha } : {};
  const codigos = regraDoVeiculoDaFipe.safeParse({ tipo: campos.tipo, marca: campos.marca, modelo: campos.modelo, ano: campos.ano });
  if (!codigos.success) return { erro: "Escolha o tipo, a marca, o modelo e o ano do veículo." };

  // O mesmo limite do envio da conversa: cada tentativa busca na FIPE e pode gerar uma cotação
  const espera = await contarAcesso("formularios", ipDe(await headers()));
  if (espera) return { erro: `Muitas tentativas seguidas. Espere ${Math.ceil(espera / 60)} min e tente de novo.` };

  try {
    const veiculo = await veiculoPelosCodigos(codigos.data);
    if (!veiculo) return { erro: "A tabela FIPE não confirmou esse veículo agora. Confira a escolha e tente de novo em alguns instantes." };
    const r = await corrigirVeiculoDoCliente({ conta: conta.id, numero, ...veiculo });
    if (!r.mudou) return { erro: `Esse já é o veículo do pedido. Se os dados estão certos, fale com ${r.vendedor} pelo botão do pedido.` };
    const cotacao = await cotarPeloSite(
      { fontes: fontesDoServidor, gravador: gravadorDeCotacao, sortearToken: () => randomBytes(18).toString("base64url") },
      { negociacao: r.negociacao, autor: r.autor, chave: randomUUID(), hoje: hojeEmSaoPaulo(), origem: "area" },
    ).catch((e: unknown) => {
      // O veículo já foi gravado: sem a cotação, o pedido fica em análise, e o vendedor cota pelo painel
      console.error("Cotação depois da correção do veículo:", e instanceof Error ? e.message : e);
      return null;
    });
    refresh();
    const feito = r.corrigido ? "Veículo corrigido" : "Veículo informado";
    if (cotacao?.status === "ok") return { ok: `${feito}, e a proposta saiu. Veja os planos e os preços no pedido.` };
    if (cotacao?.status === "fora_da_tabela") {
      return { ok: `${feito}, mas ele também não tem plano na nossa tabela de preços. Fale com ${r.vendedor} pelo botão do pedido para ver o que dá para fazer.` };
    }
    return { ok: `${feito}. ${r.vendedor} confere e prepara a proposta: ela aparece aqui, no pedido.` };
  } catch (e) {
    if (e instanceof ErroDoBanco && e.codigo === "P0002") return { erro: SEM_PEDIDO };
    // Mostrado na janela da correção: atualizar a página agora a fecharia sem dizer o motivo
    if (e instanceof ErroDoBanco && e.codigo === "VC001") return { erro: "Este pedido já não pede a correção do veículo. Atualize a página para ver o próximo passo." };
    console.error("Correção do veículo pela área do cliente:", e instanceof Error ? e.message : e);
    return { erro: `O veículo não foi corrigido agora. ${FALE_COM_O_VENDEDOR}` };
  }
}
