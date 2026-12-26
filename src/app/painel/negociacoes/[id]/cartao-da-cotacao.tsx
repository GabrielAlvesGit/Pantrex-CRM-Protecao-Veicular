import { EnviarProposta } from "@/components/painel/enviar-proposta";
import { BotaoDeAcao } from "@/components/painel/pagamento";
import { SeloDaCotacao } from "@/components/painel/selo-da-cotacao";
import { BotaoLink } from "@/components/ui/botao";
import { ComIcone } from "@/components/ui/icone";
import { explicarForaDaTabela, foraDaTabelaParaOCliente, nomeDoVeiculo, type Cotacao, type Negociacao } from "@/domain/negociacao";
import { linkDaProposta } from "@/infrastructure/site";
import { dataBr, dataHoraBr, hojeEmSaoPaulo, linkDoWhatsapp, numeroDaCotacao, reais } from "@/lib/formato";
import { encerrarForaDaTabela, marcarEnvio } from "../acoes";

/**
 * Uma cotação gravada. Tudo sai do retrato: nada aqui consulta a tabela de hoje (R26).
 * `emAberto`: a negociação está numa etapa aberta, então a cotação atual sem plano mostra o próximo passo.
 */
export function CartaoDaCotacao({ cotacao: c, negociacao, atual, emAberto }: { cotacao: Cotacao; negociacao: Negociacao; atual?: boolean; emAberto?: boolean }) {
  const { resultado, categoria } = c.retrato;
  const hoje = hojeEmSaoPaulo();
  const vencida = c.valida_ate !== null && c.valida_ate < hoje;

  return (
    <article className={`rounded-cartao border-2 bg-papel p-6 ${atual ? "border-ceu" : "border-linha"}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div>
          <h3 className="dinheiro font-texto text-lg font-semibold">Nº {numeroDaCotacao(c.numero)}</h3>
          <p className="text-sm text-grafite"><ComIcone nome="calendario">Gerada em {dataHoraBr(c.criado_em)}</ComIcone></p>
        </div>
        <SeloDaCotacao status={c.status} validaAte={c.valida_ate} hoje={hoje} />
      </div>

      {resultado.status === "fora_da_tabela" ? (
        <>
          <p className="mt-5">{explicarForaDaTabela(resultado, categoria?.nome ?? null, reais)}</p>
          {atual && emAberto && (
            <section aria-labelledby={`proximo-passo-${c.id}`} className="mt-5 rounded-cartao border border-linha bg-nevoa/60 p-4 md:p-5">
              <h4 id={`proximo-passo-${c.id}`} className="font-texto font-semibold">Próximo passo</h4>
              <p className="mt-1 text-grafite">
                Confira o veículo com o cliente. Se algum dado estava errado, corrija e faça uma nova cotação. Se não houver plano mesmo,
                avise o cliente e encerre a negociação.
              </p>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <BotaoLink icone="editar" href={`/painel/negociacoes/${negociacao.id}/editar`}>Corrigir o veículo</BotaoLink>
                <BotaoLink
                  estilo="secundario"
                  icone="conversa"
                  href={linkDoWhatsapp(
                    negociacao.cliente_celular,
                    foraDaTabelaParaOCliente(
                      resultado,
                      { cliente: negociacao.cliente_nome, vendedor: c.retrato.vendedor.nome, veiculo: nomeDoVeiculo(c.retrato.veiculo) },
                      reais,
                    ),
                  )}
                  target="_blank"
                  rel="noopener"
                >
                  Avisar pelo WhatsApp
                </BotaoLink>
                <BotaoDeAcao estilo="perigo" icone="perdida" rotulo="Encerrar: fora da tabela" acao={encerrarForaDaTabela.bind(null, negociacao.id)} />
              </div>
            </section>
          )}
        </>
      ) : (
        <>
          <ul className="mt-5 divide-y divide-linha border-y border-linha">
            {resultado.planos.map((p) => (
              <li key={p.plano} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3">
                <span>
                  <strong>{p.nome}</strong>
                  {p.selecionado && (
                    <span className="ml-2 rounded-full bg-ceu-claro px-2.5 py-0.5 text-sm font-semibold text-indigo-fundo">Escolhido</span>
                  )}
                  <span className="block text-sm text-grafite">
                    {p.adicionais.filter((a) => a.marcado).map((a) => a.nome).join(", ") || "Sem adicionais"}
                    {p.cupom_pct && `. Cupom de ${p.cupom_pct}%`}
                  </span>
                </span>
                <span className="dinheiro sm:text-right">
                  <strong className="text-lg">{reais(p.mensalidade_final_centavos)}</strong> por mês
                  <span className="block text-sm text-grafite">Adesão {reais(p.adesao_final_centavos)}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="dinheiro mt-3 text-sm text-grafite">
            <ComIcone nome="tabelas">Participação de {reais(resultado.participacao.valor_centavos)}. {c.retrato.tabela.nome}, base {c.retrato.base.nome}.</ComIcone>
          </p>
          <div className="mt-6">
            {vencida ? (
              <div className="flex flex-wrap gap-3">
                <BotaoLink icone="cotacoes" href={`/painel/negociacoes/${negociacao.id}/cotar`}>Cotar de novo</BotaoLink>
                <BotaoLink estilo="secundario" icone="ver" href={linkDaProposta(c.token)} target="_blank">Ver proposta</BotaoLink>
              </div>
            ) : (
              <EnviarProposta
                cotacao={c.id}
                link={linkDaProposta(c.token)}
                celular={negociacao.cliente_celular}
                emDestaque={atual}
                marcarEnvio={marcarEnvio}
                mensagem={mensagemParaOCliente(c, negociacao)}
              />
            )}
          </div>
        </>
      )}
    </article>
  );
}

function mensagemParaOCliente(c: Cotacao, negociacao: Negociacao): string {
  const { resultado, vendedor, veiculo } = c.retrato;
  const escolhido = resultado.status === "ok" ? resultado.planos.find((p) => p.selecionado) : undefined;
  const preco = escolhido ? `: plano ${escolhido.nome} por ${reais(escolhido.mensalidade_final_centavos)} por mês` : "";
  return [
    `Olá, ${negociacao.cliente_nome.split(" ")[0]}! Aqui é ${vendedor.nome}, da Pantrex.`,
    `Sua proposta de proteção para o ${veiculo.modelo} está pronta${preco}.`,
    linkDaProposta(c.token),
    `Ela vale até ${dataBr(c.valida_ate ?? "")}. Qualquer dúvida, me chama aqui.`,
  ].join("\n\n");
}
