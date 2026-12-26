"use server";

import { isIP } from "node:net";
import { headers } from "next/headers";
import { gerarCobranca, type SemCobranca } from "@/application/cobranca";
import { FORMAS_DE_PAGAMENTO, lerCpf, type FormaDePagamento } from "@/domain/cobranca";
import { asaas, ErroDoAsaas } from "@/infrastructure/asaas";
import { linkDaProposta } from "@/infrastructure/site";
import { contarAcesso, ipDe } from "@/infrastructure/supabase/bloqueio";
import { bancoDeCobrancas, ehACotacaoMaisRecente, lerNegociacaoDaProposta } from "@/infrastructure/supabase/cobrancas";
import { lerCotacaoPeloToken } from "@/infrastructure/supabase/repositorios";
import { hojeEmSaoPaulo } from "@/lib/formato";

/** ok: a página volta do servidor com a cobrança no lugar. No cartão, "link" é a página do Asaas. */
export type PedidoDeCobranca = { ok: true; link?: string } | { ok: false; erro: string; noCpf?: true };

const NAO_SAIU = "O pagamento não saiu agora. Tente de novo em alguns minutos ou fale com o seu vendedor.";

/** O cliente lê isto na proposta: o que aconteceu e o que fazer */
const MOTIVO: Record<SemCobranca, string> = {
  sem_plano: "Este plano não está mais nesta proposta. Atualize a página.",
  antiga: "Esta proposta foi atualizada. Peça o link da mais nova ao seu vendedor.",
  vencida: "Esta proposta venceu. Peça uma nova ao seu vendedor.",
  ja_pago: "O pagamento desta proposta já foi recebido.",
  precisa_cpf: "Informe o CPF de quem vai pagar.",
  sem_qr: NAO_SAIU,
  sem_link: NAO_SAIU,
};

/** O IP de quem pede, só se for um IP de verdade: o Asaas pede o do cliente para cobrar o cartão todo mês */
function ipDoCliente(cabecalhos: Headers): string | null {
  const ip = ipDe(cabecalhos).split(",")[0]?.trim() ?? "";
  return isIP(ip) ? ip : null;
}

/**
 * RF44 e RF48. O cliente escolheu o plano e a forma de pagamento na proposta. Daqui só chegam o
 * link, o plano, a forma e o CPF: o valor sai do retrato gravado da cotação, no servidor. O CPF vai
 * para o Asaas e não fica no sistema. No cartão, o cliente digita os dados na página do Asaas.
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
    if (!cotacao || !negociacao) return { ok: false, erro: "Não achamos esta proposta. Confira o link com o seu vendedor." };
    const noCartao = forma === "cartao";

    const r = await gerarCobranca(
      { asaas, banco: bancoDeCobrancas },
      {
        negociacao,
        cotacao,
        ultima: await ehACotacaoMaisRecente(cotacao.negociacao_id, cotacao.id),
        plano,
        forma: forma as FormaDePagamento,
        cpf: numeros,
        hoje: hojeEmSaoPaulo(),
        autor: null,
        avancar: true,
        ip: noCartao ? ipDoCliente(cabecalhos) : null,
        // Pago o cartão, o Asaas traz o cliente de volta para a proposta, que mostra a confirmação
        volta: noCartao ? linkDaProposta(token) : null,
      },
    );
    if (r.situacao === "erro") return { ok: false, erro: MOTIVO[r.motivo], ...(r.motivo === "precisa_cpf" && { noCpf: true as const }) };
    return noCartao && r.cobranca.link ? { ok: true, link: r.cobranca.link } : { ok: true };
  } catch (e) {
    console.error("Cobrança da proposta não saiu:", e instanceof Error ? e.message : e);
    // O Asaas confere o CPF de novo e pode recusar um que passou aqui
    if (e instanceof ErroDoAsaas && e.status === 400 && /cpf/i.test(`${e.codigo ?? ""} ${e.descricao}`)) {
      return { ok: false, erro: "O Asaas não aceitou este CPF. Confira os números e tente de novo.", noCpf: true };
    }
    return { ok: false, erro: NAO_SAIU };
  }
}
