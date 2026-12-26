import type { Metadata } from "next";
import { cache } from "react";
import { TituloDaPagina } from "@/components/site/titulo-da-pagina";
import { BotaoLink } from "@/components/ui/botao";
import { obterConta } from "@/infrastructure/supabase/conta";
import { lerFormularioPublico } from "@/infrastructure/supabase/repositorios";
import { ConversaDoCliente } from "./conversa";

const ler = cache(lerFormularioPublico);

export async function generateMetadata({ params }: PageProps<"/f/[endereco]">): Promise<Metadata> {
  const formulario = await ler((await params).endereco);
  return { title: formulario?.titulo ?? "Formulário", robots: { index: false } };
}

/**
 * RF35 e RF41. A página que o cliente abre pelo link do formulário, sem login: uma conversa. Quem já
 * entrou na área do cliente (RF47) encontra o nome, o celular e o e-mail preenchidos.
 */
export default async function Formulario({ params }: PageProps<"/f/[endereco]">) {
  const [formulario, logada] = await Promise.all([ler((await params).endereco), obterConta().catch(() => null)]);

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
        {formulario.texto || "Responda umas perguntas rápidas. Um consultor da sua região acompanha você até a proteção."}
      </TituloDaPagina>
      {/* O cartão sobe só sobre a margem de baixo do título: no celular, a primeira mensagem aparece antes */}
      <section className="relative mx-auto -mt-12 max-w-3xl px-3 pb-12 md:-mt-16 md:px-6 md:pb-20">
        <ConversaDoCliente
          endereco={formulario.endereco}
          pedeVeiculo={formulario.pede_veiculo}
          conta={logada && { email: logada.email, nome: logada.nome, celular: logada.celular }}
        />
      </section>
    </>
  );
}
