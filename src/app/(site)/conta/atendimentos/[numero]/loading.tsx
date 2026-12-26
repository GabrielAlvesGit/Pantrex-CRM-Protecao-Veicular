import { TituloDaPagina } from "@/components/site/titulo-da-pagina";

/** Enquanto a conversa chega do banco */
export default function CarregandoAConversa() {
  return (
    <>
      <TituloDaPagina titulo="Atendimento">Carregando a conversa…</TituloDaPagina>
      <div aria-busy="true" className="relative mx-auto -mt-12 max-w-3xl space-y-6 px-3 pb-16 md:-mt-16">
        <div className="h-112 rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5 motion-safe:animate-pulse" />
      </div>
    </>
  );
}
