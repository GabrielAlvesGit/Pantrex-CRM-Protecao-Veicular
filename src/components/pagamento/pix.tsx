"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Botao } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";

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

/** O QR Code e o código copia e cola do Pix: lado a lado no computador, o código primeiro no celular */
export function QrCodeDoPix({ codigo, imagem }: { codigo: string | null; imagem: string | null }) {
  return (
    <div className="grid items-start gap-6 sm:grid-cols-[auto_1fr]">
      {imagem && (
        <Image
          src={`data:image/png;base64,${imagem}`}
          alt="QR Code do Pix"
          width={184}
          height={184}
          unoptimized
          className="order-2 rounded-campo border border-linha sm:order-1"
        />
      )}
      <div className="order-1 min-w-0 sm:order-2">
        <p className="mb-3 text-grafite">No app do seu banco, escolha pagar com Pix e leia o QR Code. Ou copie o código:</p>
        {codigo && <CopiarCodigo codigo={codigo} />}
      </div>
    </div>
  );
}

/** Enquanto o pagamento espera, a página confere a cada 6 segundos. Quando ele cair, ela mostra. */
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
