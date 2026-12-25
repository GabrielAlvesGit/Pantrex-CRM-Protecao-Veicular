import type { Metadata } from "next";
import { Pagina } from "@/components/painel/pagina";
import { Vazio } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { seloDoPagamento } from "@/domain/cobranca";
import { somarDias } from "@/domain/motor/basico";
import { gruposParaMover, nomeDoVeiculo, pipelinesAtivas } from "@/domain/negociacao";
import { canalDoPedido } from "@/domain/origem";
import { lerPipelines, listarNegociacoes } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { hojeEmSaoPaulo } from "@/lib/formato";
import { mover } from "../negociacoes/acoes";
import { cobrar, prepararPix } from "../negociacoes/pix";
import { Quadro, type Situacao } from "./quadro";

export const metadata: Metadata = { title: "Funil" };

const ENCERRADAS = 50;

const AVISAR_ANTES = 2;

function situacaoDe(cotacao: { status: string; valida_ate: string | null } | undefined, hoje: string): Situacao {
  if (!cotacao) return "sem_cotacao";
  if (cotacao.status === "fora_da_tabela" || !cotacao.valida_ate) return "fora";
  if (cotacao.valida_ate < hoje) return "vencida";
  return cotacao.valida_ate <= somarDias(hoje, AVISAR_ANTES) ? "vencendo" : "valendo";
}

/** RF31. Uma pipeline por vez, escolhida na lista do alto, junto dos filtros. */
export default async function Funil({ searchParams }: PageProps<"/painel/funil">) {
  const perfil = await exigirSessao();
  const [pipelines, { pipeline: pedida }] = await Promise.all([lerPipelines(), searchParams]);
  const ativas = pipelinesAtivas(pipelines);
  const atual = ativas.find((p) => p.id === pedida) ?? ativas[0];

  if (!atual) {
    return (
      <Pagina titulo="Funil" icone="funil">
        <Vazio titulo="Nenhuma pipeline ativa">
          <p>As negociações aparecem aqui, separadas por pipeline. Peça ao administrador para criar ou reativar uma.</p>
          {perfil.papel === "admin" && <BotaoLink href="/painel/config/pipelines">Ver as pipelines</BotaoLink>}
        </Vazio>
      </Pagina>
    );
  }

  // As abertas vêm todas; das encerradas, só as mais recentes de cada etapa
  const encerradas = atual.etapas.filter((e) => e.tipo !== "aberta");
  const [abertas, ...dasEncerradas] = await Promise.all([
    listarNegociacoes(atual.etapas.filter((e) => e.tipo === "aberta").map((e) => e.id), 500),
    ...encerradas.map((e) => listarNegociacoes([e.id], ENCERRADAS)),
  ]);
  const negociacoes = [...abertas, ...dasEncerradas.flat()];
  const hoje = hojeEmSaoPaulo();
  const cortadas = encerradas.filter((_, i) => dasEncerradas[i]?.length === ENCERRADAS).map((e) => e.nome);

  return (
    <Pagina
      cheia
      titulo="Funil"
      icone="funil"
      descricao={
        cortadas.length
          ? `${cortadas.join(" e ")} mostram as ${ENCERRADAS} mais recentes.`
          : "Arraste o cartão para a etapa certa ou use o botão Mover."
      }
    >
      <Quadro
        key={atual.id}
        etapas={atual.etapas.map(({ id, nome, tipo }) => ({ id, nome, tipo }))}
        pipeline={atual.id}
        pipelines={ativas.map(({ id, nome }) => ({ id, nome }))}
        grupos={gruposParaMover(pipelines, atual.id)}
        mover={mover}
        pix={{ preparar: prepararPix, cobrar }}
        cartoes={negociacoes.map((n) => {
          const ultima = n.cotacoes[0];
          return {
            id: n.id,
            etapa: n.etapa_id,
            tipo: n.tipo,
            cliente: n.cliente_nome,
            placa: n.placa ?? "",
            veiculo: nomeDoVeiculo(n),
            vendedor: perfil.papel === "admin" ? (n.vendedor?.nome ?? null) : null,
            mensalidade: ultima?.mensalidade_centavos ?? null,
            plano: ultima?.plano_nome ?? null,
            validaAte: ultima?.valida_ate ?? null,
            situacao: situacaoDe(ultima, hoje),
            origem: { canal: canalDoPedido(n), fonte: n.origem?.fonte ?? null, campanha: n.origem?.campanha ?? null },
            // RF45: o caso de inadimplência mostra as mensalidades que entraram nele; a venda, o Pix e as vencidas dela
            caso: n.venda_id !== null,
            pagamento: seloDoPagamento(n.venda_id ? n.atrasadas : n.pix, hoje),
          };
        })}
      />
    </Pagina>
  );
}
