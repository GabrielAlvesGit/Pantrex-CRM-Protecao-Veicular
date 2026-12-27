import type { Metadata } from "next";
import Link from "next/link";
import { SeloDaSituacao, SeloDeEspera } from "@/components/atendimento/selo";
import { Chip } from "@/components/painel/chip";
import { Pagina } from "@/components/painel/pagina";
import { AtualizarSozinho } from "@/components/painel/pagamento";
import { Aviso, Vazio } from "@/components/ui/aviso";
import { Icone } from "@/components/ui/icone";
import { MOTIVOS, type AtendimentoDaEquipe, type Lado } from "@/domain/atendimento";
import { atendimentosDaEquipe } from "@/infrastructure/supabase/atendimentos";
import { listarPerfis } from "@/infrastructure/supabase/cadastros";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { hojeEmSaoPaulo, plural, quandoNaFrase } from "@/lib/formato";

export const metadata: Metadata = { title: "Atendimentos" };

const FILTROS = { em_analise: "Em análise", resolvido: "Resolvidos", concluido: "Concluídos", todos: "Todos" } as const;
type Filtro = keyof typeof FILTROS;
const ehFiltro = (v: string): v is Filtro => Object.hasOwn(FILTROS, v);
const um = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const VAZIO: Record<Filtro, [titulo: string, texto: string]> = {
  em_analise: [
    "Nenhum atendimento em análise",
    "Quando um cliente escrever pela área dele, a conversa aparece aqui. Para chamar um cliente, abra a negociação dele e toque em Mandar mensagem.",
  ],
  resolvido: ["Nenhum atendimento resolvido", "Resolvido é quando a equipe já respondeu e espera o cliente. Se ele escrever de novo, volta para análise."],
  concluido: ["Nenhum atendimento concluído", "Concluído é o fim da conversa: o resumo fica no histórico da negociação."],
  todos: [
    "Nenhum atendimento ainda",
    "Quando um cliente escrever pela área dele, a conversa aparece aqui. Para chamar um cliente, abra a negociação dele e toque em Mandar mensagem.",
  ],
};

/** Quem escreveu por último, no começo da frase */
const ULTIMA: Record<Lado, string> = { cliente: "Cliente escreveu", equipe: "Equipe respondeu", sistema: "Aviso automático" };

/**
 * RF46. As conversas dos clientes com a equipe, pela área do cliente. Quem espera resposta vem
 * primeiro. O vendedor vê as das negociações dele; o administrador vê todas e filtra por vendedor.
 */
export default async function Atendimentos({ searchParams }: PageProps<"/painel/atendimentos">) {
  const perfil = await exigirSessao();
  const admin = perfil.papel === "admin";
  const parametros = await searchParams;
  const situacao = um(parametros.situacao);
  const filtro: Filtro = ehFiltro(situacao) ? situacao : "em_analise";
  const vendedor = admin && UUID.test(um(parametros.vendedor)) ? um(parametros.vendedor) : undefined;
  const ir = (f: Filtro, v?: string) => `/painel/atendimentos?situacao=${f}${v ? `&vendedor=${v}` : ""}`;

  let lista: AtendimentoDaEquipe[] | null = null;
  let vendedores: { id: string; nome: string }[] = [];
  try {
    [lista, vendedores] = await Promise.all([
      atendimentosDaEquipe({ ...(filtro !== "todos" && { situacao: filtro }), ...(vendedor && { vendedor }) }),
      admin ? listarPerfis().then((perfis) => perfis.map(({ id, nome }) => ({ id, nome }))) : [],
    ]);
  } catch (e) {
    console.error("Atendimentos da equipe:", e instanceof Error ? e.message : e);
  }
  const hoje = hojeEmSaoPaulo();
  const esperando = lista?.filter((a) => a.espera).length ?? 0;
  const [vazio, explicacao] = VAZIO[filtro];

  return (
    <Pagina icone="atendimento" titulo="Atendimentos" descricao="As conversas dos clientes com a equipe, pela área do cliente. Quem espera resposta vem primeiro.">
      <nav data-tutorial="filtros" aria-label="Filtros" className="mb-8 flex flex-col gap-3">
        <ul aria-label="Situação" className="flex flex-wrap gap-2">
          {(Object.keys(FILTROS) as Filtro[]).map((f) => (
            <li key={f}>
              <Chip href={ir(f, vendedor)} atual={f === filtro}>
                {FILTROS[f]}
              </Chip>
            </li>
          ))}
        </ul>
        {admin && vendedores.length > 1 && (
          <ul aria-label="Vendedor" className="flex flex-wrap gap-2">
            <li>
              <Chip href={ir(filtro)} atual={!vendedor}>
                Toda a equipe
              </Chip>
            </li>
            {vendedores.map((v) => (
              <li key={v.id}>
                <Chip href={ir(filtro, v.id)} atual={v.id === vendedor}>
                  {v.nome}
                </Chip>
              </li>
            ))}
          </ul>
        )}
      </nav>

      {lista === null ? (
        <Aviso tom="perigo" titulo="Os atendimentos não carregaram agora.">
          <p>Atualize a página em alguns instantes. Nenhuma mensagem se perdeu.</p>
        </Aviso>
      ) : lista.length === 0 ? (
        <Vazio titulo={vazio}>
          <p>{explicacao}</p>
        </Vazio>
      ) : (
        <>
          {esperando > 0 && (
            <p className="mb-4 font-semibold">
              {esperando} {plural(esperando, "atendimento espera", "atendimentos esperam")} resposta da equipe.
            </p>
          )}
          <ul data-tutorial="lista" className="divide-y divide-linha overflow-clip rounded-cartao border border-linha bg-papel">
            {lista.map((a) => (
              <li key={a.numero}>
                <Link
                  href={`/painel/atendimentos/${a.numero}`}
                  className="grid gap-x-6 gap-y-2 px-5 py-4 hover:bg-nevoa sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                >
                  <span className="min-w-0 space-y-1">
                    <span className="block font-semibold wrap-anywhere">{a.titulo}</span>
                    <span className="block text-sm text-grafite wrap-anywhere">
                      {a.cliente}, pedido nº {a.pedido}. {MOTIVOS[a.motivo]}
                      {admin ? `. Com ${a.vendedor}` : ""}
                    </span>
                    <span className="block text-sm text-grafite">
                      {ULTIMA[a.ultima_de]} {quandoNaFrase(a.ultima_mensagem_em, hoje)}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2 sm:justify-end">
                    {a.espera && <SeloDeEspera />}
                    <SeloDaSituacao situacao={a.situacao} />
                    <Icone nome="seguir" className="size-5 text-indigo-forte max-sm:hidden" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {lista.length >= 300 && <p className="mt-3 text-sm text-grafite">Mostrando os 300 mais recentes. Use os filtros para achar os outros.</p>}
        </>
      )}
      <AtualizarSozinho />
    </Pagina>
  );
}
