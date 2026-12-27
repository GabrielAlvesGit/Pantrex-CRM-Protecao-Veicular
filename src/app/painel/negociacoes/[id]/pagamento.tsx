import Link from "next/link";
import { AtualizarSozinho, BotaoDeAcao, BotaoDeAcertar, BotaoDeCobrar, BotaoDeCopiarPix } from "@/components/painel/pagamento";
import { CancelarProtecao } from "@/components/protecao/cancelar-protecao";
import { Icone } from "@/components/ui/icone";
import {
  DIAS_DE_ARREPENDIMENTO,
  diasDeAtraso,
  ehMotivoDoCancelamento,
  MOTIVOS_DO_CANCELAMENTO,
  noMeioDaFrase,
  pagosAConferir,
  pixQueFechou,
  primeiraAindaPorVir,
  QUEM_CANCELOU,
  contestacaoEncurta,
  reembolsoDaVenda,
  valeAteSeCancelar,
  vencidaNaTroca,
  type Assinatura,
  type Cobranca,
  type MotivoParaConferir,
  type Reembolso,
  type SituacaoDaCobranca,
} from "@/domain/cobranca";
import { caminhoDoPagamento } from "@/domain/conta";
import { primeiroNome } from "@/domain/conversa";
import type { Cotacao, Negociacao } from "@/domain/negociacao";
import { linkDaArea, linkDaProposta } from "@/infrastructure/site";
import type { Perfil } from "@/infrastructure/supabase/sessao";
import { dataBr, hojeEmSaoPaulo, linkDoWhatsapp, plural, reais } from "@/lib/formato";
import { aceitar, acertarDiferenca, cancelarAProtecao, cobrar, prepararPix, programar, simular } from "../pix";

const acoesDoPix = { preparar: prepararPix, cobrar };

const SITUACAO: Record<SituacaoDaCobranca, [texto: string, tom: string]> = {
  pendente: ["Aguardando", "bg-ceu-claro text-indigo-fundo"],
  paga: ["Paga", "bg-sucesso-claro text-sucesso"],
  vencida: ["Vencida", "bg-perigo-claro text-perigo"],
  cancelada: ["Cancelada", "bg-nevoa text-grafite"],
  estornada: ["Devolvida", "bg-aurora text-noite"],
};

const A_CONFERIR: [texto: string, tom: string] = ["A conferir", "bg-aurora text-noite"];
const CONTESTADA: [texto: string, tom: string] = ["Contestada", "bg-perigo-claro text-perigo"];
/** A mensalidade foi paga com um valor diferente do que devia ter */
const OUTRO_VALOR: [texto: string, tom: string] = ["Valor diferente", "bg-aurora text-noite"];
/** RF52: e a equipe já combinou a diferença com o cliente */
const ACERTADA: [texto: string, tom: string] = ["Diferença acertada", "bg-sucesso-claro text-sucesso"];

/** Paga com outro valor, e a diferença ainda não foi combinada */
const diferencaEmAberto = (c: Cobranca) => c.status === "paga" && (c.valor_esperado_centavos ?? 0) > 0 && !c.diferenca_acertada_em;

/** Por que o pagamento não fechou a venda sozinho, nas palavras de quem decide */
const POR_QUE: Record<MotivoParaConferir, string> = {
  dobro: "Chegou depois de outro pagamento desta venda.",
  cancelado: "O Pix tinha sido cancelado.",
  antigo: "O Pix era de uma proposta antiga, e o cliente já tem uma mais nova.",
  fora_da_validade: "Foi pago depois da validade da proposta, quando o preço já não valia.",
};

const dataDoPagamento = (c: Cobranca) => (c.paga_em ? dataBr(hojeEmSaoPaulo(new Date(c.paga_em))) : "");

const Comprovante = ({ c }: { c: Cobranca }) =>
  c.status === "paga" && c.comprovante ? (
    <a href={c.comprovante} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 px-2 font-semibold text-indigo-forte underline-offset-4 hover:underline">
      <Icone nome="recibo" className="size-4" /> Comprovante
    </a>
  ) : null;

/** "O Pix de R$ 348,05" ou "A cobrança no cartão de R$ 348,05", para começar a frase */
const aCobranca = (c: Cobranca) => (c.forma === "cartao" ? `A cobrança no cartão de ${reais(c.valor_centavos)}` : `O Pix de ${reais(c.valor_centavos)}`);

const Selo = ({ c, hoje }: { c: Cobranca; hoje: string }) => {
  // O aviso de vencida do Asaas chega um pouco depois do dia: a tela não espera por ele
  const venceu = c.status === "vencida" || (c.status === "pendente" && c.vencimento < hoje);
  const [texto, tom] =
    c.status === "paga" && c.contestada_em
      ? CONTESTADA
      : c.status === "paga" && c.conferir
        ? A_CONFERIR
        : c.status === "paga" && c.valor_esperado_centavos
          ? c.diferenca_acertada_em
            ? ACERTADA
            : OUTRO_VALOR
          : venceu
            ? SITUACAO.vencida
            : SITUACAO[c.status];
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap ${tom}`}>{texto}</span>;
};

/** RF44. O dinheiro chegou por um Pix que já não valia: quem cuida da negociação aceita ou devolve */
function PagamentosAConferir({ negociacao, lista, hoje }: { negociacao: string; lista: Cobranca[]; hoje: string }) {
  return (
    <div className="space-y-4">
      <div role="alert" className="rounded-campo bg-aurora px-4 py-3 text-noite">
        <p className="font-semibold">
          {lista.length > 1 ? "Chegaram pagamentos" : "Chegou um pagamento"} pelo Pix, e a venda não fechou sozinha.
        </p>
        <p className="mt-1">
          Se a venda vale com esse valor, aceite: a negociação vai para a venda e a mensalidade passa a ser cobrada pelo Asaas. Se não vale,
          devolva pelo Asaas.
        </p>
      </div>
      <ul className="divide-y divide-linha border-y border-linha">
        {lista.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3">
            <span>
              <span className="flex flex-wrap items-center gap-3">
                <Selo c={c} hoje={hoje} />
                <strong className="dinheiro">
                  {reais(c.valor_centavos)}, plano {c.plano_nome}
                </strong>
              </span>
              <span className="dinheiro mt-1 block text-sm text-grafite">
                Pago em {dataDoPagamento(c)}. {c.conferir ? POR_QUE[c.conferir] : ""}
              </span>
            </span>
            <BotaoDeAcao estilo="principal" icone="visto" rotulo="Aceitar o pagamento" acao={aceitar.bind(null, negociacao, c.id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * RF57. Onde o cliente paga a mensalidade, sem sair da Pantrex: na área do cliente, pelo número do
 * pedido da venda; sem área ainda, pela proposta, onde ele cria o acesso. Null: não há onde mandar.
 */
type OndePagar = { area: number } | { proposta: string } | null;

/** A mensagem da mensalidade em aberto, com o link da Pantrex onde ela se paga no Pix ou no cartão */
function cobrancaPeloWhatsapp(n: Negociacao, c: Cobranca, vendedor: string, onde: OndePagar) {
  if (!onde) return null;
  const forma = c.forma === "cartao" ? "no cartão" : "pelo Pix";
  const devida = `A mensalidade de ${reais(c.valor_centavos)} da sua proteção, com vencimento em ${dataBr(c.vencimento)}, está em aberto.`;
  return linkDoWhatsapp(
    n.cliente_celular,
    [
      `Olá, ${primeiroNome(n.cliente_nome)}! Aqui é ${vendedor}, da Pantrex.`,
      ...("area" in onde
        ? [`${devida} Dá para pagar ${forma} pela sua área do cliente, neste link:`, linkDaArea(caminhoDoPagamento(onde.area, c.id))]
        : [`${devida} Para pagar ${forma}, crie o acesso à sua área do cliente pela sua proposta:`, linkDaProposta(onde.proposta)]),
    ].join("\n\n"),
  );
}

const LinkDoWhatsapp = ({ href, destaque }: { href: string; destaque?: boolean }) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className={`inline-flex min-h-11 items-center gap-2 rounded-full px-6 font-semibold ${destaque ? "bg-sol text-noite hover:bg-sol-claro" : "border border-linha bg-papel text-noite hover:border-indigo hover:text-indigo-forte"}`}
  >
    <Icone nome="conversa" /> Enviar pelo WhatsApp
  </a>
);

/** Só no sandbox, para o administrador testar o caminho inteiro sem dinheiro */
function Simular({ negociacao, c, hoje }: { negociacao: string; c: Cobranca; hoje: string }) {
  if (c.status !== "pendente" && c.status !== "vencida") return null;
  return (
    <span className="flex flex-wrap gap-1">
      <BotaoDeAcao estilo="discreto" icone="visto" rotulo="Simular pagamento" acao={simular.bind(null, negociacao, c.id, "pagamento")} />
      {c.status === "pendente" && c.vencimento >= hoje && (
        <BotaoDeAcao estilo="discreto" icone="calendario" rotulo="Simular vencimento" acao={simular.bind(null, negociacao, c.id, "atraso")} />
      )}
    </span>
  );
}

/** As mensalidades, da mais nova para a mais antiga, com o que dá para fazer em cada uma */
function Mensalidades({ negociacao, lista, perfil, hoje, onde, automatica = false }: {
  negociacao: Negociacao;
  lista: Cobranca[];
  perfil: Perfil;
  hoje: string;
  onde: OndePagar;
  /** O Asaas cobra o cartão sozinho no vencimento */
  automatica?: boolean;
}) {
  return (
    <ul className="divide-y divide-linha border-y border-linha">
      {lista.map((c) => {
        const atraso = c.status === "vencida" || (c.status === "pendente" && c.vencimento < hoje) ? diasDeAtraso(c.vencimento, hoje) : 0;
        // No cartão cobrado sozinho, só vale mandar o link se a cobrança não passou
        const sozinha = automatica && c.forma === "cartao" && c.status === "pendente" && !atraso;
        const whatsapp = (c.status === "pendente" || c.status === "vencida") && !sozinha ? cobrancaPeloWhatsapp(negociacao, c, perfil.nome, onde) : null;
        return (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3">
            <span>
              <strong className="dinheiro">{reais(c.valor_centavos)}</strong>
              <span className="dinheiro block text-sm text-grafite">
                {c.status === "paga"
                  ? `${c.vencimento > hoje ? "Vence" : "Venceu"} em ${dataBr(c.vencimento)}, paga em ${dataDoPagamento(c)} ${noMeioDaFrase(c)}${c.contestada_em ? ", contestada no banco do cartão" : ""}${
                      c.valor_esperado_centavos
                        ? `. A mensalidade era de ${reais(c.valor_esperado_centavos)}: ${
                            c.diferenca_acertada_em
                              ? `diferença acertada em ${dataBr(hojeEmSaoPaulo(new Date(c.diferenca_acertada_em)))}`
                              : "combine a diferença com o cliente"
                          }`
                        : ""
                    }`
                  : c.status === "estornada"
                    ? `${c.paga_em ? `Paga em ${dataDoPagamento(c)} e devolvida` : "Devolvida"}${c.contestada_em ? " pelo banco do cartão" : ""}`
                    : atraso
                    ? `Venceu em ${dataBr(c.vencimento)}, há ${atraso} ${plural(atraso, "dia", "dias")}`
                    : `Vence em ${dataBr(c.vencimento)}${sozinha ? ", cobrada sozinha no cartão" : ""}`}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-3">
              <Selo c={c} hoje={hoje} />
              <Comprovante c={c} />
              {whatsapp && <LinkDoWhatsapp href={whatsapp} />}
              {diferencaEmAberto(c) && c.valor_esperado_centavos && (
                <BotaoDeAcertar
                  acao={acertarDiferenca.bind(null, c.id)}
                  pago={reais(c.valor_centavos)}
                  esperado={reais(c.valor_esperado_centavos)}
                  vencimento={dataBr(c.vencimento)}
                />
              )}
              {perfil.papel === "admin" && <Simular negociacao={negociacao.id} c={c} hoje={hoje} />}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * RF44. O pagamento da venda: o Pix da adesão e da 1ª mensalidade e, depois dele, as mensalidades
 * que o Asaas cobra todo mês. Com Pix esperando, a página confere sozinha.
 */
export function PagamentoDaVenda({ negociacao, cobrancas, assinatura, casos, cotacoes, perfil }: {
  negociacao: Negociacao;
  cobrancas: Cobranca[];
  assinatura: Assinatura | null;
  casos: { id: string; numero: number }[];
  cotacoes: Cotacao[];
  perfil: Perfil;
}) {
  const hoje = hojeEmSaoPaulo();
  const daVenda = cobrancas.filter((c) => c.negociacao_id === negociacao.id);
  const pixes = daVenda.filter((c) => c.tipo === "primeira");
  const mensalidades = daVenda.filter((c) => c.tipo === "mensalidade").sort((a, b) => b.vencimento.localeCompare(a.vencimento));
  const paga = pixQueFechou(pixes);
  // Pago com a venda já paga: veio a mais, e o banco não mexeu na negociação por causa dele
  const aMais = paga ? pixes.filter((c) => c.status === "paga" && c !== paga) : [];
  // Pago por um Pix que já não valia, sem outro que tenha fechado a venda: espera quem cuida dela
  const aConferir = paga ? [] : pagosAConferir(pixes);
  const pendente = pixes.find((c) => c.status === "pendente");
  const ultimo = pixes[0];
  const esperando = (pendente && pendente.vencimento >= hoje) || mensalidades.some((c) => c.status === "pendente");
  const admin = perfil.papel === "admin";

  const propostaDoPix = pendente && cotacoes.find((c) => c.id === pendente.cotacao_id);
  const pixPeloWhatsapp =
    pendente && propostaDoPix
      ? linkDoWhatsapp(
          negociacao.cliente_celular,
          [
            `Olá, ${primeiroNome(negociacao.cliente_nome)}! Aqui é ${perfil.nome}, da Pantrex.`,
            `O pagamento do plano ${pendente.plano_nome} está pronto: ${reais(pendente.valor_centavos)}, com a adesão e a 1ª mensalidade. Dá para pagar pela sua proposta, no Pix (QR Code ou copia e cola) ou no cartão:`,
            linkDaProposta(propostaDoPix.token),
            `Vence em ${dataBr(pendente.vencimento)}.`,
          ].join("\n\n"),
        )
      : null;

  return (
    <section data-tutorial="pagamento" aria-labelledby="titulo-pagamento">
      <h2 id="titulo-pagamento" className="mb-4 text-2xl font-bold">Pagamento</h2>
      {esperando && <AtualizarSozinho />}
      <div className="space-y-6 rounded-cartao border-2 border-linha bg-papel p-6">
        {paga ? (
          <div>
            <p className="flex flex-wrap items-center gap-3">
              <Selo c={paga} hoje={hoje} />
              <strong className="dinheiro">Pago em {dataDoPagamento(paga)}</strong>
            </p>
            <p className="dinheiro mt-1 text-grafite">
              {reais(paga.valor_centavos)} {noMeioDaFrase(paga)}: a adesão e a 1ª mensalidade do plano {paga.plano_nome}.
            </p>
            <Comprovante c={paga} />
            {paga.contestada_em && (
              <p role="alert" className="mt-3 rounded-campo bg-perigo-claro px-4 py-3 text-perigo">
                <strong>O cliente contestou este pagamento no banco do cartão.</strong> O pedido foi para a inadimplência. Se o banco der razão à
                Pantrex, o caso se resolve sozinho. Se der razão ao cliente, o dinheiro volta para ele.
              </p>
            )}
            {aMais.length > 0 && (
              <p role="alert" className="dinheiro mt-3 rounded-campo bg-perigo-claro px-4 py-3 text-perigo">
                <strong>Chegou mais de um pagamento desta venda.</strong> Devolva pelo Asaas {plural(aMais.length, "o que veio", "os que vieram")} a
                mais: {aMais.map((c) => reais(c.valor_centavos)).join(", ")}.
              </p>
            )}
          </div>
        ) : aConferir.length ? (
          <PagamentosAConferir negociacao={negociacao.id} lista={aConferir} hoje={hoje} />
        ) : pendente && pendente.vencimento >= hoje ? (
          <div className="space-y-4">
            <div>
              <p className="flex flex-wrap items-center gap-3">
                <Selo c={pendente} hoje={hoje} />
                <strong className="dinheiro">
                  {pendente.forma === "cartao" ? "Cobrança no cartão" : "Pix"} de {reais(pendente.valor_centavos)}, plano {pendente.plano_nome}
                </strong>
              </p>
              <p className="mt-1 text-grafite">
                Vence em {dataBr(pendente.vencimento)}.{" "}
                {pendente.forma === "cartao" ? "O cliente digita o cartão na proposta, na própria Pantrex. " : ""}Quando o pagamento cair, a
                negociação vai sozinha para a venda.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {pixPeloWhatsapp && <LinkDoWhatsapp href={pixPeloWhatsapp} destaque />}
              {pendente.pix_copia_e_cola && <BotaoDeCopiarPix codigo={pendente.pix_copia_e_cola} />}
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-linha pt-4">
              <BotaoDeCobrar
                negociacao={negociacao.id}
                cliente={negociacao.cliente_nome}
                acoes={acoesDoPix}
                rotulo={pendente.forma === "cartao" ? "Cobrar pelo Pix" : "Trocar o plano do Pix"}
                estilo="secundario"
              />
              {admin && <Simular negociacao={negociacao.id} c={pendente} hoje={hoje} />}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-grafite">
              {ultimo
                ? ultimo.status === "estornada"
                  ? ultimo.contestada_em
                    ? `O banco do cartão deu razão ao cliente: o pagamento de ${reais(ultimo.valor_centavos)} voltou para ele.`
                    : `O pagamento de ${reais(ultimo.valor_centavos)} foi devolvido ao cliente.`
                  : ultimo.status === "cancelada"
                    ? `${aCobranca(ultimo)} ${ultimo.forma === "cartao" ? "foi cancelada" : "foi cancelado"}. Nenhuma cobrança em aberto.`
                    : `${aCobranca(ultimo)} venceu em ${dataBr(ultimo.vencimento)} sem pagamento.`
                : "Nenhuma cobrança gerada ainda. Quando o cliente escolher o plano e a forma de pagamento na proposta, a cobrança aparece aqui."}
            </p>
            <BotaoDeCobrar negociacao={negociacao.id} cliente={negociacao.cliente_nome} acoes={acoesDoPix} rotulo={ultimo ? "Gerar outro Pix" : "Cobrar pelo Pix"} />
          </div>
        )}

        {(paga || assinatura) && (
          <div className="border-t border-linha pt-5">
            <h3 className="text-lg font-bold">Mensalidade</h3>
            {assinatura ? (
              <Mensalidade
                negociacao={negociacao}
                assinatura={assinatura}
                cobrancas={daVenda}
                hoje={hoje}
                reembolso={assinatura.cancelada_em ? null : reembolsoDaVenda(pixes, hoje)}
              />
            ) : (
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-3">
                <p className="text-grafite">A mensalidade ainda não está programada no Asaas.</p>
                <BotaoDeAcao icone="calendario" rotulo="Programar a mensalidade" acao={programar.bind(null, negociacao.id)} />
              </div>
            )}
            {mensalidades.length > 0 && (
              <div className="mt-4">
                <Mensalidades
                  negociacao={negociacao}
                  lista={mensalidades}
                  perfil={perfil}
                  hoje={hoje}
                  onde={negociacao.conta_id ? { area: negociacao.numero } : cotacoes[0] ? { proposta: cotacoes[0].token } : null}
                  automatica={assinatura?.automatica}
                />
              </div>
            )}
          </div>
        )}

        {casos.length > 0 && (
          <ul className="space-y-2 border-t border-linha pt-5">
            {casos.map((k) => (
              <li key={k.id}>
                <Link href={`/painel/negociacoes/${k.id}`} className="inline-flex min-h-11 items-center gap-2 font-semibold text-perigo underline underline-offset-4">
                  <Icone nome="alerta" /> Pedido {k.numero} na inadimplência
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** RF48 a RF50. O plano e a forma da mensalidade, a troca pedida e, para quem cuida da venda, o cancelamento */
function Mensalidade({ negociacao, assinatura: a, cobrancas, hoje, reembolso }: {
  negociacao: Negociacao;
  assinatura: Assinatura;
  /** As cobranças da venda: a primeira e as mensalidades */
  cobrancas: Cobranca[];
  hoje: string;
  /** Cancelada hoje, o que volta para o cliente (em até 7 dias do pagamento) */
  reembolso: Reembolso | null;
}) {
  const forma =
    a.forma === "pix" ? "no Pix, pelo link de cada mês" : a.automatica ? `cobrada sozinha ${noMeioDaFrase(a)}` : "no cartão, pelo link de cada mês";
  if (a.cancelada_em) {
    const motivo = a.motivo_do_cancelamento && ehMotivoDoCancelamento(a.motivo_do_cancelamento) ? MOTIVOS_DO_CANCELAMENTO[a.motivo_do_cancelamento] : null;
    return (
      <div role="status" className="mt-2 rounded-campo bg-nevoa px-4 py-3">
        <p className="font-semibold">
          Proteção cancelada em {dataBr(hojeEmSaoPaulo(new Date(a.cancelada_em)))} {a.quem_cancelou ? QUEM_CANCELOU[a.quem_cancelou] : ""}
        </p>
        <p className="dinheiro mt-1 text-grafite">
          Plano {a.plano_nome}, {reais(a.valor_centavos)} por mês. {motivo ? `Motivo: ${motivo}.` : ""}
          {a.detalhe_do_cancelamento ? ` "${a.detalhe_do_cancelamento}"` : ""} {a.vale_ate ? `Vale até ${dataBr(a.vale_ate)}.` : ""}
          {a.reembolso_centavos ? ` Cancelada em até ${DIAS_DE_ARREPENDIMENTO} dias do pagamento: ${reais(a.reembolso_centavos)} devolvidos ao cliente.` : ""}
        </p>
      </div>
    );
  }
  // A vencida já tem o valor da troca pedida: pagá-la põe o plano novo em vigor
  const travada = vencidaNaTroca(a, cobrancas);
  return (
    <div className="mt-1 space-y-4">
      <p className="dinheiro text-grafite">
        Plano {a.plano_nome}: {reais(a.valor_centavos)} todo mês, {forma}.
        {primeiraAindaPorVir(a.primeiro_vencimento, cobrancas, hoje) ? ` A primeira vence em ${dataBr(a.primeiro_vencimento)}.` : ""}
      </p>
      {a.troca_plano_nome && a.troca_valor_centavos ? (
        <p className="dinheiro rounded-campo bg-ceu-claro px-4 py-3 text-noite">
          <strong>
            Troca pedida {a.troca_quem === "equipe" ? "no painel" : "pelo cliente"} para o plano {a.troca_plano_nome}
          </strong>
          : {reais(a.troca_valor_centavos)} por mês. Vale quando a primeira mensalidade no valor novo for paga. Até lá, vale o {a.plano_nome}.
          {travada
            ? ` A mensalidade de ${reais(travada.valor_centavos)}, vencida em ${dataBr(travada.vencimento)}, já tem o valor novo: até ela ser paga, a troca não muda nem sai.`
            : ""}
        </p>
      ) : null}
      {reembolso?.ja_devolvido && (
        <p role="alert" className="dinheiro rounded-campo bg-aurora px-4 py-3 text-noite">
          <strong>O primeiro pagamento, de {reais(reembolso.valor_centavos)}, já voltou ao cliente, e a proteção segue ativa.</strong> Se ele pediu o
          cancelamento, termine por aqui: nada é devolvido de novo.
        </p>
      )}
      <CancelarProtecao
        quem="equipe"
        acao={cancelarAProtecao.bind(null, negociacao.id)}
        valeAte={valeAteSeCancelar(a.primeiro_vencimento, cobrancas, hoje)}
        contestado={contestacaoEncurta(a.primeiro_vencimento, cobrancas, hoje)}
        reembolso={reembolso}
        de={`de ${negociacao.cliente_nome}`}
      />
    </div>
  );
}

/**
 * RF45. O caso de inadimplência: as mensalidades vencidas que entraram nele, com o link de cada
 * uma para mandar ao cliente. Quando todas forem pagas, o caso vai sozinho para a etapa de pago.
 */
export function MensalidadesDoCaso({ caso, cobrancas, venda, perfil }: {
  caso: Negociacao;
  cobrancas: Cobranca[];
  venda: { id: string; numero: number | null; conta_id: string | null; proposta: string | null };
  perfil: Perfil;
}) {
  const hoje = hojeEmSaoPaulo();
  const doCaso = cobrancas.filter((c) => c.caso_id === caso.id).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const abertas = doCaso.filter((c) => c.status === "vencida" || c.status === "pendente");
  const total = abertas.reduce((soma, c) => soma + c.valor_centavos, 0);
  // RF48: contestada no cartão, espera o banco; devolvida pelo banco, fica até alguém resolver
  const emDisputa = doCaso.filter((c) => c.status === "paga" && c.contestada_em);
  const devolvidas = doCaso.filter((c) => c.status === "estornada" && c.contestada_em);
  // Paga com um valor diferente do que devia ter: a equipe combina a diferença e marca o acerto (RF52)
  const comOutroValor = doCaso.filter(diferencaEmAberto);
  const soma = (lista: Cobranca[]) => reais(lista.reduce((s, c) => s + c.valor_centavos, 0));

  return (
    <section data-tutorial="pagamento" aria-labelledby="titulo-mensalidades">
      <h2 id="titulo-mensalidades" className="mb-4 text-2xl font-bold">Mensalidades em atraso</h2>
      {abertas.length > 0 && <AtualizarSozinho />}
      <div className="space-y-5 rounded-cartao border-2 border-linha bg-papel p-6">
        <p className="text-grafite">
          Este caso nasceu da venda do{" "}
          <Link href={`/painel/negociacoes/${venda.id}`} className="font-semibold text-indigo-forte underline underline-offset-4">
            pedido {venda.numero ?? ""}
          </Link>
          . Quando todas as mensalidades forem pagas, ele vai sozinho para a etapa de pago.
        </p>
        {abertas.length > 0 && (
          <p className="dinheiro text-lg font-bold text-perigo">
            {reais(total)} em atraso, {abertas.length} {plural(abertas.length, "mensalidade", "mensalidades")}
          </p>
        )}
        {emDisputa.length > 0 && (
          <p className="dinheiro text-perigo">
            <strong>{soma(emDisputa)} em contestação no banco do cartão.</strong> Se o banco der razão à Pantrex, essa parte se resolve sozinha.
          </p>
        )}
        {devolvidas.length > 0 && (
          <p className="dinheiro text-perigo">
            <strong>{soma(devolvidas)} devolvidos ao cliente pelo banco do cartão.</strong> Combine o pagamento com ele e mova o caso quando resolver.
          </p>
        )}
        {comOutroValor.length > 0 && (
          <p className="dinheiro text-noite">
            <strong>
              {plural(comOutroValor.length, "Uma mensalidade foi paga", `${comOutroValor.length} mensalidades foram pagas`)} com um valor diferente do
              esperado.
            </strong>{" "}
            Combine a diferença com o cliente e toque em Diferença acertada na mensalidade: com o resto em dia, o caso vai sozinho para a etapa de
            pago.
          </p>
        )}
        {abertas.length === 0 && emDisputa.length === 0 && devolvidas.length === 0 && comOutroValor.length === 0 && (
          <p className="flex items-center gap-2 font-semibold text-sucesso">
            <Icone nome="visto" /> Tudo em dia.
          </p>
        )}
        {doCaso.length > 0 && (
          // A mensalidade é da venda: paga-se na área do cliente, pelo pedido dela, ou pela proposta da venda
          <Mensalidades
            negociacao={caso}
            lista={doCaso}
            perfil={perfil}
            hoje={hoje}
            onde={venda.conta_id && venda.numero ? { area: venda.numero } : venda.proposta ? { proposta: venda.proposta } : null}
          />
        )}
      </div>
    </section>
  );
}
