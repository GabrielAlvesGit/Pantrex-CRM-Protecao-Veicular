import type { Metadata } from "next";
import { BotaoDeAcao } from "@/components/painel/pagamento";
import { Pagina } from "@/components/painel/pagina";
import { Aviso, Vazio } from "@/components/ui/aviso";
import { Icone } from "@/components/ui/icone";
import { listarAvisos, listarChavesPix, situacaoDaChave, type AvisoNoAsaas, type ChavePix } from "@/infrastructure/asaas";
import { enderecoDoAviso } from "@/infrastructure/site";
import { lerUltimosAvisos } from "@/infrastructure/supabase/cobrancas";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { dataHoraBr } from "@/lib/formato";
import { criarChave, ligar } from "./acoes";

export const metadata: Metadata = { title: "Pagamentos" };

const SEM_CHAVE = {
  faltando: "Falta cadastrar a chave da API do Asaas na variável ASAAS_API_KEY do servidor. Ela fica em Integrações, no Asaas sandbox.",
  producao: "A chave cadastrada é de produção. Este sistema usa só o sandbox do Asaas: troque pela chave do sandbox.",
  invalida: "A chave cadastrada não começa com $aact_. No arquivo local de variáveis, escreva uma barra invertida antes do cifrão.",
};

const SITUACAO_DA_CHAVE_PIX: Record<string, string> = {
  ACTIVE: "Ativa",
  AWAITING_ACTIVATION: "Ativando",
  AWAITING_ACCOUNT_ACTIVATION: "Esperando a conta",
  AWAITING_DELETION: "Saindo",
};

const EVENTOS: Record<string, string> = {
  PAYMENT_CREATED: "Cobrança criada",
  PAYMENT_UPDATED: "Cobrança alterada",
  PAYMENT_CONFIRMED: "Pagamento confirmado",
  PAYMENT_RECEIVED: "Pagamento recebido",
  PAYMENT_OVERDUE: "Cobrança vencida",
  PAYMENT_DELETED: "Cobrança apagada",
  PAYMENT_REFUNDED: "Pagamento devolvido",
  PAYMENT_REFUND_DENIED: "Devolução negada",
  PAYMENT_CREDIT_CARD_CAPTURE_REFUSED: "Cartão recusado",
  PAYMENT_REPROVED_BY_RISK_ANALYSIS: "Cartão recusado na análise de risco",
  PAYMENT_CHARGEBACK_REQUESTED: "Contestação no cartão",
  PAYMENT_CHARGEBACK_DISPUTE: "Contestação em disputa",
  PAYMENT_AWAITING_CHARGEBACK_REVERSAL: "Contestação revertida",
};

/** O que o Asaas diz da conta. Fora do ar, a página mostra o resto e explica. */
async function lerAsaas(): Promise<{ chaves: ChavePix[]; avisos: AvisoNoAsaas[] } | { falha: string }> {
  try {
    const [chaves, avisos] = await Promise.all([listarChavesPix(), listarAvisos()]);
    return { chaves, avisos };
  } catch (e) {
    console.error("Asaas na configuração:", e instanceof Error ? e.message : e);
    return { falha: "O Asaas não respondeu agora, ou recusou a chave. Confira a chave e atualize a página." };
  }
}

/** RF44. O administrador liga o Asaas: a chave Pix da conta e o aviso de pagamento. */
export default async function Pagamentos() {
  await exigirSessao("admin");
  const chave = situacaoDaChave();
  const endereco = enderecoDoAviso();
  const [asaas, recebidos] = await Promise.all([chave === "ok" ? lerAsaas() : null, lerUltimosAvisos()]);
  const aviso = asaas && "avisos" in asaas ? asaas.avisos.find((a) => a.url === endereco) : undefined;
  const semResposta = asaas && "falha" in asaas ? asaas.falha : null;

  return (
    <Pagina titulo="Pagamentos" icone="pix" descricao="O Pix sai pelo Asaas, no sandbox: dá para testar o caminho inteiro, do Pix à inadimplência, sem dinheiro de verdade.">
      <div className="grid items-start gap-8 lg:grid-cols-2">
        <section data-tutorial="conexao" aria-labelledby="titulo-conexao" className="space-y-5 rounded-cartao border border-linha bg-papel p-6">
          <h2 id="titulo-conexao" className="text-2xl font-bold">Conexão com o Asaas</h2>
          {chave !== "ok" ? (
            <Aviso tom="atencao" titulo="Asaas desligado">{SEM_CHAVE[chave]}</Aviso>
          ) : semResposta ? (
            <Aviso tom="perigo" titulo="Sem resposta do Asaas">{semResposta}</Aviso>
          ) : (
            <p className="flex items-center gap-2 font-semibold text-sucesso"><Icone nome="visto" /> Conectado ao sandbox do Asaas.</p>
          )}

          {asaas && "chaves" in asaas && (
            <div className="border-t border-linha pt-5">
              <h3 className="text-lg font-bold">Chave Pix da conta</h3>
              {asaas.chaves.length ? (
                <ul className="mt-2 space-y-1">
                  {asaas.chaves.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-4">
                      <span>{c.type === "EVP" ? "Chave aleatória" : c.type}</span>
                      <span className="font-semibold">{SITUACAO_DA_CHAVE_PIX[c.status] ?? c.status}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="mt-2 space-y-3">
                  <p className="text-grafite">Sem chave Pix, o Asaas não gera o QR Code. A aleatória não expõe CPF, e-mail nem telefone de ninguém.</p>
                  <BotaoDeAcao estilo="principal" icone="pix" rotulo="Criar a chave Pix aleatória" acao={criarChave} />
                </div>
              )}
            </div>
          )}

          {asaas && "avisos" in asaas && (
            <div className="border-t border-linha pt-5">
              <h3 className="text-lg font-bold">Aviso de pagamento</h3>
              <p className="mt-1 text-grafite">
                A cada Pix pago ou vencido, o Asaas avisa o sistema, e a negociação anda sozinha.
              </p>
              {!endereco ? (
                <p className="mt-3">Para ligar, abra esta página na versão publicada do sistema: o Asaas só chama endereços com https.</p>
              ) : (
                <div className="mt-3 space-y-3">
                  <p className="font-semibold">
                    {!aviso ? "Desligado." : aviso.interrupted ? "Parado: o Asaas parou de mandar depois de erros seguidos." : aviso.enabled ? "Ligado." : "Desligado no Asaas."}
                  </p>
                  <p className="text-sm break-all text-grafite">{endereco}</p>
                  <BotaoDeAcao
                    estilo={aviso && aviso.enabled && !aviso.interrupted ? "secundario" : "principal"}
                    icone={aviso?.interrupted ? "ligar" : "visto"}
                    rotulo={!aviso ? "Ligar o aviso" : aviso.interrupted || !aviso.enabled ? "Retomar o aviso" : "Atualizar o aviso"}
                    acao={ligar}
                  />
                  {aviso && aviso.enabled && !aviso.interrupted && (
                    <p className="text-sm text-grafite">Atualize depois de trocar a chave do Asaas: o token do aviso muda junto.</p>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        <section data-tutorial="avisos" aria-labelledby="titulo-recebidos" className="rounded-cartao border border-linha bg-papel p-6">
          <h2 id="titulo-recebidos" className="mb-4 text-2xl font-bold">Últimos avisos recebidos</h2>
          {recebidos.length ? (
            <ul className="divide-y divide-linha border-y border-linha">
              {recebidos.map((r) => (
                <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3">
                  <span>
                    <strong>{EVENTOS[r.evento] ?? r.evento}</strong>
                    {r.resultado && <span className="block text-sm text-grafite">{r.resultado}</span>}
                  </span>
                  <time dateTime={r.recebido_em} className="dinheiro text-sm text-grafite">{dataHoraBr(r.recebido_em)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <Vazio titulo="Nenhum aviso ainda">
              <p>Os avisos aparecem aqui assim que o primeiro Pix for gerado.</p>
            </Vazio>
          )}
        </section>
      </div>
    </Pagina>
  );
}
