"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type FormEvent } from "react";
import { Botao } from "@/components/ui/botao";
import { Entrada } from "@/components/ui/campo";
import { Icone } from "@/components/ui/icone";
import { lerCpf, type PrimeiraCobranca } from "@/domain/cobranca";
import { reais } from "@/lib/formato";
import { quererPlano } from "./acoes";

/** 123.456.789-01, enquanto a pessoa digita */
function comMascara(texto: string) {
  const n = texto.replace(/\D/g, "").slice(0, 11);
  const inicio = [n.slice(0, 3), n.slice(3, 6), n.slice(6, 9)].filter(Boolean).join(".");
  return n.length > 9 ? `${inicio}-${n.slice(9)}` : inicio;
}

/**
 * RF44. O cliente escolhe o plano e gera o Pix ali mesmo. Os valores chegam prontos do servidor;
 * daqui sai só o plano e, se o Asaas ainda não conhece o cliente, o CPF.
 */
export function QueroEstePlano({ token, conta, pedeCpf, principal, trocaDe }: {
  token: string;
  conta: PrimeiraCobranca;
  pedeCpf: boolean;
  /** O plano que o vendedor escolheu: o botão aparece mais forte */
  principal: boolean;
  /** Já há um Pix de outro plano: ele é cancelado quando este sair */
  trocaDe: string | null;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [cpf, setCpf] = useState("");
  const [erro, setErro] = useState<{ texto: string; noCpf?: boolean } | null>(null);
  const [ocupado, iniciar] = useTransition();

  function gerar(e: FormEvent) {
    e.preventDefault();
    if (pedeCpf && !lerCpf(cpf)) {
      setErro({ texto: cpf.trim() ? "Confira o CPF: os números não batem." : "Informe o CPF de quem vai pagar.", noCpf: true });
      return;
    }
    setErro(null);
    iniciar(async () => {
      try {
        const r = await quererPlano(token, conta.plano, pedeCpf ? cpf : "");
        // A página volta do servidor já com o Pix no lugar deste botão
        if (r.ok) router.refresh();
        else setErro({ texto: r.erro, noCpf: r.noCpf });
      } catch {
        setErro({ texto: "Não deu para falar com o servidor. Confira a internet e tente de novo." });
      }
    });
  }

  if (!aberto) {
    return (
      <Botao estilo={principal ? "principal" : "secundario"} icone="pix" className="w-full sm:w-auto print:hidden" onClick={() => setAberto(true)}>
        {trocaDe ? "Trocar para este plano" : principal ? `Quero o plano ${conta.plano_nome}` : "Quero este plano"}
      </Botao>
    );
  }

  return (
    <form onSubmit={gerar} noValidate className="space-y-5 rounded-cartao border border-linha bg-nevoa p-5 print:hidden" aria-label={`Contratar o plano ${conta.plano_nome}`}>
      <div>
        <h3 className="text-xl font-bold">Contratar o plano {conta.plano_nome}</h3>
        <p className="mt-1 text-grafite">Hoje você paga, no Pix:</p>
        <dl className="dinheiro mt-3 space-y-1.5">
          <div className="flex justify-between gap-4">
            <dt>Adesão</dt>
            <dd>{reais(conta.adesao_centavos)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>1ª mensalidade</dt>
            <dd>{reais(conta.mensalidade_centavos)}</dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-linha pt-1.5 font-bold">
            <dt>Total</dt>
            <dd>{reais(conta.total_centavos)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-grafite">Nos próximos meses, só a mensalidade, com vencimento no mesmo dia do pagamento de hoje.</p>
        {trocaDe && <p className="mt-2 text-sm text-grafite">O Pix do plano {trocaDe} é cancelado quando este sair.</p>}
      </div>

      {pedeCpf && (
        <Entrada
          rotulo="CPF de quem vai pagar"
          name="cpf"
          inputMode="numeric"
          autoComplete="off"
          placeholder="000.000.000-00"
          maxLength={14}
          value={cpf}
          onChange={(e) => setCpf(comMascara(e.target.value))}
          erro={erro?.noCpf ? erro.texto : undefined}
          ajuda="Vai só para o Asaas, que emite o Pix. A Pantrex não guarda o seu CPF."
        />
      )}
      {erro && !erro.noCpf && (
        <p role="alert" className="font-medium text-perigo">{erro.texto}</p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Botao type="submit" icone="pix" ocupado={ocupado}>
          {ocupado ? "Gerando o Pix…" : "Gerar o Pix"}
        </Botao>
        <Botao estilo="discreto" disabled={ocupado} onClick={() => { setAberto(false); setErro(null); }}>
          Agora não
        </Botao>
      </div>
    </form>
  );
}

/** O código do Pix para colar no app do banco: no celular, é o caminho mais curto */
export function CopiarCodigo({ codigo }: { codigo: string }) {
  const [copiado, setCopiado] = useState<boolean | null>(null);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
    } catch {
      setCopiado(false);
    }
  }

  useEffect(() => {
    if (copiado === null) return;
    const tempo = setTimeout(() => setCopiado(null), 4000);
    return () => clearTimeout(tempo);
  }, [copiado]);

  return (
    <div>
      <p className="dinheiro rounded-campo border border-linha bg-papel px-3 py-2.5 text-sm break-all text-grafite select-all" aria-label="Código Pix copia e cola">
        {codigo}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Botao icone="copiar" onClick={copiar}>Copiar o código Pix</Botao>
        <span role="status" className={`text-sm font-medium ${copiado === false ? "text-perigo" : "text-sucesso"}`}>
          {copiado === true && <><Icone nome="visto" className="mr-1 inline size-4" />Código copiado. Cole no app do seu banco.</>}
          {copiado === false && "Não deu para copiar. Selecione o código acima e copie."}
        </span>
      </div>
    </div>
  );
}

/** Enquanto o Pix espera, a página confere a cada 6 segundos. Quando o pagamento cair, ela mostra. */
export function AcompanharPagamento() {
  const router = useRouter();
  useEffect(() => {
    const inicio = Date.now();
    const vez = setInterval(() => {
      // Meia hora aberta e sem pagar: a pessoa saiu. Recarregar a página volta a conferir
      if (Date.now() - inicio > 30 * 60_000) return clearInterval(vez);
      if (document.visibilityState === "visible") router.refresh();
    }, 6000);
    return () => clearInterval(vez);
  }, [router]);
  return null;
}
