"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Botao } from "@/components/ui/botao";
import { AreaDeTexto } from "@/components/ui/campo";
import { tentar } from "@/components/ui/toast";
import { TAMANHOS } from "@/domain/atendimento";
import type { Retorno } from "@/lib/formulario";

const MAXIMO = TAMANHOS.mensagem[1];

/** RF46. A caixa de resposta do atendimento. Ctrl+Enter também envia. O que foi digitado fica se der erro. */
export function Responder({ enviar, rotulo, ajuda }: { enviar: (texto: string) => Promise<Retorno>; rotulo: string; ajuda?: string }) {
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, iniciar] = useTransition();
  const tamanho = [...texto.trim()].length;

  const mandar = () => {
    if (ocupado) return;
    if (!texto.trim()) return setErro("Escreva a mensagem.");
    setErro("");
    iniciar(async () => {
      const r = await tentar(() => enviar(texto));
      if (r.erro) setErro(r.erro);
      else setTexto("");
    });
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        mandar();
      }}
      className="border-t border-linha p-4 md:p-5"
    >
      <AreaDeTexto
        rotulo={rotulo}
        name="texto"
        rows={3}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          if (erro) setErro("");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            mandar();
          }
        }}
        erro={erro || undefined}
        ajuda={ajuda}
      />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className={`text-sm ${tamanho > MAXIMO ? "font-medium text-perigo" : "text-grafite"}`} aria-live="polite">
          {tamanho > MAXIMO * 0.9 ? `${tamanho.toLocaleString("pt-BR")} de ${MAXIMO.toLocaleString("pt-BR")} caracteres` : ""}
        </p>
        <Botao type="submit" icone="enviadas" ocupado={ocupado}>
          {ocupado ? "Enviando…" : "Enviar"}
        </Botao>
      </div>
    </form>
  );
}

/**
 * RF46. Com a conversa aberta, a página confere sozinha a cada 3 segundos: a resposta aparece sem
 * recarregar. O que está sendo digitado fica. Para com a aba escondida e depois de 15 minutos.
 */
export function AtualizarAConversa() {
  const router = useRouter();
  useEffect(() => {
    const inicio = Date.now();
    const vez = setInterval(() => {
      if (Date.now() - inicio > 15 * 60_000) return clearInterval(vez);
      if (document.visibilityState === "visible") router.refresh();
    }, 3000);
    return () => clearInterval(vez);
  }, [router]);
  return null;
}
