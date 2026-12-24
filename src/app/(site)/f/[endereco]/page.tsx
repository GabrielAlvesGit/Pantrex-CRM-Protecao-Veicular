import type { Metadata } from "next";
import { cache } from "react";
import { TituloDaPagina } from "@/components/site/titulo-da-pagina";
import { BotaoLink } from "@/components/ui/botao";
import { lerFormularioPublico } from "@/infrastructure/supabase/repositorios";
import { PedidoDoCliente } from "./pedido";

const ler = cache(lerFormularioPublico);

export async function generateMetadata({ params }: PageProps<"/f/[endereco]">): Promise<Metadata> {
  const formulario = await ler((await params).endereco);
  return { title: formulario?.titulo ?? "Formulário", robots: { index: false } };
}

/** RF35. A página que o cliente abre pelo link do formulário, sem login. */
export default async function Formulario({ params }: PageProps<"/f/[endereco]">) {
  const formulario = await ler((await params).endereco);

  if (!formulario) {
    return (
      <>
        <TituloDaPagina titulo="Formulário fora do ar">Este formulário não está recebendo pedidos agora.</TituloDaPagina>
        <section className="mx-auto flex max-w-3xl flex-col items-start gap-5 px-6 py-16">
          <p className="text-lg text-grafite">Você ainda pode conhecer os planos e falar com um consultor pelos outros canais do site.</p>
          <BotaoLink href="/planos" icone="seguir">Conhecer os planos</BotaoLink>
        </section>
      </>
    );
  }

  return (
    <>
      <TituloDaPagina titulo={formulario.titulo}>
        {formulario.texto || "Deixe o seu contato. Um consultor da sua região chama você no WhatsApp."}
      </TituloDaPagina>
      <section className="mx-auto max-w-3xl px-4 py-10 md:px-6 md:py-16">
        <PedidoDoCliente endereco={formulario.endereco} pedeVeiculo={formulario.pede_veiculo} />
      </section>
    </>
  );
}
