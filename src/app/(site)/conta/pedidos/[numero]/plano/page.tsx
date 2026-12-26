import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ajustesDoCliente, escolhaDaProposta, montarEntrada, resumoDosPrecos } from "@/application/cotacao";
import { TituloDaPagina } from "@/components/site/titulo-da-pagina";
import { Aviso } from "@/components/ui/aviso";
import { BotaoLink } from "@/components/ui/botao";
import { ComIcone } from "@/components/ui/icone";
import { Toasts } from "@/components/ui/toast";
import { cotar } from "@/domain/motor/cotar";
import { TIPOS_DE_VEICULO, type EscolhaDoCliente } from "@/domain/negociacao";
import type { Configuracao, MarcaDaLista } from "@/domain/tipos";
import { exigirConta } from "@/infrastructure/supabase/conta";
import { fontesDoServidor } from "@/infrastructure/supabase/repositorios";
import { dataBr, ESTADOS, reais } from "@/lib/formato";
import { lerMontagem, semMontagem, type Montagem } from "./montagem";
import { Montador } from "./montador";

export const metadata: Metadata = { title: "Monte o seu plano", robots: { index: false } };

/**
 * RF56. O cliente monta o plano pela área dele, sem precisar do consultor: escolhe o plano e os
 * adicionais, vê o preço na hora e segue para a proposta, onde paga. Com a proposta ainda valendo,
 * ficam o desconto e a adesão que o consultor combinou; vencida, saem os preços de hoje.
 */
export default async function MonteOSeuPlano({ params, searchParams }: PageProps<"/conta/pedidos/[numero]/plano">) {
  const conta = await exigirConta();
  const { numero: texto } = await params;
  if (!/^\d{1,9}$/.test(texto)) notFound();
  const numero = Number(texto);
  // Quem chega da conversa do site, com a conta recém-criada
  const chegou = (await searchParams).novo === "1";
  const falar = `/conta/pedidos/${numero}/atendimentos`;

  const falhou = (e: unknown) => {
    console.error("Página de montar o plano:", e instanceof Error ? e.message : e);
    return (
      <Moldura numero={numero}>
        <Aviso tom="perigo" titulo="Os planos não carregaram agora." className="shadow-lg shadow-noite/5">
          <p>Atualize a página em alguns instantes. A sua proposta continua valendo.</p>
        </Aviso>
      </Moldura>
    );
  };

  let m: Montagem;
  try {
    m = await lerMontagem(conta.id, numero);
  } catch (e) {
    return falhou(e);
  }
  if (!m.pode) {
    if (m.motivo === "sem_pedido") notFound();
    return (
      <Moldura numero={numero}>
        <Aviso tom="neutro" titulo="Este pedido não está para montar o plano" className="shadow-lg shadow-noite/5">
          <p>{semMontagem(m)}</p>
          <BotaoLink estilo="secundario" icone="voltar" href="/conta" className="mt-4">
            Voltar para os pedidos
          </BotaoLink>
        </Aviso>
      </Moldura>
    );
  }
  let config: Configuracao, veiculos: MarcaDaLista[];
  try {
    [config, veiculos] = await Promise.all([fontesDoServidor.lerConfiguracao(), fontesDoServidor.lerVeiculosDaMarca(m.negociacao.marca)]);
  } catch (e) {
    return falhou(e);
  }

  const { negociacao: n, ultima, hoje, base, vendedor } = m;
  const calcular = (e: EscolhaDoCliente) => cotar(montarEntrada(n, ajustesDoCliente(ultima, hoje, base, e)), config, veiculos);
  // Começa de onde a proposta parou; se aquele plano já não existir, sem plano escolhido
  let escolha = escolhaDaProposta(ultima);
  let resultado = calcular(escolha);
  if (resultado.status === "erro" && escolha.plano) {
    escolha = { plano: null, adicionais: {} };
    resultado = calcular(escolha);
  }
  const vale = ultima?.status === "ok" && ultima.valida_ate !== null && ultima.valida_ate >= hoje;
  const cupom = vale ? ultima.retrato.entrada.cupom_pct : null;

  return (
    <Moldura numero={numero} falar={{ vendedor, href: falar }}>
      {chegou && (
        <Aviso tom="sucesso" titulo="A sua proposta saiu" className="shadow-lg shadow-noite/5">
          <p>A sua conta está pronta. Escolha o plano e os adicionais que quiser; depois, é só pagar pelo Pix ou pelo cartão.</p>
        </Aviso>
      )}

      <section aria-labelledby="titulo-veiculo" className="rounded-cartao border border-linha bg-papel p-5 shadow-lg shadow-noite/5 md:p-6">
        <h2 id="titulo-veiculo" className="font-titulo text-2xl font-bold">
          {n.marca} {n.modelo}
          {n.ano_modelo && <span className="dinheiro">, {n.ano_modelo}</span>}
        </h2>
        <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-grafite">
          <ComIcone nome={n.tipo}>{TIPOS_DE_VEICULO[n.tipo]}</ComIcone>
          <ComIcone nome="regionais">Roda em {ESTADOS[n.uf] ?? n.uf}</ComIcone>
          <ComIcone nome="valor">
            FIPE <strong className="dinheiro font-semibold text-noite">{reais(n.valor_fipe_centavos)}</strong>
          </ComIcone>
        </p>
        <p className="mt-4 max-w-2xl">
          {!vale && ultima?.valida_ate
            ? `A proposta anterior venceu em ${dataBr(ultima.valida_ate)}. Estes são os preços de hoje, da tabela da Pantrex.`
            : cupom
              ? `Os preços já têm o desconto de ${cupom}% que ${vendedor} combinou com você, como na sua proposta.`
              : "Os preços são os da sua proposta, com a tabela da Pantrex."}{" "}
          Se algum dado do veículo estiver errado, fale com {vendedor} antes de pagar.
        </p>
      </section>

      <Montador
        numero={numero}
        escolhaInicial={escolha}
        calculoInicial={{ resultado, resumo: resumoDosPrecos(resultado) }}
        conflitos={Object.fromEntries(config.adicionais.map((a) => [a.id, a.conflita_com]))}
        vendedor={vendedor}
        falar={falar}
      />
    </Moldura>
  );
}

/** O título, a volta para os pedidos e o espaço dos cartões, iguais aos da área do cliente */
function Moldura({ numero, falar, children }: { numero: number; falar?: { vendedor: string; href: string }; children: React.ReactNode }) {
  return (
    <>
      <TituloDaPagina titulo="Monte o seu plano">
        Pedido nº {numero}. Escolha o plano e os adicionais: o preço sai na hora, e você paga pelo Pix ou pelo cartão.
      </TituloDaPagina>
      <div className="relative mx-auto -mt-12 max-w-6xl space-y-6 px-3 pb-16 md:-mt-16">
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
