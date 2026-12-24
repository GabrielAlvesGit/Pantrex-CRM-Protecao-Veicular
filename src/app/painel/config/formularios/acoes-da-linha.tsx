"use client";

import { useTransition } from "react";
import { BotaoDeIcone } from "@/components/ui/botao";
import { avisar, fazer } from "@/components/ui/toast";
import { ligar } from "./acoes";

/** Copiar o link, abrir como o cliente vê e ligar ou desligar, direto na lista */
export function AcoesDoFormulario({ id, nome, endereco, ativo }: { id: string; nome: string; endereco: string; ativo: boolean }) {
  const [mudando, iniciar] = useTransition();
  const link = () => `${window.location.origin}/f/${endereco}`;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(link());
      avisar("Link copiado. É só colar na bio, no site ou no WhatsApp.", "sucesso");
    } catch {
      avisar(`Não deu para copiar. O link é ${link()}`);
    }
  };
  return (
    <>
      <BotaoDeIcone icone="copiar" rotulo={`Copiar o link de ${nome}`} onClick={copiar} />
      <BotaoDeIcone icone="externo" rotulo={`Abrir ${nome} como o cliente vê`} onClick={() => window.open(link(), "_blank", "noopener")} />
      <BotaoDeIcone
        icone={ativo ? "pausar" : "ligar"}
        rotulo={ativo ? `Desligar ${nome}` : `Ligar ${nome}`}
        tom={ativo ? "perigo" : "sucesso"}
        disabled={mudando}
        onClick={() =>
          iniciar(async () => void (await fazer(() => ligar(id, !ativo), ativo ? `${nome} parou de receber pedidos.` : `${nome} voltou a receber pedidos.`)))
        }
      />
    </>
  );
}
