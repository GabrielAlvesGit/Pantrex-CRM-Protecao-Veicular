import { TituloDaPagina } from "@/components/site/titulo-da-pagina";

/** Enquanto os dados da conta abrem */
export default function CarregandoOsDados() {
  return (
    <>
      <TituloDaPagina titulo="Meus dados">Abrindo os seus dados…</TituloDaPagina>
      <div aria-busy="true" className="relative mx-auto -mt-12 max-w-2xl space-y-6 px-3 pb-16 md:-mt-16">
        <div className="h-80 rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5 motion-safe:animate-pulse" />
        <div className="h-72 rounded-cartao border border-linha bg-papel motion-safe:animate-pulse" />
      </div>
    </>
  );
}
