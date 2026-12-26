import { TituloDaPagina } from "@/components/site/titulo-da-pagina";

/** Enquanto os preços do veículo são calculados */
export default function CarregandoOsPlanos() {
  return (
    <>
      <TituloDaPagina titulo="Monte o seu plano">Calculando os preços para o seu veículo…</TituloDaPagina>
      <div aria-busy="true" className="relative mx-auto -mt-12 max-w-6xl space-y-6 px-3 pb-16 md:-mt-16">
        <div className="h-40 rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5 motion-safe:animate-pulse" />
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          <div className="h-96 rounded-cartao border border-linha bg-papel motion-safe:animate-pulse" />
          <div className="h-96 rounded-cartao border border-linha bg-papel max-md:hidden motion-safe:animate-pulse" />
          <div className="h-96 rounded-cartao border border-linha bg-papel max-xl:hidden motion-safe:animate-pulse" />
        </div>
      </div>
    </>
  );
}
