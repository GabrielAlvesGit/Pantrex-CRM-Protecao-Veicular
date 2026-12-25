import { after } from "next/server";
import { programarMensalidade } from "@/application/cobranca";
import { asaas, situacaoDaChave, tokenConfere } from "@/infrastructure/asaas";
import { bancoDeCobrancas, receberAviso } from "@/infrastructure/supabase/cobrancas";

export const dynamic = "force-dynamic";

/** Um aviso do Asaas tem poucos KB. Acima disso, não é dele. */
const MAIOR_AVISO = 100_000;

const vazio = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/**
 * RF44 e RF45. O Asaas avisa aqui cada mudança de cobrança: gerada, paga, vencida, apagada.
 * Só entra quem manda o token combinado. O mesmo aviso pode chegar mais de uma vez, e o banco
 * ignora o repetido. A resposta sai rápido: depois de uns 15 erros seguidos, o Asaas para a fila.
 */
export async function POST(pedido: Request) {
  // Sem a chave não dá para conferir o token: o Asaas tenta de novo mais tarde
  if (situacaoDaChave() !== "ok") return vazio(503);
  if (!tokenConfere(pedido.headers.get("asaas-access-token"))) return vazio(401);

  if (Number(pedido.headers.get("content-length") ?? 0) > MAIOR_AVISO) return vazio(413);
  const texto = await pedido.text();
  if (texto.length > MAIOR_AVISO) return vazio(413);

  let aviso: { id?: unknown; event?: unknown };
  try {
    aviso = JSON.parse(texto);
  } catch {
    return vazio(400);
  }
  if (!aviso || typeof aviso !== "object" || typeof aviso.id !== "string" || typeof aviso.event !== "string") return vazio(400);

  let feito;
  try {
    feito = await receberAviso(aviso);
  } catch (e) {
    // Erro do nosso lado: o Asaas manda o mesmo aviso de novo, e nada se perde
    console.error("Aviso do Asaas não gravado:", aviso.event, e instanceof Error ? e.message : e);
    return vazio(500);
  }

  // A primeira cobrança foi paga: a mensalidade passa a ser cobrada todo mês, depois da resposta
  const venda = feito.programar;
  if (venda) {
    after(() =>
      programarMensalidade({ asaas, banco: bancoDeCobrancas }, venda).catch((e) =>
        console.error("Mensalidade não programada; use o botão da negociação:", venda, e instanceof Error ? e.message : e),
      ),
    );
  }
  // O Pix que venceu, ou os outros da venda paga, saem do Asaas: ninguém paga duas vezes nem o preço
  // de uma proposta vencida. Se um não sair e for pago, o banco grava o pagamento "a conferir", sem
  // fechar a venda, e o vendedor aceita ou devolve
  const apagar = feito.apagar ?? [];
  if (apagar.length) {
    after(() =>
      Promise.all(
        apagar.map((id) => asaas.cancelar(id).catch((e) => console.error("Pix não saiu do Asaas:", id, e instanceof Error ? e.message : e))),
      ),
    );
  }
  return Response.json({ recebido: feito.resultado }, { headers: { "Cache-Control": "no-store" } });
}
