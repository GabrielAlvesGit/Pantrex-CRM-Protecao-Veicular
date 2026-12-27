import Link from "next/link";
import { Aviso } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import type { FilaDoRodizio, GrupoDoRodizio } from "@/domain/rodizio";
import { hojeEmSaoPaulo, juntarNomes, plural, quandoNaFrase } from "@/lib/formato";

/**
 * RF55. O rodízio dos vendedores, na página inicial do administrador: em cada grupo de formulários,
 * quem recebe o próximo pedido e quem vem depois. Só mostra: a ordem vem pronta do banco, a mesma
 * que ele usa para escolher. fila null: não carregou agora.
 */
export function Rodizio({ fila }: { fila: FilaDoRodizio | null }) {
  const hoje = hojeEmSaoPaulo();
  return (
    <section data-tutorial="rodizio" aria-labelledby="titulo-rodizio" className="rounded-cartao border border-linha bg-papel p-6">
      <h2 id="titulo-rodizio" className="flex items-center gap-2.5 text-xl font-bold">
        <Icone nome="usuarios" className="size-5 text-indigo-forte" /> Rodízio dos vendedores
      </h2>
      <p className="mt-1 text-grafite">Quem recebe os próximos pedidos dos formulários do site.</p>

      {!fila ? (
        <Aviso tom="atencao" className="mt-4">
          O rodízio não carregou agora. Atualize a página em alguns instantes.
        </Aviso>
      ) : fila.grupos.length === 0 && fila.fixos.length === 0 ? (
        <p className="mt-4 text-grafite">Nenhum formulário ativo agora: nenhum pedido do site está chegando.</p>
      ) : (
        <>
          {fila.grupos.map((g) => (
            <Grupo key={g.base?.id ?? "equipe"} grupo={g} hoje={hoje} />
          ))}
          {fila.grupos.length > 0 && (
            <p className="mt-5 text-sm text-grafite">
              A vez conta os pedidos de todos os formulários: recebe primeiro quem está há mais tempo sem receber.
            </p>
          )}
          {fila.fixos.length > 0 && (
            <div className="mt-5 border-t border-linha pt-4">
              <p className="font-semibold">Fora do rodízio</p>
              <ul className="mt-1 space-y-1 text-sm text-grafite">
                {fila.fixos.map((f) => (
                  <li key={f.endereco}>
                    {f.formulario} vai sempre para {f.vendedor}.
                    {!f.ativo && <strong className="font-semibold text-perigo"> Esse usuário está inativo: os pedidos não entram.</strong>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      <BotaoLink estilo="secundario" icone="formularios" href="/painel/config/formularios" className="mt-6 w-full">
        Ver os formulários
      </BotaoLink>
    </section>
  );
}

function Grupo({ grupo: g, hoje }: { grupo: GrupoDoRodizio; hoje: string }) {
  const titulo = g.base ? `Base ${g.base.nome}` : "Equipe toda";
  return (
    <div className="mt-5 border-t border-linha pt-4 first-of-type:border-t-0 first-of-type:pt-0">
      <h3 className="font-texto font-semibold">{titulo}</h3>
      <p className="text-sm text-grafite">{juntarNomes(g.formularios.map((f) => f.nome))}</p>
      {g.fila.length === 0 ? (
        <Aviso tom="perigo" className="mt-3">
          Nenhum vendedor ativo {g.base ? "nesta base" : "na equipe"}: os pedidos {plural(g.formularios.length, "deste formulário", "destes formulários")} não
          entram. Ative um vendedor em Usuários.
        </Aviso>
      ) : (
        <ol className="mt-3 space-y-3" aria-label={`Ordem do rodízio: ${titulo}`}>
          {g.fila.map((v, i) => (
            <li key={v.id} className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={`dinheiro grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold ${i === 0 ? "bg-sol text-noite" : "bg-ceu-claro text-indigo-forte"}`}
              >
                {i + 1}
              </span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2 font-medium">
                  {v.nome}
                  {i === 0 && <span className="rounded-full bg-sol-claro px-2 py-0.5 text-xs font-semibold text-noite">Recebe o próximo</span>}
                </p>
                <p className="text-sm text-grafite">
                  {v.ultimo_em && v.ultimo_pedido ? (
                    <>
                      Recebeu o{" "}
                      <Link href={`/painel/negociacoes/${v.ultimo_pedido.id}`} className="font-medium text-indigo-forte underline-offset-4 hover:underline">
                        pedido nº {v.ultimo_pedido.numero}
                      </Link>{" "}
                      {quandoNaFrase(v.ultimo_em, hoje)}. {v.recebidos === 1 ? "O primeiro pelo site." : `Já são ${v.recebidos} pelo site.`}
                    </>
                  ) : (
                    "Ainda não recebeu pedido pelo site."
                  )}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
