import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Mensagens } from "@/components/atendimento/mensagens";
import { AtualizarAConversa, Responder } from "@/components/atendimento/responder";
import { SeloDaSituacao, SeloDeEspera } from "@/components/atendimento/selo";
import { Pagina } from "@/components/painel/pagina";
import { Aviso } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { ComIcone, type NomeDoIcone } from "@/components/ui/icone";
import { esperaAEquipe, MOTIVOS, podeEscrever, vistoPeloCliente, type Conversa, type Lado } from "@/domain/atendimento";
import { primeiroNome } from "@/domain/conversa";
import { atendimentoDaEquipe } from "@/infrastructure/supabase/atendimentos";
import { exigirSessao } from "@/infrastructure/supabase/sessao";
import { hojeEmSaoPaulo, quandoNaFrase } from "@/lib/formato";
import { mudarComoEquipe, responderComoEquipe } from "../acoes";
import { MudarSituacao } from "./situacao";

export const metadata: Metadata = { title: "Atendimento" };

const ABERTO_POR: Record<Lado, string> = { cliente: "Aberto pelo cliente", equipe: "Aberto pela equipe", sistema: "Aberto pelo sistema" };

/**
 * RF46. A conversa de um atendimento no painel: a resposta, a situação e o pedido ao lado. Enquanto
 * está aberta, a página confere sozinha a cada 3 segundos. O vendedor só abre os das negociações dele.
 */
export default async function AtendimentoDaEquipe({ params }: PageProps<"/painel/atendimentos/[numero]">) {
  const perfil = await exigirSessao();
  const { numero: texto } = await params;
  if (!/^\d{1,15}$/.test(texto)) notFound();
  const numero = Number(texto);

  let conversa: Conversa | null;
  try {
    conversa = await atendimentoDaEquipe(numero);
  } catch (e) {
    console.error("Atendimento no painel:", e instanceof Error ? e.message : e);
    return (
      <Pagina icone="atendimento" titulo={`Atendimento nº ${numero}`}>
        <Aviso tom="perigo" titulo="A conversa não carregou agora.">
          <p>Atualize a página em alguns instantes. Nenhuma mensagem se perdeu.</p>
        </Aviso>
      </Pagina>
    );
  }
  if (!conversa) notFound();
  const { atendimento: a, mensagens } = conversa;
  const aberto = podeEscrever(a.situacao);
  const cliente = primeiroNome(a.cliente);
  const hoje = hojeEmSaoPaulo();
  const negociacao = `/painel/negociacoes/${a.negociacao_id}`;

  const sobre: [NomeDoIcone, string][] = [
    ["cliente", a.cliente],
    ["funil", `Pedido nº ${a.pedido}`],
    ["conversa", MOTIVOS[a.motivo]],
    ["calendario", `${ABERTO_POR[a.aberto_por]} ${quandoNaFrase(a.criado_em, hoje)}`],
    ...(perfil.papel === "admin" ? ([["usuarios", `Vendedor: ${a.vendedor}`]] as [NomeDoIcone, string][]) : []),
  ];

  return (
    <Pagina
      icone="atendimento"
      titulo={a.titulo}
      descricao={`Atendimento nº ${a.numero}, com ${a.cliente}.`}
      acoes={aberto && <MudarSituacao situacao={a.situacao} cliente={cliente} mudar={mudarComoEquipe.bind(null, a.numero, mensagens.at(-1)?.id ?? null)} />}
    >
      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <section data-tutorial="conversa" aria-label="Conversa" className="overflow-hidden rounded-cartao border border-linha bg-papel">
          <div className="flex flex-wrap items-center gap-2 border-b border-linha px-5 py-3">
            <SeloDaSituacao situacao={a.situacao} />
            {esperaAEquipe(a) && <SeloDeEspera />}
            {vistoPeloCliente(a) && a.lido_pelo_cliente_em && (
              <span className="text-sm text-grafite">
                <ComIcone nome="visto">
                  {cliente} viu {quandoNaFrase(a.lido_pelo_cliente_em, hoje)}
                </ComIcone>
              </span>
            )}
          </div>
          {a.situacao === "resolvido" && (
            <Aviso tom="sucesso" className="mx-4 mt-4 md:mx-6">
              <p>Marcado como resolvido. Se {cliente} escrever de novo, o atendimento volta para análise.</p>
            </Aviso>
          )}
          <Mensagens mensagens={mensagens} meuLado="equipe" cliente={cliente} hoje={hoje} />
          {aberto ? (
            <Responder
              enviar={responderComoEquipe.bind(null, a.numero)}
              rotulo={`Responder a ${cliente}`}
              ajuda={`${cliente} vê a resposta na área do cliente, com o aviso de resposta nova.`}
            />
          ) : (
            <div className="space-y-2 border-t border-linha bg-nevoa px-5 py-4">
              <p className="font-semibold">
                Concluído{a.concluido_em ? ` ${quandoNaFrase(a.concluido_em, hoje)}` : ""}
                {a.concluido_por ? ` por ${a.concluido_por}` : ""}
              </p>
              {a.resumo && <p className="whitespace-pre-wrap wrap-break-word">{a.resumo}</p>}
            </div>
          )}
        </section>

        <aside className="space-y-6">
          <section data-tutorial="sobre" aria-labelledby="titulo-sobre" className="rounded-cartao border border-linha bg-papel p-5">
            <h2 id="titulo-sobre" className="mb-3 text-xl font-bold">
              Sobre o atendimento
            </h2>
            <ul className="space-y-2.5">
              {sobre.map(([icone, texto]) => (
                <li key={icone} className="wrap-anywhere">
                  <ComIcone nome={icone}>{texto}</ComIcone>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex flex-col gap-2 border-t border-linha pt-4">
              <BotaoLink estilo="secundario" icone="seguir" href={negociacao}>
                Abrir a negociação
              </BotaoLink>
              <BotaoLink estilo="discreto" icone="voltar" href="/painel/atendimentos">
                Todos os atendimentos
              </BotaoLink>
            </div>
          </section>
        </aside>
      </div>
      {aberto && <AtualizarAConversa />}
    </Pagina>
  );
}
