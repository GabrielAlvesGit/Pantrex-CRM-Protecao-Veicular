"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import { Botao } from "@/components/ui/botao";
import { Entrada } from "@/components/ui/campo";
import { Dialogo } from "@/components/ui/dialogo";
import { Icone } from "@/components/ui/icone";
import { avisar, fazer, tentar } from "@/components/ui/toast";
import { lerCpf, type PixFeito, type PreparoDoPix } from "@/domain/cobranca";
import { dataBr, reais } from "@/lib/formato";
import type { Retorno } from "@/lib/formulario";

export type AcaoDePreparar = (negociacao: string) => Promise<Retorno & { preparo?: PreparoDoPix }>;
export type AcaoDeCobrar = (negociacao: string, plano: string, cpf: string, etapa?: string) => Promise<Retorno & { feito?: PixFeito }>;

/** As duas ações do servidor, passadas de quem monta a tela */
export interface AcoesDoPix {
  preparar: AcaoDePreparar;
  cobrar: AcaoDeCobrar;
}

/** 123.456.789-01, enquanto a pessoa digita */
export function cpfComMascara(texto: string) {
  const n = texto.replace(/\D/g, "").slice(0, 11);
  const inicio = [n.slice(0, 3), n.slice(3, 6), n.slice(6, 9)].filter(Boolean).join(".");
  return n.length > 9 ? `${inicio}-${n.slice(9)}` : inicio;
}

/** Copia o código do Pix e conta no aviso do canto */
export async function copiarCodigoPix(codigo: string) {
  try {
    await navigator.clipboard.writeText(codigo);
    avisar("Código Pix copiado. É só colar na conversa.", "sucesso");
  } catch {
    avisar("O navegador não deixou copiar. Abra a proposta e copie o código de lá.");
  }
}

/**
 * RF44. Cobrar pelo Pix: o vendedor escolhe o plano da última cotação e, se o Asaas ainda não
 * conhece o cliente, informa o CPF. Ao mover para a etapa do Pix, a janela abre sozinha; dá para
 * mover sem gerar, quando o cliente paga de outro jeito.
 */
export function CobrarPeloPix(props: {
  negociacao: string;
  cliente: string;
  /** A etapa escolhida ao mover. Sem ela, a janela só gera o Pix, e a negociação anda sozinha */
  etapa?: { id: string; texto: string };
  aberto: boolean;
  aoFechar: () => void;
  aoMoverSemPix?: () => Promise<Retorno>;
  acoes: AcoesDoPix;
}) {
  // O conteúdo só existe com a janela aberta: cada abertura começa do zero
  return (
    <Dialogo aberto={props.aberto} titulo="Cobrar pelo Pix" aoFechar={props.aoFechar}>
      <Conteudo {...props} />
    </Dialogo>
  );
}

function Conteudo({ negociacao, cliente, etapa, aoFechar, aoMoverSemPix, acoes }: Parameters<typeof CobrarPeloPix>[0]) {
  const [preparo, setPreparo] = useState<PreparoDoPix | null>(null);
  const [falhou, setFalhou] = useState("");
  const [plano, setPlano] = useState("");
  const [cpf, setCpf] = useState("");
  const [erros, setErros] = useState<{ cpf?: string; geral?: string }>({});
  const [feito, setFeito] = useState<PixFeito | null>(null);
  const [ocupado, iniciar] = useTransition();
  const { preparar, cobrar } = acoes;

  useEffect(() => {
    let valendo = true;
    tentar(() => preparar(negociacao)).then((r) => {
      if (!valendo) return;
      const p = "preparo" in r ? r.preparo : undefined;
      if (!p) return setFalhou(r.erro ?? "Não deu para abrir a cobrança agora. Tente de novo.");
      setPreparo(p);
      if (p.pronto) setPlano(p.pendente?.plano ?? p.planos.find((x) => x.escolhido)?.plano ?? p.planos[0]?.plano ?? "");
    });
    return () => {
      valendo = false;
    };
  }, [negociacao, preparar]);

  function gerar(e: FormEvent) {
    e.preventDefault();
    if (!preparo?.pronto) return;
    if (!plano) return setErros({ geral: "Escolha o plano." });
    if (preparo.pedeCpf && !lerCpf(cpf)) return setErros({ cpf: cpf.trim() ? "Confira o CPF: os números não batem." : "Informe o CPF de quem vai pagar." });
    setErros({});
    iniciar(async () => {
      const r = await tentar(() => cobrar(negociacao, plano, preparo.pedeCpf ? cpf : "", etapa?.id));
      const pronto = "feito" in r ? r.feito : undefined;
      if (pronto) {
        setFeito(pronto);
        if (pronto.aviso) avisar(pronto.aviso);
        return;
      }
      setErros({ cpf: r.erros?.cpf, geral: r.erro ?? (r.erros?.cpf ? undefined : Object.values(r.erros ?? {})[0]) });
    });
  }

  function moverSemPix() {
    if (!aoMoverSemPix || !etapa) return;
    iniciar(async () => {
      if (await fazer(aoMoverSemPix, `${cliente} foi para ${etapa.texto}, sem Pix.`)) aoFechar();
    });
  }

  const semPix = aoMoverSemPix && etapa && (
    <Botao estilo="discreto" disabled={ocupado} onClick={moverSemPix}>
      Mover sem gerar o Pix
    </Botao>
  );

  if (feito) {
    return (
      <div className="space-y-5">
        <div className="rounded-cartao bg-sucesso-claro px-5 py-4 text-sucesso">
          <p className="flex items-center gap-2 font-semibold">
            <Icone nome="visto" /> {feito.novo ? "Pix gerado" : "O Pix que já estava gerado continua valendo"}
          </p>
          <p className="dinheiro">
            {reais(feito.valor_centavos)}, plano {feito.plano_nome}. Vence em {dataBr(feito.vencimento)}.
          </p>
        </div>
        <p className="text-grafite">O Pix aparece na proposta de {cliente}. Quando o pagamento cair, a negociação vai sozinha para a venda.</p>
        <div className="flex flex-wrap gap-3">
          <a href={feito.whatsapp} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-sol px-6 font-semibold text-noite hover:bg-sol-claro">
            <Icone nome="conversa" /> Enviar pelo WhatsApp
          </a>
          {feito.copia_e_cola && (
            <Botao estilo="secundario" icone="copiar" onClick={() => copiarCodigoPix(feito.copia_e_cola ?? "")}>
              Copiar o código Pix
            </Botao>
          )}
        </div>
        <div className="flex justify-end">
          <Botao estilo="discreto" onClick={aoFechar}>Pronto</Botao>
        </div>
      </div>
    );
  }

  const motivo = falhou || (preparo && !preparo.pronto ? preparo.motivo : "");
  if (motivo) {
    return (
      <div className="space-y-5">
        <p role={falhou ? "alert" : undefined} className={falhou ? "font-medium text-perigo" : undefined}>{motivo}</p>
        <div className="flex flex-wrap justify-end gap-3">
          {semPix}
          <Botao estilo="secundario" onClick={aoFechar}>Fechar</Botao>
        </div>
      </div>
    );
  }

  if (!preparo?.pronto) {
    return (
      <p role="status" className="flex items-center gap-3 text-grafite">
        <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
        Buscando os planos da última cotação…
      </p>
    );
  }

  return (
    <form onSubmit={gerar} noValidate className="space-y-5">
      <p className="text-grafite">
        O Pix cobra a adesão e a 1ª mensalidade de {cliente}. Depois do pagamento, a mensalidade passa a vencer todo mês no Asaas.
      </p>
      <fieldset>
        <legend className="mb-2 font-medium">Plano</legend>
        <div className="space-y-2">
          {preparo.planos.map((p) => (
            <label
              key={p.plano}
              className="suave flex cursor-pointer items-start justify-between gap-4 rounded-campo border border-linha p-3 hover:border-indigo has-checked:border-indigo-forte has-checked:bg-ceu-claro has-focus-visible:outline-3 has-focus-visible:outline-sol"
            >
              <span className="flex items-start gap-3">
                <input type="radio" name="plano" value={p.plano} checked={plano === p.plano} onChange={() => setPlano(p.plano)} className="mt-1 size-4 accent-indigo-forte" />
                <span>
                  <strong>{p.plano_nome}</strong>
                  {p.escolhido && <span className="ml-2 text-sm text-grafite">escolhido na cotação</span>}
                  <span className="dinheiro block text-sm text-grafite">
                    Adesão {reais(p.adesao_centavos)} + 1ª mensalidade {reais(p.mensalidade_centavos)}
                  </span>
                </span>
              </span>
              <strong className="dinheiro whitespace-nowrap">{reais(p.total_centavos)}</strong>
            </label>
          ))}
        </div>
      </fieldset>
      {preparo.pendente && (
        <p className="text-sm text-grafite">
          {preparo.pendente.forma === "cartao" ? (
            <>
              O cliente escolheu pagar no cartão: {reais(preparo.pendente.valor_centavos)} do plano {preparo.pendente.plano_nome}, até{" "}
              {dataBr(preparo.pendente.vencimento)}. Gerar o Pix cancela a cobrança no cartão.
            </>
          ) : (
            <>
              Já há um Pix de {reais(preparo.pendente.valor_centavos)} do plano {preparo.pendente.plano_nome}, que vence em {dataBr(preparo.pendente.vencimento)}.
              {" "}No mesmo plano, ele é reaproveitado; em outro, é cancelado.
            </>
          )}
        </p>
      )}
      {preparo.pedeCpf && (
        <Entrada
          rotulo="CPF de quem vai pagar"
          name="cpf"
          inputMode="numeric"
          autoComplete="off"
          placeholder="000.000.000-00"
          maxLength={14}
          value={cpf}
          onChange={(e) => setCpf(cpfComMascara(e.target.value))}
          erro={erros.cpf}
          ajuda="Vai só para o Asaas, que emite o Pix. O sistema não guarda."
        />
      )}
      {erros.geral && <p role="alert" className="font-medium text-perigo">{erros.geral}</p>}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {semPix}
        <Botao estilo="secundario" disabled={ocupado} onClick={aoFechar}>Cancelar</Botao>
        <Botao type="submit" icone="pix" ocupado={ocupado}>
          {etapa ? "Gerar o Pix e mover" : "Gerar o Pix"}
        </Botao>
      </div>
    </form>
  );
}
