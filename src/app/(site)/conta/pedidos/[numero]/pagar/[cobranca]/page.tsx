import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { pagarComCartao } from "@/app/(site)/conta/cartao";
import { PagarNoCartao } from "@/components/pagamento/cartao";
import { SeguirDepoisDePagar } from "@/components/pagamento/depois-de-pagar";
import { AcompanharPagamento, QrCodeDoPix } from "@/components/pagamento/pix";
import { TituloDaPagina } from "@/components/site/titulo-da-pagina";
import { Aviso } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { ComOrdinais } from "@/components/ui/ordinais";
import { diasDeAtraso, noMeioDaFrase, type Cobranca } from "@/domain/cobranca";
import { areaDepoisDePagar, caminhoDoPagamento } from "@/domain/conta";
import { asaas } from "@/infrastructure/asaas";
import { cobrancaParaPagar, obterConta, type CobrancaParaPagar } from "@/infrastructure/supabase/conta";
import { dataBr, hojeEmSaoPaulo, plural, reais } from "@/lib/formato";

export const metadata: Metadata = { title: "Pagar", robots: { index: false } };

// O cartão vai à operadora, que pode levar até 30 s para responder
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O dia de um instante, no calendário de São Paulo */
const diaDe = (iso: string) => dataBr(hojeEmSaoPaulo(new Date(iso)));

/**
 * RF57. Onde o cliente paga uma cobrança sem sair da Pantrex: o Pix pelo QR Code ou pelo copia e cola,
 * ou o cartão digitado aqui mesmo. É o "Pagar" da área do cliente e o link que o consultor manda pelo
 * WhatsApp. Lida com a conta logada: o endereço de uma cobrança de outra pessoa dá "não encontrado".
 */
export default async function PagarACobranca({ params }: PageProps<"/conta/pedidos/[numero]/pagar/[cobranca]">) {
  const { numero: texto, cobranca: id } = await params;
  if (!/^\d{1,9}$/.test(texto) || !UUID.test(id)) notFound();
  const numero = Number(texto);
  const conta = await obterConta();
  // O link chega pelo WhatsApp: quem ainda não entrou passa pelo login e volta para cá
  if (!conta) redirect(`/conta/entrar?para=${encodeURIComponent(caminhoDoPagamento(numero, id))}`);

  let achada: CobrancaParaPagar | null;
  try {
    achada = await cobrancaParaPagar(conta.id, numero, id);
  } catch (e) {
    console.error("Página de pagar:", e instanceof Error ? e.message : e);
    return (
      <Moldura numero={numero}>
        <Aviso tom="perigo" titulo="O pagamento não carregou agora." className="shadow-lg shadow-noite/5">
          <p>Atualize a página em alguns instantes. Nada do que você já pagou se perdeu.</p>
        </Aviso>
      </Moldura>
    );
  }
  if (!achada) notFound();

  const { cobranca: c, proposta } = achada;
  const hoje = hojeEmSaoPaulo();
  const venceu = c.status === "vencida" || (c.status === "pendente" && c.vencimento < hoje);
  // A mensalidade vencida ainda se paga; a adesão, só até o fim do prazo, que é o da proposta
  const aberta = c.status === "pendente" || (c.status === "vencida" && c.tipo === "mensalidade");
  const prazoAcabou = c.tipo === "primeira" && c.vencimento < hoje;

  return (
    <Moldura numero={numero}>
      <SeguirDepoisDePagar pago={c.status === "paga"} destino={areaDepoisDePagar(numero)} texto="Abrindo a sua área do cliente, onde fica o comprovante." />
      <section aria-labelledby="titulo-cobranca" className="rounded-cartao border border-linha bg-papel p-5 shadow-lg shadow-noite/5 md:p-6">
        <h2 id="titulo-cobranca" className="font-titulo text-2xl font-bold">
          {c.tipo === "primeira" ? <ComOrdinais>Adesão e 1ª mensalidade</ComOrdinais> : "Mensalidade"}
        </h2>
        {c.plano_nome && <p className="mt-1 text-grafite">Plano {c.plano_nome}</p>}
        <p className="dinheiro mt-4 text-4xl font-bold">{reais(c.valor_centavos)}</p>
        <p className="dinheiro mt-1 text-grafite">
          {c.status === "paga" && c.paga_em
            ? `Paga em ${diaDe(c.paga_em)}, ${noMeioDaFrase(c)}`
            : venceu
              ? `Venceu em ${dataBr(c.vencimento)}, há ${diasDeAtraso(c.vencimento, hoje)} ${plural(diasDeAtraso(c.vencimento, hoje), "dia", "dias")}`
              : `Vence em ${dataBr(c.vencimento)}`}
        </p>
      </section>

      {c.status === "paga" ? (
        <Aviso tom="sucesso" titulo="Pagamento recebido" className="shadow-lg shadow-noite/5">
          <p>Não precisa mandar comprovante: ele fica nos seus pagamentos.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <BotaoLink estilo="secundario" icone="recibo" href={`/conta/pedidos/${numero}`}>
              Ver os pagamentos
            </BotaoLink>
            {c.comprovante && (
              <a
                href={c.comprovante}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 px-2 font-semibold text-indigo-forte underline-offset-4 hover:underline"
              >
                <Icone nome="recibo" className="size-4" /> Comprovante
              </a>
            )}
          </div>
        </Aviso>
      ) : !aberta || prazoAcabou ? (
        <Aviso tom="neutro" titulo={prazoAcabou && aberta ? "O prazo deste pagamento terminou" : "Esta cobrança não está mais em aberto"} className="shadow-lg shadow-noite/5">
          <p>
            {prazoAcabou && aberta
              ? `Ele valia até ${dataBr(c.vencimento)}, junto com a proposta. Na proposta, gere outro com os preços de hoje.`
              : "Ela foi cancelada ou trocada por outra. As cobranças em aberto ficam nos seus pagamentos."}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {prazoAcabou && aberta && proposta && (
              <BotaoLink icone="cotacoes" href={`/p/${proposta}`}>
                Abrir a proposta
              </BotaoLink>
            )}
            <BotaoLink estilo="secundario" icone="recibo" href={`/conta/pedidos/${numero}`}>
              Ver os pagamentos
            </BotaoLink>
          </div>
        </Aviso>
      ) : c.forma === "cartao" ? (
        <section aria-labelledby="titulo-cartao" className="rounded-cartao border-2 border-indigo bg-papel p-5 shadow-lg shadow-noite/5 md:p-6">
          <h2 id="titulo-cartao" className="flex items-center gap-2 text-xl font-bold">
            <Icone nome="cartao" className="size-6 text-indigo" /> Pague no cartão
          </h2>
          <div className="mt-5">
            <PagarNoCartao valor_centavos={c.valor_centavos} pagar={pagarComCartao.bind(null, numero, c.id)} />
          </div>
        </section>
      ) : (
        <PagueComPix c={c} />
      )}
    </Moldura>
  );
}

/** O Pix da cobrança. O da mensalidade, o Asaas cria sozinho: o QR Code vem dele na hora */
async function PagueComPix({ c }: { c: Cobranca }) {
  let qr = c.pix_copia_e_cola ? { copia_e_cola: c.pix_copia_e_cola, imagem: c.pix_imagem } : null;
  if (!qr) {
    try {
      qr = await asaas.lerQrCode(c.asaas_id);
    } catch (e) {
      console.error("QR Code da mensalidade:", e instanceof Error ? e.message : e);
    }
  }
  return (
    <section aria-labelledby="titulo-pix" className="rounded-cartao border-2 border-indigo bg-papel p-5 shadow-lg shadow-noite/5 md:p-6">
      <h2 id="titulo-pix" className="flex items-center gap-2 text-xl font-bold">
        <Icone nome="pix" className="size-6 text-indigo" /> Pague com Pix
      </h2>
      <div className="mt-5">
        {qr ? (
          <QrCodeDoPix codigo={qr.copia_e_cola} imagem={qr.imagem} />
        ) : (
          <p role="alert" className="font-medium text-perigo">
            O QR Code não veio agora. Atualize a página em alguns instantes.
          </p>
        )}
      </div>
      <p className="mt-5 text-sm text-grafite">Assim que o pagamento cair, esta página mostra a confirmação. Não precisa mandar comprovante.</p>
      <AcompanharPagamento />
    </section>
  );
}

/** O título, a volta para os pagamentos e o espaço dos cartões, iguais aos da área do cliente */
function Moldura({ numero, children }: { numero: number; children: React.ReactNode }) {
  return (
    <>
      <TituloDaPagina titulo="Pagar">Pedido nº {numero}. Pague no Pix ou no cartão, aqui mesmo, sem sair da Pantrex.</TituloDaPagina>
      <div className="relative mx-auto -mt-12 max-w-2xl space-y-6 px-3 pb-16 md:-mt-16">
        {children}
        <div className="px-2">
          <BotaoLink estilo="discreto" icone="voltar" href={`/conta/pedidos/${numero}`}>
            Voltar para os pagamentos
          </BotaoLink>
        </div>
      </div>
    </>
  );
}
