import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MoverEtapa } from "@/components/painel/mover-etapa";
import { Pagina } from "@/components/painel/pagina";
import { Aviso, Vazio } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { ComIcone, Icone, type NomeDoIcone } from "@/components/ui/icone";
import { contarAtendimento, lerAtendimentoDoHistorico } from "@/domain/atendimento";
import { contarPagamento, lerPagamentoDoHistorico } from "@/domain/cobranca";
import { contarDados, contarVeiculo, lerDadosDoHistorico, lerVeiculoDoHistorico } from "@/domain/conta";
import { acharEtapa, gruposParaMover, podeCotar, TIPOS_DE_VEICULO } from "@/domain/negociacao";
import { atendimentosDaEquipe } from "@/infrastructure/supabase/atendimentos";
import { lerAssinatura, lerCasosDaVenda, lerCobrancas, lerVendaDoCaso } from "@/infrastructure/supabase/cobrancas";
import { temPedidoDeOutroConsultor } from "@/infrastructure/supabase/conta";
import { lerCotacoesDaNegociacao, lerEventos, lerNegociacao, lerPipelines, type Evento } from "@/infrastructure/supabase/repositorios";
import { exigirSessao, type Perfil } from "@/infrastructure/supabase/sessao";
import { celularBr, dataBr, dataHoraBr, ESTADOS, hojeEmSaoPaulo, linkDoWhatsapp, numeroDaCotacao, reais } from "@/lib/formato";
import { mover } from "../acoes";
import { linkDeNovaSenha } from "../conta";
import { cobrar, prepararPix } from "../pix";
import { AreaDoCliente } from "./area-do-cliente";
import { AtendimentosDaNegociacao } from "./atendimentos";
import { CartaoDaCotacao } from "./cartao-da-cotacao";
import { DeOndeVeio } from "./de-onde-veio";
import { MensalidadesDoCaso, PagamentoDaVenda } from "./pagamento";

export const metadata: Metadata = { title: "Negociação" };

export default async function DetalheDaNegociacao({ params, searchParams }: PageProps<"/painel/negociacoes/[id]">) {
  const perfil = await exigirSessao();
  const { id } = await params;
  const negociacao = await lerNegociacao(id);
  if (!negociacao) notFound();
  // RF45: o caso de inadimplência nasce de uma venda e não tem cotação
  const caso = negociacao.venda_id;
  const [cotacoes, eventos, pipelines, { gerada }, cobrancas, assinatura, casos, vendaDoCaso, soPeloAdministrador, atendimentos] = await Promise.all([
    caso ? [] : lerCotacoesDaNegociacao(id),
    lerEventos(id),
    lerPipelines(),
    searchParams,
    lerCobrancas(id),
    caso ? null : lerAssinatura(id),
    caso ? [] : lerCasosDaVenda(id),
    caso ? lerVendaDoCaso(caso) : null,
    negociacao.conta_id && !caso ? linkSoPeloAdministrador(perfil, negociacao.conta_id) : false,
    // RF46: as conversas com o cliente. Se a leitura falhar, o resto da negociação abre do mesmo jeito
    caso
      ? []
      : atendimentosDaEquipe({ negociacao: id }).catch((e: unknown) => {
          console.error("Atendimentos da negociação:", e instanceof Error ? e.message : e);
          return null;
        }),
  ]);

  const nova = cotacoes.find((c) => String(c.numero) === gerada);
  const [ultima, ...anteriores] = cotacoes;
  const onde = acharEtapa(pipelines, negociacao.etapa_id);
  const cotavel = podeCotar(negociacao);
  const editar = `/painel/negociacoes/${id}/editar`;
  const pagamento = (
    <PagamentoDaVenda negociacao={negociacao} cobrancas={cobrancas} assinatura={assinatura} casos={casos} cotacoes={cotacoes} perfil={perfil} />
  );
  const dadosDoVeiculo = [
    ...(cotavel
      ? ([
          [negociacao.tipo, TIPOS_DE_VEICULO[negociacao.tipo], `${negociacao.marca} ${negociacao.modelo}`],
          ["calendario", "Ano", negociacao.ano_modelo ?? "Não informado"],
          ["valor", "Valor FIPE", reais(negociacao.valor_fipe_centavos)],
        ] as const)
      : []),
    ["placa", "Placa", negociacao.placa ?? "Não informada"],
    ["regionais", "Estado", negociacao.uf ? ESTADOS[negociacao.uf] : "Não informado"],
  ] as const;

  return (
    <Pagina
      titulo={negociacao.cliente_nome}
      icone="cliente"
      descricao={
        <span className="flex flex-wrap gap-x-5 gap-y-1">
          <a
            href={linkDoWhatsapp(negociacao.cliente_celular)}
            target="_blank"
            rel="noreferrer"
            className="dinheiro font-semibold whitespace-nowrap text-indigo-forte underline underline-offset-4"
          >
            <ComIcone nome="telefone">{celularBr(negociacao.cliente_celular)}</ComIcone>
          </a>
          {negociacao.cliente_email && <ComIcone nome="email" className="break-all">{negociacao.cliente_email}</ComIcone>}
          {perfil.papel === "admin" && negociacao.vendedor && <ComIcone nome="usuarios">Vendedor: {negociacao.vendedor.nome}</ComIcone>}
          {onde && <ComIcone nome="funil">{onde.pipeline.nome}, pedido {negociacao.numero}</ComIcone>}
        </span>
      }
      acoes={
        <MoverEtapa
          negociacao={negociacao.id}
          cliente={negociacao.cliente_nome}
          etapa={negociacao.etapa_id}
          pipeline={negociacao.pipeline_id}
          grupos={gruposParaMover(pipelines, negociacao.pipeline_id)}
          mover={mover}
          pix={{ preparar: prepararPix, cobrar }}
        />
      }
    >
      {onde?.etapa.tipo === "perdida" && <Aviso tom="perigo" titulo={onde.etapa.nome} className="mb-8">{negociacao.motivo_perda}</Aviso>}
      {onde?.pipeline.arquivada && (
        <Aviso tom="atencao" className="mb-8">A pipeline {onde.pipeline.nome} foi arquivada. Leve esta negociação para outra pela lista de etapas.</Aviso>
      )}
      {nova && (
        <Aviso tom="sucesso" titulo={`Cotação ${numeroDaCotacao(nova.numero)} gerada`} className="mb-8">
          {nova.status !== "ok"
            ? "O contato ficou registrado, com o motivo de não haver plano."
            : nova.valida_ate && nova.valida_ate < hojeEmSaoPaulo()
              ? `Pela data escolhida, ela venceu em ${dataBr(nova.valida_ate)}. Para mandar ao cliente, cote com a data de hoje.`
              : "Agora é só mandar a proposta para o cliente."}
        </Aviso>
      )}

      <div className="grid items-start gap-12 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-12">
          {caso ? (
            <MensalidadesDoCaso
              caso={negociacao}
              cobrancas={cobrancas}
              venda={{
                id: caso,
                numero: vendaDoCaso?.numero ?? null,
                conta_id: vendaDoCaso?.conta_id ?? null,
                proposta: vendaDoCaso?.proposta ?? null,
              }}
              perfil={perfil}
            />
          ) : (
            <>
              {/* O pagamento vem antes da cotação quando já existe; sem ele, depois dela, para gerar o primeiro Pix */}
              {cobrancas.length > 0 && pagamento}
              <section data-tutorial="cotacao" aria-labelledby="titulo-cotacao">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h2 id="titulo-cotacao" className="text-2xl font-bold">Cotação atual</h2>
                  {ultima && cotavel && <BotaoLink estilo="secundario" icone="mais" href={`/painel/negociacoes/${id}/cotar`}>Nova cotação</BotaoLink>}
                </div>
                {ultima ? (
                  <CartaoDaCotacao
                    cotacao={ultima}
                    negociacao={negociacao}
                    atual
                    emAberto={onde?.etapa.tipo === "aberta" && !onde.pipeline.arquivada}
                  />
                ) : !cotavel ? (
                  <Vazio titulo="Falta o veículo para cotar">
                    <p>O contato já está salvo. Com o veículo e o estado, os preços aparecem na hora.</p>
                    <BotaoLink estilo="destaque" icone="editar" href={editar}>Completar o veículo</BotaoLink>
                  </Vazio>
                ) : (
                  <Vazio titulo="Ainda sem cotação">
                    <p>O contato já está salvo. Falta mostrar os preços para o cliente.</p>
                    <BotaoLink estilo="destaque" icone="valor" href={`/painel/negociacoes/${id}/cotar`}>Ver os preços</BotaoLink>
                  </Vazio>
                )}
              </section>
              {cobrancas.length === 0 && ultima?.status === "ok" && pagamento}
            </>
          )}

          {!caso && (
            <AtendimentosDaNegociacao
              negociacao={id}
              cliente={negociacao.cliente_nome}
              temConta={negociacao.conta_id !== null}
              temEmail={negociacao.cliente_email !== null}
              lista={atendimentos}
            />
          )}

          {anteriores.length > 0 && (
            <section aria-labelledby="titulo-anteriores">
              <h2 id="titulo-anteriores" className="mb-4 text-2xl font-bold">Cotações anteriores</h2>
              <div className="space-y-4">
                {anteriores.map((c) => <CartaoDaCotacao key={c.id} cotacao={c} negociacao={negociacao} />)}
              </div>
            </section>
          )}
        </div>

        <aside className="space-y-6">
          <section aria-labelledby="titulo-veiculo" className="rounded-cartao border border-linha bg-papel p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="titulo-veiculo" className="text-xl font-bold">Veículo</h2>
              <BotaoLink estilo="discreto" icone="editar" href={editar}>Editar dados</BotaoLink>
            </div>
            {!cotavel && <p className="mb-3 text-grafite">Sem veículo ainda.</p>}
            <dl className="divide-y divide-linha border-t border-linha">
              {dadosDoVeiculo.map(([icone, nome, valor]) => (
                <div key={nome} className="flex justify-between gap-6 py-2.5">
                  <dt className="shrink-0 text-grafite"><ComIcone nome={icone}>{nome}</ComIcone></dt>
                  <dd className="dinheiro text-right font-medium">{valor}</dd>
                </div>
              ))}
            </dl>
          </section>

          {negociacao.conta_id && !caso && (
            <AreaDoCliente
              negociacao={negociacao.id}
              cliente={negociacao.cliente_nome}
              celular={negociacao.cliente_celular}
              soPeloAdministrador={soPeloAdministrador}
              gerar={linkDeNovaSenha}
            />
          )}

          <DeOndeVeio
            negociacao={negociacao}
            venda={caso ? { id: caso, numero: vendaDoCaso?.numero ?? null } : null}
            // O nome do formulário como era quando o pedido chegou, guardado no evento: renomear depois não muda a origem
            formulario={negociacao.formulario_id ? (eventos.find((e) => e.tipo === "criada")?.detalhe ?? null) : null}
          />

          <section data-tutorial="historico" aria-labelledby="titulo-historico" className="rounded-cartao border border-linha bg-papel p-5">
            <h2 id="titulo-historico" className="mb-3 text-xl font-bold">Histórico</h2>
            <ol className="ml-3.5 space-y-5 border-l-2 border-linha pl-5">
              {eventos.map((e) => (
                // O e-mail que o cliente trocou na área (RF58) pode ser maior que a coluna
                <li key={e.id} className="relative wrap-anywhere">
                  <span className="absolute -top-0.5 -left-[35px] grid size-7 place-items-center rounded-full border border-linha bg-papel text-indigo-forte">
                    <Icone nome={ICONE_DO_EVENTO[e.tipo]} className="size-4" />
                  </span>
                  {contar(e)}
                  <time dateTime={e.criado_em} className="block text-sm text-grafite">{dataHoraBr(e.criado_em)}</time>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </Pagina>
  );
}

/**
 * RF47. Se o link de nova senha desta conta sai só pelo administrador (a conta tem pedido de outro
 * consultor). Se a leitura falhar, a tela mostra o botão: a ação confere de novo e é ela que barra.
 */
async function linkSoPeloAdministrador(perfil: Perfil, conta: string): Promise<boolean> {
  if (perfil.papel === "admin") return false;
  try {
    return await temPedidoDeOutroConsultor(conta, perfil.id);
  } catch (e) {
    console.error("Pedidos da conta:", e instanceof Error ? e.message : e);
    return false;
  }
}

const ICONE_DO_EVENTO: Record<Evento["tipo"], NomeDoIcone> = {
  criada: "cliente",
  editada: "editar",
  cotacao: "cotacoes",
  envio: "enviadas",
  visualizacao: "ver",
  etapa: "funil",
  pipeline: "mover",
  pagamento: "pix",
  conta: "senha",
  atendimento: "atendimento",
};

function contar(e: Evento): string {
  const numero = e.cotacao ? ` ${numeroDaCotacao(e.cotacao.numero)}` : "";
  switch (e.tipo) {
    case "criada":
      // Com detalhe, o cliente chegou sozinho, pelo formulário com esse nome
      return e.detalhe ? `Chegou pelo formulário ${e.detalhe}` : "Contato cadastrado";
    case "editada": {
      // RF47 (26/12): o cliente corrigiu ou informou o veículo pela área do cliente. RF58: mudou os
      // próprios dados por lá. A edição pelo painel não tem detalhe
      const veiculo = lerVeiculoDoHistorico(e.detalhe);
      if (veiculo) return contarVeiculo(veiculo);
      const dados = lerDadosDoHistorico(e.detalhe);
      return dados ? contarDados(dados) : "Dados alterados";
    }
    case "cotacao":
      // RF41: a conversa do site cota sozinha, sem plano escolhido. RF47: a área do cliente, depois da correção do veículo
      if (e.detalhe === "site") return `Cotação${numero} gerada pela conversa do site`;
      return e.detalhe === "area" ? `Cotação${numero} gerada pela área do cliente` : `Cotação${numero} gerada`;
    case "envio":
      return e.detalhe === "whatsapp" ? `Proposta${numero} enviada pelo WhatsApp` : `Link da proposta${numero} copiado`;
    case "visualizacao":
      return `Proposta${numero} aberta pelo link`;
    case "etapa": {
      const [etapa = "", ...motivo] = (e.detalhe ?? "").split(": ");
      return `Movida para ${etapa}${motivo.length ? `. Motivo: ${motivo.join(": ")}` : ""}`;
    }
    case "pipeline": {
      // "Vendas: Reunião: Agendada", com o motivo no fim se a etapa for perdida
      const [de = "", para = "", etapa = "", ...motivo] = (e.detalhe ?? "").split(": ");
      return `Levada de ${de} para ${para}, ${etapa}${motivo.length ? `. Motivo: ${motivo.join(": ")}` : ""}`;
    }
    case "pagamento": {
      // RF44 e RF45: um JSON pequeno, gravado pelo banco. Sem autor, quem gerou o Pix foi o cliente
      const p = lerPagamentoDoHistorico(e.detalhe);
      return p ? contarPagamento(p, e.autor_id !== null, reais, dataBr) : "Pagamento atualizado";
    }
    case "conta":
      // RF47: o link de nova senha. RF51: a área criada pelo cliente na proposta. RF58: a senha trocada por ele
      if (e.detalhe === "nova_senha") return "Link de nova senha gerado para a área do cliente";
      if (e.detalhe === "senha_trocada") return "O cliente trocou a senha da área do cliente";
      return e.detalhe === "proposta" ? "Área do cliente criada pela proposta" : "Área do cliente atualizada";
    case "atendimento": {
      // RF46: um JSON pequeno, gravado pelo banco ao abrir e ao concluir
      const a = lerAtendimentoDoHistorico(e.detalhe);
      return a ? contarAtendimento(a) : "Atendimento atualizado";
    }
  }
}
