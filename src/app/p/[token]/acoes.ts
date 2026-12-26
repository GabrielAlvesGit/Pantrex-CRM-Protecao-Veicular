"use server";

import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { areaComContaLogada, areaComSenha, regraDaAreaNova, regraDeEntrar, type AreaPelaProposta } from "@/application/conta";
import { gerarCobranca, type SemCobranca } from "@/application/cobranca";
import { FORMAS_DE_PAGAMENTO, lerCpf, type FormaDePagamento } from "@/domain/cobranca";
import { asaas, ErroDoAsaas } from "@/infrastructure/asaas";
import { contarAcesso, ipDe } from "@/infrastructure/supabase/bloqueio";
import { bancoDeCobrancas, contatoDoPedido, ehACotacaoMaisRecente, lerNegociacaoDaProposta } from "@/infrastructure/supabase/cobrancas";
import { contas, lerPedidoDaProposta, obterConta, vincularContaPelaProposta } from "@/infrastructure/supabase/conta";
import { lerCotacaoPeloToken } from "@/infrastructure/supabase/repositorios";
import { hojeEmSaoPaulo } from "@/lib/formato";

/**
 * ok: a página volta do servidor com a cobrança no lugar: o QR Code do Pix, ou o formulário do cartão.
 * precisaArea: o pedido ainda não tem área do cliente, e a página estava velha: ela é atualizada.
 */
export type PedidoDeCobranca = { ok: true } | { ok: false; erro: string; noCpf?: true; precisaArea?: true };

const NAO_SAIU = "O pagamento não saiu agora. Tente de novo em alguns minutos ou fale com o seu consultor.";
const SEM_PROPOSTA = "Não achamos esta proposta. Confira o link com o seu consultor.";

/** O cliente lê isto na proposta: o que aconteceu e o que fazer */
const MOTIVO: Record<SemCobranca, string> = {
  sem_plano: "Este plano não está mais nesta proposta. Atualize a página.",
  antiga: "Esta proposta foi atualizada. Peça o link da mais nova ao seu consultor.",
  vencida: "Esta proposta venceu. Peça uma nova ao seu consultor.",
  ja_pago: "O pagamento desta proposta já foi recebido.",
  precisa_cpf: "Informe o CPF de quem vai pagar.",
  sem_qr: NAO_SAIU,
};

/** O IP de quem pede, só se for um IP de verdade: o Asaas pede o do cliente para cobrar o cartão todo mês */
function ipDoCliente(cabecalhos: Headers): string | null {
  const ip = ipDe(cabecalhos).split(",")[0]?.trim() ?? "";
  return isIP(ip) ? ip : null;
}

/**
 * RF44 e RF48. O cliente escolheu o plano e a forma de pagamento na proposta. Daqui só chegam o
 * link, o plano, a forma e o CPF: o valor sai do retrato gravado da cotação, no servidor. O CPF vai
 * para o Asaas e não fica no sistema. No cartão, a cobrança sai sem o cartão: o cliente digita os
 * dados em seguida, na própria proposta (RF57).
 */
export async function quererPlano(token: unknown, plano: unknown, cpf: unknown, forma: unknown = "pix"): Promise<PedidoDeCobranca> {
  if (typeof token !== "string" || typeof plano !== "string" || plano.length > 80) return { ok: false, erro: MOTIVO.sem_plano };
  if (!FORMAS_DE_PAGAMENTO.includes(forma as FormaDePagamento)) return { ok: false, erro: "Escolha pagar no Pix ou no cartão." };
  const informado = typeof cpf === "string" ? cpf.trim() : "";
  const numeros = informado ? lerCpf(informado) : null;
  if (informado && !numeros) return { ok: false, erro: "Confira o CPF: os números não batem.", noCpf: true };

  const cabecalhos = await headers();
  const espera = await contarAcesso("pix", ipDe(cabecalhos));
  if (espera > 0) return { ok: false, erro: `Recebemos muitos pedidos seguidos da sua rede. Tente de novo em ${Math.ceil(espera / 60)} min.` };

  try {
    const cotacao = await lerCotacaoPeloToken(token);
    const negociacao = cotacao && (await lerNegociacaoDaProposta(cotacao.negociacao_id));
    if (!cotacao || !negociacao) return { ok: false, erro: SEM_PROPOSTA };
    const hoje = hojeEmSaoPaulo();
    // RF51: o pagamento entra na área do cliente. Sem ela, só a troca da forma de uma cobrança que já
    // espera, do mesmo plano: a que o consultor gerou pelo painel, por exemplo
    if (!negociacao.conta_id) {
      const esperando = (await bancoDeCobrancas.pixDaNegociacao(negociacao.id)).some(
        (c) => c.status === "pendente" && c.cotacao_id === cotacao.id && c.plano === plano && c.vencimento >= hoje,
      );
      if (!esperando) return { ok: false, erro: "Antes de pagar, crie o acesso à sua área do cliente.", precisaArea: true };
    }
    const noCartao = forma === "cartao";
    // O cadastro do cliente no Asaas sai completo, com o e-mail e o celular do pedido
    const contato = negociacao.asaas_cliente ? {} : await contatoDoPedido(negociacao.id);

    const r = await gerarCobranca(
      { asaas, banco: bancoDeCobrancas },
      {
        negociacao: { ...negociacao, ...contato },
        cotacao,
        ultima: await ehACotacaoMaisRecente(cotacao.negociacao_id, cotacao.id),
        plano,
        forma: forma as FormaDePagamento,
        cpf: numeros,
        hoje,
        autor: null,
        avancar: true,
        ip: noCartao ? ipDoCliente(cabecalhos) : null,
      },
    );
    if (r.situacao === "erro") return { ok: false, erro: MOTIVO[r.motivo], ...(r.motivo === "precisa_cpf" && { noCpf: true as const }) };
    return { ok: true };
  } catch (e) {
    console.error("Cobrança da proposta não saiu:", e instanceof Error ? e.message : e);
    // O Asaas confere o CPF de novo e pode recusar um que passou aqui
    if (e instanceof ErroDoAsaas && e.status === 400 && /cpf/i.test(`${e.codigo ?? ""} ${e.descricao}`)) {
      return { ok: false, erro: "O Asaas não aceitou este CPF. Confira os números e tente de novo.", noCpf: true };
    }
    return { ok: false, erro: NAO_SAIU };
  }
}

// ------------------------------------------------------------------ a área do cliente (RF51)
/** ok: o pedido está na conta, e a sessão dela no cookie. campo: onde mostrar o erro. recarregar: a página estava velha */
export type PedidoDeArea = { ok: true } | { ok: false; erro: string; campo?: "email" | "senha"; pedeSenha?: true; recarregar?: true };

type ErroDaArea = Omit<Extract<PedidoDeArea, { ok: false }>, "ok">;

const TOKEN = /^[\w-]{22,64}$/;
const AREA_NAO_SAIU = "O acesso não saiu agora. Tente de novo em alguns minutos.";

/** O cliente lê isto na proposta: o que aconteceu e o que fazer */
const NA_AREA: Record<Extract<AreaPelaProposta, { situacao: "erro" }>["motivo"], ErroDaArea> = {
  senha_errada: { erro: "A senha não confere. Confira e tente de novo.", campo: "senha" },
  senha_fraca: { erro: "Essa senha é fácil de adivinhar. Misture letras e números.", campo: "senha" },
  muitas_tentativas: { erro: "Muitas tentativas seguidas. Espere alguns minutos e tente de novo." },
  outro_email: { erro: "Use o e-mail que você passou ao seu consultor. Se ele mudou, avise o consultor: ele corrige no pedido.", campo: "email" },
  // A página estava velha: volta do servidor explicando que falta o e-mail no pedido
  sem_email: { erro: "O seu e-mail ainda não está no pedido. Peça ao seu consultor para anotar e abra este link de novo.", recarregar: true },
  outra_conta: { erro: "Este pedido já está na área do cliente de outro e-mail. Entre com ele para seguir.", recarregar: true },
  ja_tem_area: { erro: "Este pedido ganhou área do cliente agora há pouco. A página foi atualizada.", recarregar: true },
};

const esperar = (segundos: number): ErroDaArea => ({ erro: `Muitas tentativas seguidas. Espere ${Math.ceil(segundos / 60)} min e tente de novo.` });

/** O contador de cada proposta guarda só um resumo do link: o link em si abre a proposta */
const daProposta = (token: string) => `proposta-${createHash("sha256").update(token).digest("base64url").slice(0, 22)}`;

async function pedidoDoLink(token: string) {
  const cotacao = await lerCotacaoPeloToken(token);
  return cotacao && (await lerPedidoDaProposta(cotacao.negociacao_id));
}

/**
 * RF51. Antes de pagar ou de conversar, quem recebeu a proposta do consultor cria o acesso à área do
 * cliente, ou entra na conta que o e-mail já tem (modo "entrar"). A senha vai direto para o Supabase
 * Auth: não é gravada no CRM nem no registro do servidor. O limite de tentativas é o da conversa, por
 * IP, e a senha certa é devolvida. O pedido entra na conta, e o histórico conta ao consultor.
 */
export async function criarAreaPelaProposta(token: unknown, recebido: unknown, modo: unknown): Promise<PedidoDeArea> {
  if (typeof token !== "string" || !TOKEN.test(token)) return { ok: false, erro: SEM_PROPOSTA };
  const entrar = modo === "entrar";
  const lido = (entrar ? regraDeEntrar : regraDaAreaNova).safeParse(recebido);
  if (!lido.success) {
    const problema = lido.error.issues[0];
    return { ok: false, erro: problema?.message ?? "Confira o e-mail e a senha.", campo: problema?.path[0] === "senha" ? "senha" : "email" };
  }
  const ip = ipDe(await headers());
  const espera = Math.max(await contarAcesso("contas", ip), await contarAcesso("senhas", ip));
  if (espera > 0) return { ok: false, ...esperar(espera) };
  // Além do IP, cada proposta tem o seu limite, de qualquer rede. A tentativa é reservada antes, para
  // pedidos juntos não passarem do limite, e devolvida no fim se o e-mail for o do pedido
  const doLink = daProposta(token);
  const esperaDoLink = await contarAcesso("propostas", doLink);
  if (esperaDoLink > 0) return { ok: false, ...esperar(esperaDoLink) };
  let emailErrado = false;

  try {
    const pedido = await pedidoDoLink(token);
    if (!pedido) return { ok: false, erro: SEM_PROPOSTA };
    const r = await areaComSenha({ contas, ligar: (email) => vincularContaPelaProposta(token, email) }, pedido, {
      ...lido.data,
      modo: entrar ? "entrar" : "criar",
    });
    if (r.situacao === "pronta") {
      await contarAcesso("senhas", ip, -1);
      return { ok: true };
    }
    if (r.situacao === "pede_senha") {
      return { ok: false, pedeSenha: true, campo: "senha", erro: "Este e-mail já tem conta na Pantrex. Digite a senha dela para entrar." };
    }
    emailErrado = r.motivo === "outro_email";
    return { ok: false, ...NA_AREA[r.motivo] };
  } catch (e) {
    console.error("Área do cliente pela proposta não saiu:", e instanceof Error ? e.message : e);
    return { ok: false, erro: AREA_NAO_SAIU };
  } finally {
    if (!emailErrado) await contarAcesso("propostas", doLink, -1);
  }
}

/**
 * RF51. Quem já está logado na área do cliente liga o pedido à conta dela. O e-mail vem da sessão, nunca
 * da tela. Ele pode ter mudado pela área (RF58): o e-mail que não é o do pedido conta no limite da
 * proposta, como ao criar o acesso, e ninguém testa e-mails trocando o da conta (revisão de segurança, 26/12)
 */
export async function continuarComMinhaConta(token: unknown): Promise<PedidoDeArea> {
  if (typeof token !== "string" || !TOKEN.test(token)) return { ok: false, erro: SEM_PROPOSTA };
  const conta = await obterConta().catch(() => null);
  if (!conta) return { ok: false, erro: "A sua sessão na área do cliente terminou. Digite o e-mail e a senha para entrar de novo.", recarregar: true };
  const espera = await contarAcesso("contas", ipDe(await headers()));
  if (espera > 0) return { ok: false, ...esperar(espera) };
  const doLink = daProposta(token);
  const esperaDoLink = await contarAcesso("propostas", doLink);
  if (esperaDoLink > 0) return { ok: false, ...esperar(esperaDoLink) };
  let emailErrado = false;

  try {
    const pedido = await pedidoDoLink(token);
    if (!pedido) return { ok: false, erro: SEM_PROPOSTA };
    const r = await areaComContaLogada({ contas, ligar: (email) => vincularContaPelaProposta(token, email) }, pedido, conta);
    if (r.situacao === "pronta") return { ok: true };
    emailErrado = r.motivo === "outro_email";
    return { ok: false, ...NA_AREA[r.motivo] };
  } catch (e) {
    console.error("Área do cliente pela proposta não saiu:", e instanceof Error ? e.message : e);
    return { ok: false, erro: AREA_NAO_SAIU };
  } finally {
    if (!emailErrado) await contarAcesso("propostas", doLink, -1);
  }
}
