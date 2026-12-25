import type { ReactNode } from "react";
import { BotaoLink } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { situacaoDoPedido, veiculoDoPedido, type PedidoDoCliente, type SituacaoDoPedido } from "@/domain/conta";
import { dataBr, hojeEmSaoPaulo, linkDoWhatsapp, plural, reais } from "@/lib/formato";

const SITUACAO: Record<SituacaoDoPedido["tipo"], [nome: string, tom: string]> = {
  em_analise: ["Em análise", "bg-ceu-claro text-noite"],
  proposta_pronta: ["Proposta pronta", "bg-ceu-claro text-indigo-fundo"],
  proposta_vencida: ["Proposta vencida", "bg-nevoa text-grafite"],
  pix_vencido: ["Pix vencido", "bg-aurora text-noite"],
  aguardando: ["Aguardando o pagamento", "bg-aurora text-noite"],
  em_conferencia: ["Pagamento em conferência", "bg-aurora text-noite"],
  ativa: ["Proteção ativa", "bg-sucesso-claro text-sucesso"],
  em_aberto: ["Mensalidade em aberto", "bg-perigo-claro text-perigo"],
  encerrado: ["Encerrado", "bg-nevoa text-grafite"],
};

/** O dia de um instante, no calendário de São Paulo */
const diaDe = (iso: string) => dataBr(hojeEmSaoPaulo(new Date(iso)));

/**
 * RF47. Um pedido na área do cliente: em que pé está e o próximo passo, com o botão para dar esse passo.
 * Pagar abre a proposta (Pix ou cartão) ou a página de pagamento do Asaas; o resto é com o consultor.
 */
export function CartaoDoPedido({ pedido, hoje }: { pedido: PedidoDoCliente; hoje: string }) {
  const s = situacaoDoPedido(pedido, hoje);
  const [nome, tom] = SITUACAO[s.tipo];
  const veiculo = veiculoDoPedido(pedido);
  const proposta = pedido.cotacao ? `/p/${pedido.cotacao.token}` : null;
  const conversar = (texto: string) =>
    pedido.whatsapp ? linkDoWhatsapp(pedido.whatsapp, `Oi, ${pedido.vendedor}! Sou cliente da Pantrex, pedido nº ${pedido.numero}. ${texto}`) : null;
  const { texto, acoes } = passoDe(s, { proposta, vendedor: pedido.vendedor, conversar });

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
          {veiculo ?? "Veículo a confirmar com o consultor"}
        </h2>
        <div className="space-y-1 text-grafite">{texto}</div>
        {acoes && <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap">{acoes}</div>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-linha px-5 py-3 md:px-6">
        <p className="flex items-center gap-2 text-grafite">
          <Icone nome="cliente" className="size-5" />
          {pedido.vendedor} atende você
        </p>
        {conversar("") && (
          <BotaoLink estilo="discreto" icone="conversa" href={conversar("")!} target="_blank" rel="noopener">
            Chamar no WhatsApp
          </BotaoLink>
        )}
      </div>
    </article>
  );
}

interface Contexto {
  proposta: string | null;
  vendedor: string;
  conversar: (texto: string) => string | null;
}

/** O que dizer em cada situação e o botão do próximo passo. Uma ação forte por pedido, no máximo. */
function passoDe(s: SituacaoDoPedido, { proposta, vendedor, conversar }: Contexto): { texto: ReactNode; acoes: ReactNode } {
  const verProposta = (rotulo: string, estilo: "destaque" | "secundario" = "destaque") =>
    proposta && <BotaoLink estilo={estilo} icone="cotacoes" href={proposta}>{rotulo}</BotaoLink>;
  const pedir = (texto: string, rotulo: string) => {
    const link = conversar(texto);
    return link && <BotaoLink estilo="secundario" icone="conversa" href={link} target="_blank" rel="noopener">{rotulo}</BotaoLink>;
  };

  switch (s.tipo) {
    case "em_analise":
      return { texto: <p>{vendedor} confere os dados do seu veículo e manda a proposta pelo WhatsApp.</p>, acoes: null };
    case "proposta_pronta":
      return {
        texto: <p>Os planos e os preços valem até {dataBr(s.ate)}. Escolha o plano e pague pelo Pix ou pelo cartão.</p>,
        acoes: verProposta("Ver a proposta e escolher o plano"),
      };
    case "proposta_vencida":
      return {
        texto: <p>Os preços desta proposta já não valem. Peça uma nova a {vendedor}: sai com os preços de hoje.</p>,
        acoes: pedir("A minha proposta venceu. Pode mandar uma nova?", "Pedir uma nova proposta"),
      };
    case "pix_vencido":
      return {
        texto: <p>O Pix venceu sem o pagamento. Na proposta, gere outro com o mesmo plano, ou pague pelo cartão.</p>,
        acoes: verProposta("Abrir a proposta"),
      };
    case "aguardando":
      return {
        texto: <p>Falta pagar a adesão e a 1ª mensalidade. O pagamento vale até {dataBr(s.vencimento)}.</p>,
        acoes: verProposta("Pagar agora"),
      };
    case "em_conferencia":
      return {
        texto: <p>O seu pagamento chegou. {vendedor} confere e confirma o seu plano com você.</p>,
        acoes: pedir("Paguei a proposta e queria confirmar o meu plano.", `Falar com ${vendedor}`),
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
                {dataBr(s.proxima.vencimento)}.
              </p>
            )}
          </>
        ),
        acoes: (
          <>
            {s.proxima?.link && (
              <BotaoLink estilo="secundario" icone="pix" href={s.proxima.link} target="_blank" rel="noopener">
                Pagar a próxima mensalidade
              </BotaoLink>
            )}
            {verProposta("Ver a proposta", "secundario")}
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
        acoes: s.link ? (
          <BotaoLink estilo="destaque" icone="pix" href={s.link} target="_blank" rel="noopener">
            Pagar a mensalidade
          </BotaoLink>
        ) : (
          pedir("Quero pagar a mensalidade em aberto.", `Pedir o link a ${vendedor}`)
        ),
      };
    case "encerrado":
      return { texto: <p>Este pedido foi encerrado. Para cotar de novo, toque em Cotar outro veículo.</p>, acoes: null };
  }
}
