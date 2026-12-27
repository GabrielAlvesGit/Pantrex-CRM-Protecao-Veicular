import type { ReactNode } from "react";
import { SeloDeNovidade } from "@/components/atendimento/selo";
import { BotaoLink } from "@/components/ui/botao";
import { Icone, type NomeDoIcone } from "@/components/ui/icone";
import type { Assunto } from "@/domain/atendimento";
import type { FormaDePagamento } from "@/domain/cobranca";
import {
  caminhoDoPagamento, correcaoDoVeiculo, podeMontarPlano, situacaoDoPedido, veiculoDoPedido, type PedidoDoCliente, type SituacaoDoPedido,
} from "@/domain/conta";
import { dataBr, hojeEmSaoPaulo, plural, reais } from "@/lib/formato";
import { corrigirMeuVeiculo } from "./acoes";
import { CorrigirVeiculo } from "./corrigir-veiculo";

const SITUACAO: Record<SituacaoDoPedido["tipo"], [nome: string, tom: string]> = {
  em_analise: ["Em análise", "bg-ceu-claro text-noite"],
  fora_da_tabela: ["Fora da tabela", "bg-aurora text-noite"],
  proposta_pronta: ["Proposta pronta", "bg-ceu-claro text-indigo-fundo"],
  proposta_vencida: ["Proposta vencida", "bg-nevoa text-grafite"],
  pix_vencido: ["Pix vencido", "bg-aurora text-noite"],
  aguardando: ["Aguardando o pagamento", "bg-aurora text-noite"],
  em_conferencia: ["Pagamento em conferência", "bg-aurora text-noite"],
  ativa: ["Proteção ativa", "bg-sucesso-claro text-sucesso"],
  em_aberto: ["Mensalidade em aberto", "bg-perigo-claro text-perigo"],
  cancelada: ["Proteção cancelada", "bg-nevoa text-grafite"],
  encerrado: ["Encerrado", "bg-nevoa text-grafite"],
};

const ICONE_DA_FORMA: Record<FormaDePagamento, NomeDoIcone> = { pix: "pix", cartao: "cartao" };

/** O dia de um instante, no calendário de São Paulo */
const diaDe = (iso: string) => dataBr(hojeEmSaoPaulo(new Date(iso)));

/**
 * RF47. Um pedido na área do cliente: em que pé está e o próximo passo, com o botão para dar esse passo.
 * Antes de pagar, o cliente monta o plano com os adicionais (RF56); pagar abre a proposta ou a página
 * de pagar da área, no Pix ou no cartão, sem sair da Pantrex (RF57); o resto é com o consultor, pelos
 * atendimentos do pedido (RF46), que já abrem com o assunto escrito.
 */
export function CartaoDoPedido({ pedido, hoje, novidades = 0 }: { pedido: PedidoDoCliente; hoje: string; novidades?: number }) {
  const s = situacaoDoPedido(pedido, hoje);
  const [nome, tom] = SITUACAO[s.tipo];
  const veiculo = veiculoDoPedido(pedido);
  const proposta = pedido.cotacao ? `/p/${pedido.cotacao.token}` : null;
  const conversas = `/conta/pedidos/${pedido.numero}/atendimentos`;
  const falar = (assunto?: Assunto) => (assunto ? `${conversas}?assunto=${assunto}` : conversas);
  // RF47 (26/12): fora da tabela, ou sem veículo, o cliente mesmo corrige e a cotação sai na hora
  const modo = correcaoDoVeiculo(pedido);
  const corrigir = modo && <CorrigirVeiculo modo={modo} vendedor={pedido.vendedor} acao={corrigirMeuVeiculo.bind(null, pedido.numero)} />;
  const montar = podeMontarPlano(s) ? `/conta/pedidos/${pedido.numero}/plano` : null;
  const { texto, acoes } = passoDe(s, {
    proposta,
    vendedor: pedido.vendedor,
    falar,
    pagamentos: `/conta/pedidos/${pedido.numero}`,
    pagar: (cobranca) => caminhoDoPagamento(pedido.numero, cobranca),
    corrigir,
    montar,
  });

  return (
    <article aria-labelledby={`pedido-${pedido.id}`} className="rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5">
      <div className="space-y-3 p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`rounded-full px-3 py-1 text-sm font-semibold ${tom}`}>{nome}</span>
          <span className="text-sm text-grafite">
            Pedido nº {pedido.numero}, de {diaDe(pedido.criado_em)}
          </span>
        </div>
        <h2 id={`pedido-${pedido.id}`} className="font-titulo text-2xl font-bold">
          {veiculo ?? (modo === "informar" ? "Veículo a informar" : "Veículo a confirmar com o consultor")}
        </h2>
        <div className="space-y-1 text-grafite">{texto}</div>
        {acoes && <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap">{acoes}</div>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-linha px-5 py-3 md:px-6">
        <p className="flex items-center gap-2 text-grafite">
          <Icone nome="cliente" className="size-5" />
          {pedido.vendedor} atende você
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <SeloDeNovidade quantas={novidades} />
          <BotaoLink estilo="discreto" icone="conversa" href={falar()}>
            Falar com {pedido.vendedor}
          </BotaoLink>
        </div>
      </div>
    </article>
  );
}

interface Contexto {
  proposta: string | null;
  vendedor: string;
  /** Os atendimentos do pedido, com o assunto já escrito */
  falar: (assunto?: Assunto) => string;
  /** A página com os pagamentos, o plano e o cancelamento */
  pagamentos: string;
  /** Onde se paga uma cobrança, na Pantrex (RF57) */
  pagar: (cobranca: string) => string;
  /** O botão de corrigir ou informar o veículo, quando o cliente pode (RF47, 26/12) */
  corrigir: ReactNode;
  /** A montagem do plano com os adicionais, quando o cliente pode (RF56) */
  montar: string | null;
}

/** O que dizer em cada situação e o botão do próximo passo. Uma ação forte por pedido, no máximo. */
function passoDe(s: SituacaoDoPedido, { proposta, vendedor, falar, pagamentos, pagar, corrigir, montar }: Contexto): { texto: ReactNode; acoes: ReactNode } {
  const verPagamentos = (rotulo: string) => (
    <BotaoLink estilo="secundario" icone="recibo" href={pagamentos}>
      {rotulo}
    </BotaoLink>
  );
  const verProposta = (rotulo: string, estilo: "destaque" | "secundario" = "destaque") =>
    proposta && <BotaoLink estilo={estilo} icone="cotacoes" href={proposta}>{rotulo}</BotaoLink>;
  const montarPlano = (rotulo: string, estilo: "destaque" | "secundario" = "destaque") =>
    montar && <BotaoLink estilo={estilo} icone="adicionais" href={montar}>{rotulo}</BotaoLink>;
  // O rodapé do cartão já tem o Falar com {vendedor}: o botão do passo diz o assunto
  const pedir = (assunto: Assunto, rotulo: string) => (
    <BotaoLink estilo="secundario" icone="conversa" href={falar(assunto)}>
      {rotulo}
    </BotaoLink>
  );

  switch (s.tipo) {
    case "em_analise":
      if (corrigir) {
        return {
          texto: <p>Para cotar, falta o veículo. Informe aqui e veja a proposta na hora, ou chame {vendedor} para completar com você.</p>,
          acoes: corrigir,
        };
      }
      return { texto: <p>{vendedor} confere os dados do seu veículo e prepara a proposta. Ela aparece aqui assim que sair.</p>, acoes: null };
    case "fora_da_tabela": {
      const conferir = pedir("veiculo_fora", "Falar sobre o veículo");
      if (corrigir) {
        return {
          texto: (
            <p>
              Este veículo não tem plano na nossa tabela de preços. Se algum dado estiver errado, corrija aqui: a cotação é refeita na hora. Se
              estiver certo, fale com {vendedor} para ver o que dá para fazer.
            </p>
          ),
          acoes: (
            <>
              {corrigir}
              {conferir}
            </>
          ),
        };
      }
      return {
        texto: (
          <p>
            Este veículo não tem plano na nossa tabela de preços. Fale com {vendedor} para conferir os dados: se algum estiver errado, a
            cotação é refeita.
          </p>
        ),
        acoes: conferir,
      };
    }
    case "proposta_pronta":
      return {
        texto: <p>Os planos e os preços valem até {dataBr(s.ate)}. Monte o seu plano, com os adicionais que quiser, e pague pelo Pix ou pelo cartão.</p>,
        acoes: montar ? (
          <>
            {montarPlano("Montar o meu plano")}
            {verProposta("Ver a proposta", "secundario")}
          </>
        ) : (
          verProposta("Ver a proposta e escolher o plano")
        ),
      };
    case "proposta_vencida":
      return {
        texto: montar ? (
          <p>Os preços desta proposta já não valem. Monte o plano de novo com os preços de hoje, ou peça uma proposta nova a {vendedor}.</p>
        ) : (
          <p>Os preços desta proposta já não valem. Peça uma nova a {vendedor}: sai com os preços de hoje.</p>
        ),
        acoes: (
          <>
            {montarPlano("Montar com os preços de hoje")}
            {pedir("proposta_nova", "Pedir uma proposta nova")}
          </>
        ),
      };
    case "pix_vencido":
      return {
        texto: <p>O Pix venceu sem o pagamento. Na proposta, gere outro com o mesmo plano, ou pague pelo cartão.</p>,
        acoes: (
          <>
            {verProposta("Abrir a proposta")}
            {montarPlano("Mudar o plano", "secundario")}
          </>
        ),
      };
    case "aguardando":
      return {
        texto: <p>Falta pagar a adesão e a 1ª mensalidade. O pagamento vale até {dataBr(s.vencimento)}.</p>,
        acoes: (
          <>
            {verProposta("Pagar agora")}
            {montarPlano("Mudar o plano ou os adicionais", "secundario")}
          </>
        ),
      };
    case "em_conferencia":
      return {
        texto: <p>O seu pagamento chegou. {vendedor} confere e confirma o seu plano com você.</p>,
        acoes: pedir("confirmar_plano", "Falar sobre o plano"),
      };
    case "ativa":
      return {
        texto: (
          <>
            <p>
              {s.plano ? `Plano ${s.plano}` : "A sua proteção"}
              {s.desde ? `, ativa desde ${diaDe(s.desde)}.` : " está ativa."}
            </p>
            {s.proxima && (
              <p>
                Próxima mensalidade: <strong className="dinheiro text-noite">{reais(s.proxima.valor_centavos)}</strong>, com vencimento em{" "}
                {dataBr(s.proxima.vencimento)}
                {s.automatica ? ", cobrada no cartão sozinha." : "."}
              </p>
            )}
          </>
        ),
        acoes: (
          <>
            {s.proxima && !s.automatica && (
              <BotaoLink estilo="secundario" icone={ICONE_DA_FORMA[s.proxima.forma]} href={pagar(s.proxima.id)}>
                Pagar a próxima mensalidade
              </BotaoLink>
            )}
            {verPagamentos("Pagamentos e plano")}
          </>
        ),
      };
    case "em_aberto":
      return {
        texto: (
          <p>
            {s.quantas} {plural(s.quantas, "mensalidade em aberto", "mensalidades em aberto")}, somando{" "}
            <strong className="dinheiro text-noite">{reais(s.total_centavos)}</strong>, há {s.dias} {plural(s.dias, "dia", "dias")}. Pague
            para manter a proteção em dia.
          </p>
        ),
        acoes: (
          <>
            {s.cobranca ? (
              <BotaoLink estilo="destaque" icone={ICONE_DA_FORMA[s.forma]} href={pagar(s.cobranca)}>
                Pagar a mensalidade
              </BotaoLink>
            ) : (
              pedir("link_mensalidade", `Pedir o link a ${vendedor}`)
            )}
            {verPagamentos("Pagamentos e plano")}
          </>
        ),
      };
    case "cancelada":
      return {
        texto: (
          <p>
            A proteção do plano {s.plano} foi cancelada e {s.vigente ? "vale" : "valeu"} até{" "}
            <strong className="dinheiro text-noite">{dataBr(s.vale_ate)}</strong>
            {s.vigente ? ". Depois disso, o veículo fica sem cobertura." : "."} Para voltar, peça uma proposta nova a {vendedor}.
          </p>
        ),
        acoes: (
          <>
            {pedir("voltar", "Pedir uma proposta nova")}
            {verPagamentos("Ver os pagamentos")}
          </>
        ),
      };
    case "encerrado":
      return { texto: <p>Este pedido foi encerrado. Para cotar de novo, toque em Cotar outro veículo.</p>, acoes: null };
  }
}
