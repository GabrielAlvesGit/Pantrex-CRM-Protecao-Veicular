import Link from "next/link";
import { AtualizarSozinho, BotaoDeAcao, BotaoDeCobrar, BotaoDeCopiarPix } from "@/components/painel/pagamento";
import { Icone } from "@/components/ui/icone";
import {
  diasDeAtraso,
  pagosAConferir,
  pixQueFechou,
  type Assinatura,
  type Cobranca,
  type MotivoParaConferir,
  type SituacaoDaCobranca,
} from "@/domain/cobranca";
import { primeiroNome } from "@/domain/conversa";
import type { Cotacao, Negociacao } from "@/domain/negociacao";
import { linkDaProposta } from "@/infrastructure/site";
import type { Perfil } from "@/infrastructure/supabase/sessao";
import { dataBr, hojeEmSaoPaulo, linkDoWhatsapp, plural, reais } from "@/lib/formato";
import { aceitar, cobrar, prepararPix, programar, simular } from "../pix";

const acoesDoPix = { preparar: prepararPix, cobrar };

const SITUACAO: Record<SituacaoDaCobranca, [texto: string, tom: string]> = {
  pendente: ["Aguardando", "bg-ceu-claro text-indigo-fundo"],
  paga: ["Paga", "bg-sucesso-claro text-sucesso"],
  vencida: ["Vencida", "bg-perigo-claro text-perigo"],
  cancelada: ["Cancelada", "bg-nevoa text-grafite"],
  estornada: ["Devolvida", "bg-aurora text-noite"],
};

const A_CONFERIR: [texto: string, tom: string] = ["A conferir", "bg-aurora text-noite"];

/** Por que o pagamento não fechou a venda sozinho, nas palavras de quem decide */
const POR_QUE: Record<MotivoParaConferir, string> = {
  dobro: "Chegou depois de outro pagamento desta venda.",
  cancelado: "O Pix tinha sido cancelado.",
  antigo: "O Pix era de uma proposta antiga, e o cliente já tem uma mais nova.",
  fora_da_validade: "Foi pago depois da validade da proposta, quando o preço já não valia.",
};

const dataDoPagamento = (c: Cobranca) => (c.paga_em ? dataBr(hojeEmSaoPaulo(new Date(c.paga_em))) : "");

const Selo = ({ c, hoje }: { c: Cobranca; hoje: string }) => {
  // O aviso de vencida do Asaas chega um pouco depois do dia: a tela não espera por ele
  const venceu = c.status === "vencida" || (c.status === "pendente" && c.vencimento < hoje);
  const [texto, tom] = c.status === "paga" && c.conferir ? A_CONFERIR : venceu ? SITUACAO.vencida : SITUACAO[c.status];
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

/** A mensagem da mensalidade em aberto, com o link do Asaas, que mostra o Pix */
function cobrancaPeloWhatsapp(n: Negociacao, c: Cobranca, vendedor: string) {
  if (!c.link) return null;
  return linkDoWhatsapp(
    n.cliente_celular,
    [
      `Olá, ${primeiroNome(n.cliente_nome)}! Aqui é ${vendedor}, da Pantrex.`,
      `A mensalidade de ${reais(c.valor_centavos)} da sua proteção, com vencimento em ${dataBr(c.vencimento)}, está em aberto. Dá para pagar pelo Pix neste link:`,
      c.link,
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
function Mensalidades({ negociacao, lista, perfil, hoje }: { negociacao: Negociacao; lista: Cobranca[]; perfil: Perfil; hoje: string }) {
  return (
    <ul className="divide-y divide-linha border-y border-linha">
      {lista.map((c) => {
        const whatsapp = c.status === "pendente" || c.status === "vencida" ? cobrancaPeloWhatsapp(negociacao, c, perfil.nome) : null;
        const atraso = c.status === "vencida" || (c.status === "pendente" && c.vencimento < hoje) ? diasDeAtraso(c.vencimento, hoje) : 0;
        return (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3">
            <span>
              <strong className="dinheiro">{reais(c.valor_centavos)}</strong>
              <span className="dinheiro block text-sm text-grafite">
                {c.status === "paga"
                  ? `Venceu em ${dataBr(c.vencimento)}, paga em ${dataDoPagamento(c)}`
                  : atraso
                    ? `Venceu em ${dataBr(c.vencimento)}, há ${atraso} ${plural(atraso, "dia", "dias")}`
                    : `Vence em ${dataBr(c.vencimento)}`}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-3">
              <Selo c={c} hoje={hoje} />
              {whatsapp && <LinkDoWhatsapp href={whatsapp} />}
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
            `O Pix do plano ${pendente.plano_nome} está pronto: ${reais(pendente.valor_centavos)}, com a adesão e a 1ª mensalidade. Dá para pagar pela sua proposta, com o QR Code ou o copia e cola:`,
            linkDaProposta(propostaDoPix.token),
            `Vence em ${dataBr(pendente.vencimento)}.`,
          ].join("\n\n"),
        )
      : null;

  return (
    <section aria-labelledby="titulo-pagamento">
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
              {reais(paga.valor_centavos)} pelo Pix: a adesão e a 1ª mensalidade do plano {paga.plano_nome}.
            </p>
            {aMais.length > 0 && (
              <p role="alert" className="dinheiro mt-3 rounded-campo bg-perigo-claro px-4 py-3 text-perigo">
                <strong>Chegou mais de um pagamento do Pix.</strong> Devolva pelo Asaas {plural(aMais.length, "o que veio", "os que vieram")} a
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
                <strong className="dinheiro">Pix de {reais(pendente.valor_centavos)}, plano {pendente.plano_nome}</strong>
              </p>
              <p className="mt-1 text-grafite">
                Vence em {dataBr(pendente.vencimento)}. Quando o pagamento cair, a negociação vai sozinha para a venda.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {pixPeloWhatsapp && <LinkDoWhatsapp href={pixPeloWhatsapp} destaque />}
              {pendente.pix_copia_e_cola && <BotaoDeCopiarPix codigo={pendente.pix_copia_e_cola} />}
              {pendente.link && (
                <a href={pendente.link} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 px-2 font-semibold text-indigo-forte underline-offset-4 hover:underline">
                  <Icone nome="externo" /> Abrir no Asaas
                </a>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-linha pt-4">
              <BotaoDeCobrar negociacao={negociacao.id} cliente={negociacao.cliente_nome} acoes={acoesDoPix} rotulo="Trocar o plano do Pix" estilo="secundario" />
              {admin && <Simular negociacao={negociacao.id} c={pendente} hoje={hoje} />}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-grafite">
              {ultimo
                ? ultimo.status === "estornada"
                  ? `O pagamento de ${reais(ultimo.valor_centavos)} foi devolvido ao cliente.`
                  : ultimo.status === "cancelada"
                    ? `O Pix de ${reais(ultimo.valor_centavos)} foi cancelado. Nenhum Pix em aberto.`
                    : `O Pix de ${reais(ultimo.valor_centavos)} venceu em ${dataBr(ultimo.vencimento)} sem pagamento.`
                : "Nenhum Pix gerado ainda. Quando o cliente escolher o plano na proposta, o Pix aparece aqui."}
            </p>
            <BotaoDeCobrar negociacao={negociacao.id} cliente={negociacao.cliente_nome} acoes={acoesDoPix} rotulo={ultimo ? "Gerar outro Pix" : "Cobrar pelo Pix"} />
          </div>
        )}

        {paga && (
          <div className="border-t border-linha pt-5">
            <h3 className="text-lg font-bold">Mensalidade</h3>
            {assinatura ? (
              <p className="dinheiro mt-1 text-grafite">
                {reais(assinatura.valor_centavos)} todo mês, cobrada pelo Asaas. A primeira vence em {dataBr(assinatura.primeiro_vencimento)}.
              </p>
            ) : (
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-3">
                <p className="text-grafite">A mensalidade ainda não está programada no Asaas.</p>
                <BotaoDeAcao icone="calendario" rotulo="Programar a mensalidade" acao={programar.bind(null, negociacao.id)} />
              </div>
            )}
            {mensalidades.length > 0 && (
              <div className="mt-4">
                <Mensalidades negociacao={negociacao} lista={mensalidades} perfil={perfil} hoje={hoje} />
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

/**
 * RF45. O caso de inadimplência: as mensalidades vencidas que entraram nele, com o link de cada
 * uma para mandar ao cliente. Quando todas forem pagas, o caso vai sozinho para a etapa de pago.
 */
export function MensalidadesDoCaso({ caso, cobrancas, venda, perfil }: {
  caso: Negociacao;
  cobrancas: Cobranca[];
  venda: { id: string; numero: number | null };
  perfil: Perfil;
}) {
  const hoje = hojeEmSaoPaulo();
  const doCaso = cobrancas.filter((c) => c.caso_id === caso.id).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const abertas = doCaso.filter((c) => c.status === "vencida" || c.status === "pendente");
  const total = abertas.reduce((soma, c) => soma + c.valor_centavos, 0);

  return (
    <section aria-labelledby="titulo-mensalidades">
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
        {abertas.length > 0 ? (
          <p className="dinheiro text-lg font-bold text-perigo">
            {reais(total)} em atraso, {abertas.length} {plural(abertas.length, "mensalidade", "mensalidades")}
          </p>
        ) : (
          <p className="flex items-center gap-2 font-semibold text-sucesso">
            <Icone nome="visto" /> Tudo em dia.
          </p>
        )}
        {doCaso.length > 0 && <Mensalidades negociacao={caso} lista={doCaso} perfil={perfil} hoje={hoje} />}
      </div>
    </section>
  );
}
