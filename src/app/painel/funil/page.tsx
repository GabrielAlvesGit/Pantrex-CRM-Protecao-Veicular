import type { Metadata } from "next";
import Link from "next/link";
import { Pagina } from "@/components/painel/pagina";
import { Aviso, Vazio } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { somarDias } from "@/domain/motor/basico";
import { gruposParaMover, nomeDoVeiculo, pipelinesAtivas } from "@/domain/negociacao";
import { lerPipelines, listarNegociacoes } from "@/infrastructure/supabase/repositorios";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { hojeEmSaoPaulo } from "@/lib/formato";
import { mover } from "../negociacoes/acoes";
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

/** RF31. Uma pipeline por vez, escolhida no alto. */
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
      <nav aria-label="Pipelines" data-tutorial="pipelines" className="mb-5 flex flex-wrap gap-2">
        {ativas.map((p) => (
          <Link
            key={p.id}
            href={`/painel/funil?pipeline=${p.id}`}
            aria-current={p.id === atual.id ? "page" : undefined}
            className="flex min-h-11 items-center rounded-full border border-linha bg-papel px-5 font-semibold hover:border-indigo aria-[current=page]:border-noite aria-[current=page]:bg-noite aria-[current=page]:text-white"
          >
            {p.nome}
          </Link>
        ))}
      </nav>

      {negociacoes.length === 0 && (
        <Aviso className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <span>Ninguém em {atual.nome} ainda. Cada cliente aparece na etapa em que a conversa está.</span>
          <Link href={`/painel/negociacoes/nova?pipeline=${atual.id}`} className="font-semibold text-indigo-forte underline underline-offset-4">
            Cadastrar um cliente aqui
          </Link>
        </Aviso>
      )}

      <Quadro
        key={atual.id}
        etapas={atual.etapas.map(({ id, nome, tipo }) => ({ id, nome, tipo }))}
        pipeline={atual.id}
        grupos={gruposParaMover(pipelines, atual.id)}
        mover={mover}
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
            validaAte: ultima?.valida_ate ?? null,
            situacao: situacaoDe(ultima, hoje),
          };
        })}
      />
    </Pagina>
  );
}
