"use client";

import { useState, useTransition } from "react";
import { Botao } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { avisar, fecharErros, tentar } from "@/components/ui/toast";
import { linkDoWhatsapp } from "@/lib/formato";
import type { LinkDeNovaSenha } from "../conta";

/**
 * RF47. O pedido está numa conta de cliente. Se o cliente esquecer a senha, o consultor gera o link
 * de uma nova e manda pelo WhatsApp: sem servidor de e-mail, é o caminho que chega. Se a conta tem
 * pedido de outro consultor, o link sai só pelo administrador (soPeloAdministrador); a ação confere
 * de novo no servidor.
 */
export function AreaDoCliente({ negociacao, cliente, celular, soPeloAdministrador, gerar }: {
  negociacao: string;
  cliente: string;
  celular: string;
  soPeloAdministrador: boolean;
  gerar: (negociacao: string) => Promise<LinkDeNovaSenha>;
}) {
  const [link, setLink] = useState<string | null>(null);
  const [gerando, iniciar] = useTransition();
  const primeiro = cliente.trim().split(/\s+/)[0] || cliente;

  const pedir = () =>
    iniciar(async () => {
      fecharErros();
      const r = await tentar(() => gerar(negociacao));
      if ("link" in r && r.link) setLink(r.link);
      else avisar(("erro" in r && r.erro) || "O link não saiu agora. Tente de novo.");
    });

  const copiar = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      avisar("Link copiado. É só colar na conversa.", "sucesso");
    } catch {
      avisar(`O navegador não deixou copiar. O link é ${link}`);
    }
  };

  const mensagem = link ? `Oi, ${primeiro}! Este é o link para criar a senha nova da sua área do cliente na Pantrex: ${link}\nEle serve uma vez só.` : "";

  return (
    <section data-tutorial="area" aria-labelledby="titulo-area-do-cliente" className="rounded-cartao border border-linha bg-papel p-5">
      <h2 id="titulo-area-do-cliente" className="text-xl font-bold">Área do cliente</h2>
      <p className="mt-1 text-grafite">{primeiro} acompanha este pedido e paga pela área do cliente, sem precisar chamar você.</p>
      {link ? (
        <div className="mt-4 space-y-3" role="status">
          <p className="font-semibold">Link pronto. Ele serve uma vez só e vence logo: mande agora.</p>
          <div className="flex flex-wrap gap-3">
            <a
              href={linkDoWhatsapp(celular, mensagem)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-indigo-forte px-6 font-semibold text-white hover:bg-indigo-fundo"
            >
              <Icone nome="conversa" /> Enviar pelo WhatsApp
            </a>
            <Botao estilo="secundario" icone="copiar" onClick={copiar}>Copiar link</Botao>
          </div>
        </div>
      ) : soPeloAdministrador ? (
        <p className="mt-3 text-grafite">
          Se {primeiro} esquecer a senha, peça o link de uma nova ao administrador: a conta também tem pedido com outro consultor.
        </p>
      ) : (
        <>
          <p className="mt-3 text-grafite">Se {primeiro} esquecer a senha, gere aqui um link para criar outra.</p>
          <Botao estilo="secundario" icone="senha" ocupado={gerando} onClick={pedir} className="mt-3">
            Gerar link de nova senha
          </Botao>
        </>
      )}
    </section>
  );
}
