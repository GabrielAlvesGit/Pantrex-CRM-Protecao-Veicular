"use server";

import { headers } from "next/headers";
import { gerarPix, type SemPix } from "@/application/cobranca";
import { lerCpf } from "@/domain/cobranca";
import { asaas, ErroDoAsaas } from "@/infrastructure/asaas";
import { contarAcesso, ipDe } from "@/infrastructure/supabase/bloqueio";
import { bancoDeCobrancas, ehACotacaoMaisRecente, lerNegociacaoDaProposta } from "@/infrastructure/supabase/cobrancas";
import { lerCotacaoPeloToken } from "@/infrastructure/supabase/repositorios";
import { hojeEmSaoPaulo } from "@/lib/formato";

export type PedidoDePix = { ok: true } | { ok: false; erro: string; noCpf?: true };

const NAO_SAIU = "O Pix não saiu agora. Tente de novo em alguns minutos ou fale com o seu vendedor.";

/** O cliente lê isto na proposta: o que aconteceu e o que fazer */
const MOTIVO: Record<SemPix, string> = {
  sem_plano: "Este plano não está mais nesta proposta. Atualize a página.",
  antiga: "Esta proposta foi atualizada. Peça o link da mais nova ao seu vendedor.",
  vencida: "Esta proposta venceu. Peça uma nova ao seu vendedor.",
  ja_pago: "O pagamento desta proposta já foi recebido.",
  precisa_cpf: "Informe o CPF de quem vai pagar.",
  sem_qr: NAO_SAIU,
};

/**
 * RF44. O cliente escolheu um plano na proposta. Daqui só chegam o link, o plano e o CPF: o valor
 * sai do retrato gravado da cotação, no servidor. O CPF vai para o Asaas e não fica no sistema.
 */
export async function quererPlano(token: unknown, plano: unknown, cpf: unknown): Promise<PedidoDePix> {
  if (typeof token !== "string" || typeof plano !== "string" || plano.length > 80) return { ok: false, erro: MOTIVO.sem_plano };
  const informado = typeof cpf === "string" ? cpf.trim() : "";
  const numeros = informado ? lerCpf(informado) : null;
  if (informado && !numeros) return { ok: false, erro: "Confira o CPF: os números não batem.", noCpf: true };

  const espera = await contarAcesso("pix", ipDe(await headers()));
  if (espera > 0) return { ok: false, erro: `Recebemos muitos pedidos seguidos da sua rede. Tente de novo em ${Math.ceil(espera / 60)} min.` };

  try {
    const cotacao = await lerCotacaoPeloToken(token);
    const negociacao = cotacao && (await lerNegociacaoDaProposta(cotacao.negociacao_id));
    if (!cotacao || !negociacao) return { ok: false, erro: "Não achamos esta proposta. Confira o link com o seu vendedor." };

    const r = await gerarPix(
      { asaas, banco: bancoDeCobrancas },
      {
        negociacao,
        cotacao,
        ultima: await ehACotacaoMaisRecente(cotacao.negociacao_id, cotacao.id),
        plano,
        cpf: numeros,
        hoje: hojeEmSaoPaulo(),
        autor: null,
        avancar: true,
      },
    );
    if (r.situacao === "erro") return { ok: false, erro: MOTIVO[r.motivo], ...(r.motivo === "precisa_cpf" && { noCpf: true as const }) };
    return { ok: true };
  } catch (e) {
    console.error("Pix da proposta não saiu:", e instanceof Error ? e.message : e);
    // O Asaas confere o CPF de novo e pode recusar um que passou aqui
    if (e instanceof ErroDoAsaas && e.status === 400 && /cpf/i.test(`${e.codigo ?? ""} ${e.descricao}`)) {
      return { ok: false, erro: "O Asaas não aceitou este CPF. Confira os números e tente de novo.", noCpf: true };
    }
    return { ok: false, erro: NAO_SAIU };
  }
}
