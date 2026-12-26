import { TituloDaPagina } from "@/components/site/titulo-da-pagina";

/** Enquanto os pagamentos chegam do banco */
export default function CarregandoOPedido() {
  return (
    <>
      <TituloDaPagina titulo="Pagamentos e plano">Carregando os seus pagamentos…</TituloDaPagina>
      <div aria-busy="true" className="relative mx-auto -mt-12 max-w-3xl space-y-6 px-3 pb-16 md:-mt-16">
        <div className="h-64 rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5 motion-safe:animate-pulse" />
        <div className="h-48 rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5 motion-safe:animate-pulse" />
      </div>
    </>
  );
}
