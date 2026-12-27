import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CancelarProtecao } from "@/components/protecao/cancelar-protecao";
import { ManterOPlano, TrocarDePlano } from "@/components/protecao/trocar-de-plano";
import { TituloDaPagina } from "@/components/site/titulo-da-pagina";
import { Aviso, Vazio } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { Toasts } from "@/components/ui/toast";
import type { Assunto } from "@/domain/atendimento";
import {
  contestacaoEncurta,
  DIAS_DE_ARREPENDIMENTO,
  mensalidadeVencida,
  noMeioDaFrase,
  primeiraAindaPorVir,
  vencidaNaTroca,
  type SituacaoDaCobranca,
} from "@/domain/cobranca";
import {
  caminhoDoPagamento,
  pagamentosDoCliente,
  planosParaTrocar,
  proximaMensalidade,
  reembolsoSeCancelarHoje,
  situacaoDoPedido,
  valeAteSeCancelarHoje,
  veiculoDoPedido,
  type AssinaturaDoCliente,
  type CobrancaDoCliente,
  type PedidoDoCliente,
  type PlanoParaTrocar,
} from "@/domain/conta";
import type { Cotacao } from "@/domain/negociacao";
import { exigirConta, lerMinhaConta, pedidoDaConta } from "@/infrastructure/supabase/conta";
import { dataBr, hojeEmSaoPaulo, reais } from "@/lib/formato";
import { cancelarMinhaProtecao, desfazerMinhaTroca, trocarMeuPlano } from "../../acoes";

export const metadata: Metadata = { title: "Pagamentos e plano", robots: { index: false } };

const SITUACAO: Record<SituacaoDaCobranca, [texto: string, tom: string]> = {
  pendente: ["A vencer", "bg-ceu-claro text-indigo-fundo"],
  paga: ["Paga", "bg-sucesso-claro text-sucesso"],
  vencida: ["Vencida", "bg-perigo-claro text-perigo"],
  cancelada: ["Cancelada", "bg-nevoa text-grafite"],
  estornada: ["Devolvida", "bg-aurora text-noite"],
};

/** O dia de um instante, no calendário de São Paulo */
const diaDe = (iso: string) => dataBr(hojeEmSaoPaulo(new Date(iso)));

/**
 * RF48 a RF50. Um pedido na área do cliente, por inteiro: o plano e como a mensalidade é paga, o
 * histórico de pagamentos com os comprovantes, a troca de plano e o cancelamento. Tudo é lido pela
 * conta logada: o número de um pedido de outra pessoa dá "não encontrado".
 */
export default async function PaginaDoPedido({ params }: PageProps<"/conta/pedidos/[numero]">) {
  const conta = await exigirConta();
  const { numero: texto } = await params;
  if (!/^\d{1,9}$/.test(texto)) notFound();
  const numero = Number(texto);
  const hoje = hojeEmSaoPaulo();

  let pedido: PedidoDoCliente | undefined;
  try {
    pedido = (await lerMinhaConta()).find((p) => p.numero === numero);
  } catch (e) {
    console.error("Página do pedido:", e instanceof Error ? e.message : e);
    return (
      <Moldura titulo={`Pedido nº ${numero}`}>
        <Aviso tom="perigo" titulo="Os pagamentos não carregaram agora." className="shadow-lg shadow-noite/5">
          <p>Atualize a página em alguns instantes. Nada do que você já pagou se perdeu.</p>
        </Aviso>
      </Moldura>
    );
  }
  if (!pedido) notFound();

  // A cotação mais recente, para a troca de plano. Se não vier, a troca fica com o vendedor
  let cotacao: Cotacao | null = null;
  try {
    cotacao = (await pedidoDaConta(conta.id, numero))?.cotacao ?? null;
  } catch (e) {
    console.error("Cotação do pedido:", e instanceof Error ? e.message : e);
  }

  const a = pedido.assinatura;
  const veiculo = veiculoDoPedido(pedido);
  const pagamentos = pagamentosDoCliente(pedido.cobrancas);
  // RF46: pedir algo ao consultor abre os atendimentos do pedido, com o assunto já escrito
  const falar = (assunto?: Assunto) => `/conta/pedidos/${numero}/atendimentos${assunto ? `?assunto=${assunto}` : ""}`;

  return (
    <Moldura titulo={veiculo ?? `Pedido nº ${numero}`} pedido={numero} falar={{ vendedor: pedido.vendedor, href: falar() }}>
      <section aria-labelledby="titulo-protecao" className="rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5">
        <div className="space-y-4 p-5 md:p-6">
          <h2 id="titulo-protecao" className="font-titulo text-2xl font-bold">
            Sua proteção
          </h2>
          {a ? (
            <Protecao pedido={pedido} assinatura={a} cotacao={cotacao} hoje={hoje} falar={falar} />
          ) : (
            <p className="text-grafite">
              A mensalidade começa depois que o pagamento da adesão é confirmado. Acompanhe pelo{" "}
              <Link href="/conta" className="font-semibold text-indigo-forte underline underline-offset-4">
                resumo dos seus pedidos
              </Link>
              .
            </p>
          )}
        </div>
      </section>

      <section aria-labelledby="titulo-pagamentos" className="rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5">
        <div className="p-5 md:p-6">
          <h2 id="titulo-pagamentos" className="font-titulo text-2xl font-bold">
            Pagamentos
          </h2>
          {pagamentos.length ? (
            <ul className="mt-4 divide-y divide-linha border-y border-linha">
              {pagamentos.map((c) => (
                <Pagamento
                  key={c.id}
                  c={c}
                  numero={numero}
                  hoje={hoje}
                  automatica={c.tipo === "mensalidade" && c.forma === "cartao" && a?.automatica === true}
                />
              ))}
            </ul>
          ) : (
            <div className="mt-4">
              <Vazio titulo="Nenhum pagamento ainda">
                <p>Quando você pagar a proposta, o pagamento e as mensalidades aparecem aqui, com o comprovante.</p>
              </Vazio>
            </div>
          )}
        </div>
      </section>
    </Moldura>
  );
}

/** O título, a volta para os pedidos e o espaço dos cartões, iguais aos da área do cliente */
function Moldura({ titulo, pedido, falar, children }: { titulo: string; pedido?: number; falar?: { vendedor: string; href: string }; children: React.ReactNode }) {
  return (
    <>
      <TituloDaPagina titulo={titulo}>
        {pedido ? `Pedido nº ${pedido}. ` : ""}Os seus pagamentos, o seu plano e o que dá para mudar nele.
      </TituloDaPagina>
      <div className="relative mx-auto -mt-12 max-w-3xl space-y-6 px-3 pb-16 md:-mt-16">
        {children}
        <div className="flex flex-col gap-2 px-2 sm:flex-row sm:items-center sm:justify-between">
          <BotaoLink estilo="discreto" icone="voltar" href="/conta">
            Voltar para os pedidos
          </BotaoLink>
          {falar && (
            <BotaoLink estilo="discreto" icone="conversa" href={falar.href}>
              Falar com {falar.vendedor}
            </BotaoLink>
          )}
        </div>
      </div>
      <Toasts />
    </>
  );
}

/** O plano, a forma de pagamento e as duas ações: trocar de plano e cancelar */
function Protecao({ pedido, assinatura: a, cotacao, hoje, falar }: {
  pedido: PedidoDoCliente;
  assinatura: AssinaturaDoCliente;
  cotacao: Cotacao | null;
  hoje: string;
  /** Os atendimentos do pedido, com o assunto já escrito (RF46) */
  falar: (assunto?: Assunto) => string;
}) {
  const pedirProposta = (assunto: Assunto) => (
    <BotaoLink estilo="secundario" icone="conversa" href={falar(assunto)}>
      Pedir uma proposta nova
    </BotaoLink>
  );

  if (a.cancelada_em) {
    const s = situacaoDoPedido(pedido, hoje);
    const vigente = s.tipo === "cancelada" && s.vigente;
    // RF49: cancelada em até 7 dias, o primeiro pagamento volta inteiro
    const primeira = pedido.cobrancas.find((c) => c.tipo === "primeira" && (c.status === "paga" || c.status === "estornada") && !c.conferir);
    const devolvida = primeira?.status === "estornada";
    return (
      <>
        <p className="flex flex-wrap items-center gap-3">
          <span className="rounded-full bg-nevoa px-3 py-1 text-sm font-semibold text-grafite">Proteção cancelada</span>
          <span className="text-grafite">em {diaDe(a.cancelada_em)}</span>
        </p>
        <p className="text-grafite">
          O plano <strong className="text-noite">{a.plano_nome}</strong> {vigente ? "vale" : "valeu"} até{" "}
          <strong className="dinheiro text-noite">{a.vale_ate ? dataBr(a.vale_ate) : "o último dia pago"}</strong>
          {vigente ? ". Depois disso, o veículo fica sem cobertura." : "."} Nada mais é cobrado. Para voltar, peça uma proposta nova a{" "}
          {pedido.vendedor}.
        </p>
        {a.reembolso_centavos ? (
          <p className="text-grafite">
            Cancelada em até {DIAS_DE_ARREPENDIMENTO} dias do primeiro pagamento: os{" "}
            <strong className="dinheiro text-noite">{reais(a.reembolso_centavos)}</strong> {devolvida ? "voltaram" : "voltam"} para você pelo mesmo meio do
            pagamento.
            {!devolvida && primeira?.forma === "cartao" ? " No cartão, o estorno pode levar até 10 dias úteis para aparecer na fatura." : ""}
          </p>
        ) : null}
        <div className="flex flex-col gap-3 sm:flex-row">{pedirProposta("voltar")}</div>
      </>
    );
  }

  const proxima = proximaMensalidade(pedido.cobrancas);
  const vencimento = proxima?.vencimento ?? (primeiraAindaPorVir(a.primeiro_vencimento, pedido.cobrancas, hoje) ? a.primeiro_vencimento : null);
  const valeAte = valeAteSeCancelarHoje(pedido, hoje);
  const reembolso = reembolsoSeCancelarHoje(pedido, hoje);
  // RF50: a troca usa a proposta mais recente, ainda válida; vencida, quem refaz é o vendedor
  const resultado = cotacao?.status === "ok" && cotacao.retrato.resultado.status === "ok" ? cotacao.retrato.resultado : null;
  const opcoes: PlanoParaTrocar[] = resultado && resultado.valida_ate >= hoje ? planosParaTrocar(resultado, a) : [];
  const daParaTrocar = opcoes.some((o) => !o.atual && !o.pedido);
  // A troca pedida vale quando a primeira mensalidade no valor novo for paga. Até lá, vale o plano de hoje
  const pedida = a.troca_plano_nome && a.troca_valor_centavos ? { nome: a.troca_plano_nome, valor_centavos: a.troca_valor_centavos } : null;
  const comValorNovo = pedida && proxima?.valor_centavos === pedida.valor_centavos ? proxima : null;
  // A vencida já tem o valor do plano pedido: pagá-la põe esse plano em vigor, e até lá a troca não muda nem sai
  const travada = vencidaNaTroca(a, pedido.cobrancas);
  // Com outra mensalidade vencida, a troca nova espera o pagamento dela. Desistir da troca pedida, não
  const atrasada = travada ? null : mensalidadeVencida(pedido.cobrancas);

  return (
    <>
      <div>
        <p className="text-lg">
          Plano <strong>{a.plano_nome}</strong>
        </p>
        <p className="dinheiro text-3xl font-bold">
          {reais(a.valor_centavos)} <span className="text-base font-normal text-grafite">por mês</span>
        </p>
      </div>
      <ul className="space-y-2 text-grafite">
        <li className="flex gap-3">
          <Icone nome={a.forma === "cartao" ? "cartao" : "pix"} className="mt-0.5 size-5 shrink-0" />
          <span>
            {a.forma === "pix"
              ? "No Pix: cada mensalidade aparece em Pagamentos. Toque em Pagar para ver o QR Code e o copia e cola."
              : a.automatica
                ? `Cobrada sozinha ${noMeioDaFrase(a)}, todo mês, no vencimento.`
                : "No cartão: cada mensalidade aparece em Pagamentos. Toque em Pagar e digite o cartão."}
          </span>
        </li>
        {vencimento && (
          <li className="flex gap-3">
            <Icone nome="calendario" className="mt-0.5 size-5 shrink-0" />
            <span className="dinheiro">
              {proxima ? `Próxima mensalidade: ${reais(proxima.valor_centavos)}, vence em ${dataBr(vencimento)}.` : `A primeira mensalidade vence em ${dataBr(vencimento)}.`}
            </span>
          </li>
        )}
      </ul>

      {reembolso?.ja_devolvido && (
        <Aviso tom="atencao" titulo="O seu primeiro pagamento já voltou para você">
          <p className="dinheiro mt-1">
            Os {reais(reembolso.valor_centavos)} foram devolvidos, e a proteção segue ativa. Se você pediu o cancelamento, termine em Cancelar a
            proteção: nada é devolvido de novo.
          </p>
        </Aviso>
      )}

      {pedida && (
        <Aviso tom="neutro" titulo={`Troca pedida para o plano ${pedida.nome}`}>
          {travada ? (
            <p className="dinheiro mt-1">
              A mensalidade de {reais(travada.valor_centavos)}, vencida em {dataBr(travada.vencimento)}, já tem o valor do plano novo. Com ela paga,
              o {pedida.nome} passa a valer. Até lá, a troca não muda nem sai.
            </p>
          ) : (
            <>
              <p className="dinheiro mt-1">
                {reais(pedida.valor_centavos)} por mês. Começa a valer quando a primeira mensalidade no valor novo for paga
                {comValorNovo ? `, a que vence em ${dataBr(comValorNovo.vencimento)}` : ""}. Até lá, vale o {a.plano_nome}.
              </p>
              <div className="mt-3">
                <ManterOPlano acao={desfazerMinhaTroca.bind(null, pedido.numero)} plano={a.plano_nome} />
              </div>
            </>
          )}
        </Aviso>
      )}

      {atrasada && (
        <p className="dinheiro text-grafite">
          A mensalidade de {reais(atrasada.valor_centavos)}, vencida em {dataBr(atrasada.vencimento)}, está em aberto. Com ela paga, dá para trocar de
          plano aqui.
        </p>
      )}
      {!daParaTrocar && !pedida && !atrasada && (
        <p className="text-grafite">Para trocar de plano, peça uma proposta nova a {pedido.vendedor}. Com ela, a troca é feita aqui, sem adesão de novo.</p>
      )}
      <div className="flex flex-col gap-3 border-t border-linha pt-4 sm:flex-row sm:flex-wrap">
        {travada || atrasada ? null : daParaTrocar ? (
          <TrocarDePlano
            opcoes={opcoes}
            acao={trocarMeuPlano.bind(null, pedido.numero)}
            proxima={vencimento}
            hoje={{ nome: a.plano_nome, valor_centavos: a.valor_centavos }}
            pedida={pedida}
          />
        ) : (
          pedirProposta("trocar_plano")
        )}
        {valeAte && (
          <CancelarProtecao
            quem="cliente"
            acao={cancelarMinhaProtecao.bind(null, pedido.numero)}
            valeAte={valeAte}
            contestado={contestacaoEncurta(a.primeiro_vencimento, pedido.cobrancas, hoje)}
            reembolso={reembolso}
            de={`do plano ${a.plano_nome}`}
          />
        )}
      </div>
    </>
  );
}

/** Uma linha do histórico: o que foi cobrado, como, quando e, se for o caso, o comprovante ou onde pagar */
function Pagamento({ c, numero, hoje, automatica }: { c: CobrancaDoCliente; numero: number; hoje: string; automatica: boolean }) {
  // O aviso de vencida do Asaas chega um pouco depois do dia: a tela não espera por ele
  const venceu = c.status === "vencida" || (c.status === "pendente" && c.vencimento < hoje);
  const contestada = c.status === "paga" && c.contestada_em !== null;
  const [texto, tom] = contestada
    ? (["Contestada", "bg-perigo-claro text-perigo"] as const)
    : c.status === "paga" && c.conferir
      ? (["Em conferência", "bg-aurora text-noite"] as const)
      : venceu
        ? SITUACAO.vencida
        : SITUACAO[c.status];
  const quando =
    c.paga_em && (c.status === "paga" || c.status === "estornada")
      ? `Paga em ${diaDe(c.paga_em)}${
          c.status === "estornada" ? (c.contestada_em ? " e devolvida pelo banco do cartão" : " e devolvida") : contestada ? ", contestada no banco do cartão" : ""
        }`
      : venceu
        ? `Venceu em ${dataBr(c.vencimento)}`
        : c.status === "pendente"
          ? `Vence em ${dataBr(c.vencimento)}`
          : `Vencimento em ${dataBr(c.vencimento)}`;
  const aberta = c.status === "pendente" || c.status === "vencida";
  // No cartão cobrado sozinho, o Asaas tenta no vencimento; pagar aqui só serve se a cobrança não passou.
  // A adesão com o prazo vencido não se paga mais: sai outra, na proposta (RF57)
  const pagar = aberta && (!automatica || venceu) && !(c.tipo === "primeira" && venceu) ? caminhoDoPagamento(numero, c.id) : null;

  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-4">
      <div className="min-w-0 space-y-0.5">
        <p className="font-semibold">{c.tipo === "primeira" ? "Adesão e 1ª mensalidade" : "Mensalidade"}</p>
        <p className="text-sm text-grafite">
          {c.plano_nome ? `Plano ${c.plano_nome}, ` : ""}
          {noMeioDaFrase(c)}
        </p>
        <p className="dinheiro text-sm text-grafite">
          {quando}
          {aberta && automatica && !venceu ? ", cobrada sozinha no cartão" : ""}
        </p>
      </div>
      <div className="flex flex-col items-end gap-2 text-right">
        <strong className="dinheiro text-lg">{reais(c.valor_centavos)}</strong>
        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap ${tom}`}>{texto}</span>
        {c.status === "paga" && c.comprovante && (
          <a
            href={c.comprovante}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-indigo-forte underline-offset-4 hover:underline"
          >
            <Icone nome="recibo" className="size-4" /> Comprovante
          </a>
        )}
        {pagar && (
          <BotaoLink estilo={venceu ? "destaque" : "secundario"} icone={c.forma === "cartao" ? "cartao" : "pix"} href={pagar}>
            Pagar
          </BotaoLink>
        )}
      </div>
    </li>
  );
}
