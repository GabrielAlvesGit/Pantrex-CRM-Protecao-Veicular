import Link from "next/link";
import { NovoAtendimento } from "@/components/atendimento/novo-atendimento";
import { SeloDaSituacao, SeloDeEspera } from "@/components/atendimento/selo";
import { Aviso } from "@/components/ui/aviso";
import { Icone } from "@/components/ui/icone";
import { MOTIVOS, podeEscrever, type AtendimentoDaEquipe, type Motivo } from "@/domain/atendimento";
import { primeiroNome } from "@/domain/conversa";
import { quandoNaFrase } from "@/lib/formato";
import { abrirComoEquipe } from "../../atendimentos/acoes";

/**
 * RF46. As conversas deste pedido com o cliente, e a mensagem nova pela negociação. Sem área do
 * cliente, não há por onde ele ler: a seção explica como ele cria o acesso. RF51: pela proposta, a
 * área só nasce com o e-mail anotado no pedido, e só com esse e-mail.
 */
export function AtendimentosDaNegociacao({ negociacao, cliente, temConta, temEmail, lista }: {
  negociacao: string;
  cliente: string;
  temConta: boolean;
  /** O consultor anotou o e-mail do cliente na negociação */
  temEmail: boolean;
  /** Null: a leitura falhou */
  lista: AtendimentoDaEquipe[] | null;
}) {
  const primeiro = primeiroNome(cliente);
  const abertos: Partial<Record<Motivo, { numero: number; titulo: string }>> = {};
  for (const a of lista ?? []) if (podeEscrever(a.situacao)) abertos[a.motivo] ??= { numero: a.numero, titulo: a.titulo };

  return (
    <section data-tutorial="conversas" aria-labelledby="titulo-atendimentos" className="rounded-cartao border border-linha bg-papel">
      <div className="p-5 md:p-6">
        <h2 id="titulo-atendimentos" className="text-2xl font-bold">
          Conversas com {primeiro}
        </h2>
        <p className="mt-1 text-grafite">
          {temConta
            ? `${primeiro} lê e responde pela área do cliente. Tudo fica registrado aqui e no histórico.`
            : `${primeiro} ainda não tem área do cliente. Quando criar o acesso, pela proposta ou pela conversa do site, vocês conversam por aqui.`}
        </p>
        {!temConta && !temEmail && (
          <p className="mt-2 text-sm text-grafite">
            Anote o e-mail de {primeiro} em Editar dados: sem ele, a proposta não cria a área do cliente, e {primeiro} só paga
            pelo Pix que você gerar aqui.
          </p>
        )}
      </div>

      {lista === null ? (
        <Aviso tom="perigo" className="mx-5 mb-5 md:mx-6">
          <p>As conversas não carregaram agora. Atualize a página em alguns instantes.</p>
        </Aviso>
      ) : (
        lista.length > 0 && (
          <ul className="divide-y divide-linha border-t border-linha">
            {lista.map((a) => (
              <li key={a.numero}>
                <Link
                  href={`/painel/atendimentos/${a.numero}`}
                  className="grid gap-x-6 gap-y-2 px-5 py-4 hover:bg-nevoa sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center md:px-6"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold wrap-anywhere">{a.titulo}</span>
                    <span className="block text-sm text-grafite">
                      {MOTIVOS[a.motivo]}. Nº {a.numero}, última mensagem {quandoNaFrase(a.ultima_mensagem_em)}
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
        )
      )}

      {temConta && (
        <details className="group border-t border-linha px-5 py-4 md:px-6">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-linha bg-papel px-5 font-semibold hover:border-indigo hover:text-indigo-forte [&::-webkit-details-marker]:hidden">
            <Icone nome="conversa" />
            <span className="group-open:hidden">Mandar mensagem para {primeiro}</span>
            <span className="hidden group-open:inline">Fechar a mensagem</span>
          </summary>
          <div className="mt-5 max-w-2xl">
            <NovoAtendimento
              acao={abrirComoEquipe.bind(null, negociacao)}
              abertos={abertos}
              enviarPara={`Enviar para ${primeiro}`}
            />
          </div>
        </details>
      )}
    </section>
  );
}
