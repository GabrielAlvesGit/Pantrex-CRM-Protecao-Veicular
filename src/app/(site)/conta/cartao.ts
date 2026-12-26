"use server";

import { headers } from "next/headers";
import { pagarNoCartao, type PagamentoNoCartao } from "@/application/cobranca";
import { conferirCartao, type CampoDoCartao, type RespostaDoCartao } from "@/domain/cartao";
import { asaas } from "@/infrastructure/asaas";
import { contarAcessoOuFechar, ipDe } from "@/infrastructure/supabase/bloqueio";
import { travaDoCartao } from "@/infrastructure/supabase/cobrancas";
import { cobrancaParaPagar, obterConta } from "@/infrastructure/supabase/conta";
import { hojeEmSaoPaulo } from "@/lib/formato";

const NAO_SAIU = "O pagamento não saiu agora. Tente de novo em alguns minutos ou fale com o seu consultor.";
const SEM_COBRANCA = "Não achamos esta cobrança. Abra de novo pelos pagamentos da sua área do cliente.";
const RECUSADO = "O cartão não foi aprovado. Confira os dados ou use outro cartão.";

/** O motivo do Asaas vai para o cliente só se for uma frase dele: nada de endereço, código nem texto longo */
function motivoDoAsaas(motivo: string | null): string | null {
  const limpo = (motivo ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return limpo && limpo.length <= 200 && !/https?:|www\.|[<>{}]/i.test(limpo) ? limpo : null;
}

/** Quando o Asaas diz qual dado não passou, o erro aparece ao lado do campo */
const CAMPO_DO_MOTIVO: [RegExp, CampoDoCartao][] = [
  [/\bcep\b|postal/i, "cep"],
  [/\bcpf\b|cnpj/i, "cpf"],
  [/n[uú]mero do endere|addressnumber/i, "numero_endereco"],
  [/validade|expira/i, "validade"],
  [/c[oó]digo de seguran|\bccv\b|\bcvv\b/i, "cvv"],
  [/n[uú]mero do cart|cart[aã]o (de cr[eé]dito )?inv[aá]lido/i, "numero"],
];

function respostaDoAsaas(r: PagamentoNoCartao): RespostaDoCartao {
  switch (r.situacao) {
    case "aprovado":
    case "em_analise":
    case "ja_pago":
      return { ok: true, situacao: r.situacao };
    case "fechada":
      return { ok: false, erro: "Esta cobrança não está mais em aberto. Atualize a página para ver os pagamentos." };
    case "sem_resposta":
      return {
        ok: false,
        erro: "Não deu para confirmar se o cartão passou. Espere 2 minutos e atualize a página antes de tentar de novo: se passou, o pagamento aparece aqui.",
      };
    case "em_curso":
      return { ok: false, erro: "Este pagamento já está sendo feito, talvez em outra aba. Espere um pouco e atualize a página para ver se passou." };
    case "recusado": {
      const motivo = motivoDoAsaas(r.motivo);
      const campo = motivo && CAMPO_DO_MOTIVO.find(([regra]) => regra.test(motivo))?.[1];
      if (motivo && campo) return { ok: false, erro: "Confira o campo marcado.", erros: { [campo]: motivo }, limparCvv: true };
      return { ok: false, erro: motivo ?? RECUSADO, limparCvv: true };
    }
  }
}

/**
 * RF57. O cliente paga no cartão sem sair da Pantrex, na proposta ou na área do cliente. Só o dono do
 * pedido, logado: o link da proposta circula, e um formulário de cartão aberto a quem tem o link serve
 * para testar cartão roubado. O cartão é conferido aqui e vai direto para o Asaas: não é gravado, não
 * vai para o registro do servidor e não volta em nenhuma mensagem. O valor é o da cobrança no banco.
 */
export async function pagarComCartao(numero: unknown, cobranca: unknown, recebido: unknown): Promise<RespostaDoCartao> {
  const conta = await obterConta().catch(() => null);
  if (!conta) return { ok: false, erro: "A sua sessão na área do cliente terminou. Entre de novo para pagar no cartão." };
  if (typeof numero !== "number" || typeof cobranca !== "string") return { ok: false, erro: SEM_COBRANCA };
  const hoje = hojeEmSaoPaulo();
  const lido = conferirCartao(recebido, hoje);
  if (!lido.ok) return { ok: false, erro: "Confira os campos marcados.", erros: lido.erros };

  // Sem o contador, o cartão não vai: é ele que segura quem testa cartão roubado
  const ip = ipDe(await headers());
  const [porIp, porConta] = await Promise.all([contarAcessoOuFechar("cartoes", ip), contarAcessoOuFechar("cartoesDaConta", conta.id)]);
  if (porIp === null || porConta === null) return { ok: false, erro: NAO_SAIU };
  const espera = Math.max(porIp, porConta);
  if (espera > 0) return { ok: false, erro: `Muitas tentativas seguidas no cartão. Espere ${Math.ceil(espera / 60)} min e tente de novo.` };

  try {
    const achada = await cobrancaParaPagar(conta.id, numero, cobranca);
    if (!achada) return { ok: false, erro: SEM_COBRANCA };
    const { cobranca: c, pedido } = achada;
    if (c.status === "paga") return { ok: true, situacao: "ja_pago" };
    // A mensalidade vencida ainda se paga; a adesão, só até o fim do prazo, que é o da proposta
    const aberta = c.status === "pendente" || (c.status === "vencida" && c.tipo === "mensalidade");
    if (!aberta) return { ok: false, erro: "Esta cobrança não está mais em aberto. Atualize a página para ver os pagamentos." };
    if (c.tipo === "primeira" && c.vencimento < hoje) return { ok: false, erro: "O prazo deste pagamento terminou. Na proposta, gere outro com os preços de hoje." };
    if (c.forma !== "cartao") return { ok: false, erro: "Esta cobrança é no Pix. Pague pelo QR Code ou pelo código copia e cola." };
    // O Asaas pede um telefone do titular: o do pedido, ou o da conta
    const celular = [pedido.cliente_celular, conta.celular].map((v) => (v ?? "").replace(/\D/g, "")).find((v) => /^[1-9]{2}(9\d{8}|[2-9]\d{7})$/.test(v));
    if (!celular) return { ok: false, erro: "Falta um celular com DDD no seu cadastro. Peça ao seu consultor para corrigir e tente de novo." };

    const r = await pagarNoCartao({ asaas, trava: travaDoCartao }, {
      cobranca: c.id,
      pagamento: c.asaas_id,
      cartao: lido.cartao,
      titular: { ...lido.titular, nome: lido.cartao.nome, email: conta.email, celular },
    });
    return respostaDoAsaas(r);
  } catch (e) {
    // Só o erro, nunca o que chegou da tela: tem o número do cartão
    console.error("Pagamento no cartão não saiu:", e instanceof Error ? e.message : "erro sem mensagem");
    return { ok: false, erro: NAO_SAIU };
  }
}
