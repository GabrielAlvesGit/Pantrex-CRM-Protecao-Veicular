import { TituloDaPagina } from "@/components/site/titulo-da-pagina";

/** Enquanto a cobrança chega do banco */
export default function CarregandoOPagamento() {
  return (
    <>
      <TituloDaPagina titulo="Pagar">Carregando o pagamento…</TituloDaPagina>
      <div aria-busy="true" className="relative mx-auto -mt-12 max-w-2xl space-y-6 px-3 pb-16 md:-mt-16">
        <div className="h-40 rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5 motion-safe:animate-pulse" />
        <div className="h-96 rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5 motion-safe:animate-pulse" />
      </div>
    </>
  );
}
