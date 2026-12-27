"use client";

import { useRef, useState, useTransition } from "react";
import { CartaoDoPlano } from "@/components/cotacao/cartao-do-plano";
import { Aviso } from "@/components/ui/aviso";
import { Botao, BotaoLink } from "@/components/ui/botao";
import { avisar, fecharErros, tentar } from "@/components/ui/toast";
import type { EscolhaDoCliente } from "@/domain/negociacao";
import type { ResultadoDaCotacao } from "@/domain/tipos";
import { dataBr, reais } from "@/lib/formato";
import { calcularMeuPlano, gerarMeuPlano } from "./acoes";

/**
 * RF56. A montagem do plano pela área do cliente: a mesma comparação que o consultor vê na cotação,
 * com o plano e os adicionais para marcar. Guarda a escolha e mostra o que o servidor calculou; nenhum
 * preço é feito aqui.
 */
export function Montador({ numero, escolhaInicial, calculoInicial, conflitos, vendedor, falar }: {
  numero: number;
  escolhaInicial: EscolhaDoCliente;
  calculoInicial: { resultado: ResultadoDaCotacao; resumo: string };
  conflitos: Record<string, string[]>;
  /** O primeiro nome de quem atende */
  vendedor: string;
  /** Os atendimentos do pedido */
  falar: string;
}) {
  const [escolha, setEscolha] = useState(escolhaInicial);
  const [calculo, setCalculo] = useState(calculoInicial);
  const [recado, setRecado] = useState("");
  const [calculando, iniciarCalculo] = useTransition();
  const [gerando, iniciarGeracao] = useTransition();
  const ultimoPedido = useRef(0);
  /** Mesma escolha, mesma chave: clique repetido não grava duas propostas */
  const chave = useRef({ de: "", valor: "" });

  const { resultado } = calculo;

  const recalcular = (nova: EscolhaDoCliente) => {
    const meu = ++ultimoPedido.current;
    iniciarCalculo(async () => {
      const r = await tentar(() => calcularMeuPlano(numero, nova));
      // Chegou tarde: já há uma escolha mais nova
      if (meu !== ultimoPedido.current) return;
      if ("falha" in r) return avisar(r.falha);
      if (!("resultado" in r)) return avisar(r.erro ?? "");
      fecharErros();
      if (r.resultado.status === "erro" && r.resultado.codigo === "plano_indisponivel") {
        setRecado("O plano que estava escolhido não está mais disponível para o seu veículo. Escolha outro.");
        const semPlano = { ...nova, plano: null };
        setEscolha(semPlano);
        return recalcular(semPlano);
      }
      setCalculo(r);
    });
  };

  const mudar = (parte: Partial<EscolhaDoCliente>) => {
    const nova = { ...escolha, ...parte };
    setEscolha(nova);
    setRecado("");
    recalcular(nova);
  };

  const marcar = (plano: string, adicional: string, marcado: boolean) => {
    const rivais = conflitos[adicional] ?? [];
    const outros = (escolha.adicionais[plano] ?? []).filter((a) => a !== adicional && !(marcado && rivais.includes(a)));
    mudar({ adicionais: { ...escolha.adicionais, [plano]: marcado ? [...outros, adicional] : outros } });
  };

  const seguir = () => {
    const de = JSON.stringify(escolha);
    if (chave.current.de !== de) chave.current = { de, valor: crypto.randomUUID() };
    fecharErros();
    iniciarGeracao(async () => {
      const r = await tentar(() => gerarMeuPlano(numero, escolha, chave.current.valor, calculo.resumo));
      avisar(r.erro ?? "");
      if ("novo" in r && r.novo) setCalculo(r.novo);
    });
  };

  if (resultado.status === "erro") {
    return (
      <Aviso tom="perigo" titulo="Não deu para montar o plano agora" className="shadow-lg shadow-noite/5">
        <p>Os preços deste pedido não saíram. {vendedor} confere com você.</p>
        <BotaoLink estilo="secundario" icone="conversa" href={falar} className="mt-4">
          Falar com {vendedor}
        </BotaoLink>
      </Aviso>
    );
  }
  if (resultado.status === "fora_da_tabela") {
    return (
      <Aviso tom="atencao" titulo="O seu veículo saiu da nossa tabela de preços" className="shadow-lg shadow-noite/5">
        <p>Fale com {vendedor} para ver o que dá para fazer com este pedido.</p>
        <BotaoLink estilo="secundario" icone="conversa" href={falar} className="mt-4">
          Falar com {vendedor}
        </BotaoLink>
      </Aviso>
    );
  }

  const planos = resultado.planos;
  const escolhido = planos.find((p) => p.selecionado);
  const destaques = new Set(planos.flatMap((p) => p.servicos).filter((s) => !planos.every((p) => p.servicos.includes(s))));
  const atualizando = calculando;

  return (
    <div className="pb-44 md:pb-28">
      <div className="space-y-5">
        <p className="max-w-3xl px-2">
          Em qualquer plano, a participação é de <strong className="dinheiro">{reais(resultado.participacao.valor_centavos)}</strong>
          {resultado.participacao.bps !== null && ` (${(resultado.participacao.bps / 100).toLocaleString("pt-BR")}% da FIPE)`}: você só paga se
          precisar acionar a proteção.
          {resultado.cobra_rastreador && <strong className="block">O seu veículo precisa de rastreador instalado.</strong>}
        </p>
        {recado && <Aviso tom="atencao">{recado}</Aviso>}
        <div
          role="radiogroup"
          aria-label="Planos para o seu veículo"
          aria-busy={atualizando}
          className={`grid items-stretch gap-5 ${planos.length > 1 ? "md:grid-cols-2" : "max-w-md"} ${planos.length > 2 ? "xl:grid-cols-3" : ""}`}
        >
          {planos.map((p) => (
            <CartaoDoPlano
              key={p.plano}
              plano={p}
              escolhido={escolha.plano === p.plano}
              marcados={escolha.adicionais[p.plano] ?? []}
              atualizando={atualizando}
              destaques={destaques}
              conflitos={conflitos}
              aoEscolher={() => mudar({ plano: p.plano })}
              aoMarcar={(a, marcado) => marcar(p.plano, a, marcado)}
            />
          ))}
        </div>
      </div>

      {/* data-barra-fixa tira da frente o botão redondo dos cookies, que tapava o botão desta barra */}
      <div data-barra-fixa className="fixed inset-x-0 bottom-0 z-10 border-t border-linha bg-papel">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-4 py-3 md:px-8 md:py-4">
          <div aria-live="polite" className={`suave min-w-0 ${atualizando ? "opacity-50" : ""}`}>
            {escolhido && escolha.plano ? (
              <p>
                <strong>{escolhido.nome}</strong>: <strong className="dinheiro text-lg">{reais(escolhido.mensalidade_final_centavos)}</strong> por mês
                <span className="dinheiro block text-sm text-grafite">
                  Hoje: adesão {reais(escolhido.adesao_final_centavos)} e a 1ª mensalidade. Vale até {dataBr(resultado.valida_ate)}.
                </span>
              </p>
            ) : (
              <p>
                Escolha um plano para seguir.
                <span className="block text-sm text-grafite">Os adicionais de cada plano ficam logo abaixo do preço dele.</span>
              </p>
            )}
          </div>
          <Botao
            estilo="destaque"
            icone="cotacoes"
            ocupado={gerando}
            disabled={atualizando || !escolha.plano}
            onClick={seguir}
            className="max-sm:w-full"
          >
            {escolha.plano ? "Ver a proposta e pagar" : "Escolha um plano"}
          </Botao>
        </div>
      </div>
    </div>
  );
}
