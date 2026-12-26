"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Botao } from "@/components/ui/botao";
import type { NomeDoIcone } from "@/components/ui/icone";
import { avisar, fecharErros, tentar } from "@/components/ui/toast";
import type { Retorno } from "@/lib/formulario";
import { CobrarPeloPix, copiarCodigoPix, type AcoesDoPix } from "./cobrar-pelo-pix";

/** RF44. Abre a janela "Cobrar pelo Pix" sem mover: a negociação anda sozinha para a etapa do Pix */
export function BotaoDeCobrar({ negociacao, cliente, acoes, rotulo = "Cobrar pelo Pix", estilo = "principal" }: {
  negociacao: string;
  cliente: string;
  acoes: AcoesDoPix;
  rotulo?: string;
  estilo?: "principal" | "secundario";
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Botao estilo={estilo} icone="pix" onClick={() => setAberto(true)}>{rotulo}</Botao>
      <CobrarPeloPix negociacao={negociacao} cliente={cliente} aberto={aberto} aoFechar={() => setAberto(false)} acoes={acoes} />
    </>
  );
}

export function BotaoDeCopiarPix({ codigo }: { codigo: string }) {
  return (
    <Botao estilo="secundario" icone="copiar" onClick={() => copiarCodigoPix(codigo)}>
      Copiar o código Pix
    </Botao>
  );
}

/** Um botão que chama uma ação do servidor e conta o resultado no aviso do canto */
export function BotaoDeAcao({ acao, rotulo, icone, estilo = "secundario" }: {
  acao: () => Promise<Retorno>;
  rotulo: string;
  icone?: NomeDoIcone;
  estilo?: "principal" | "secundario" | "discreto" | "perigo";
}) {
  const [ocupado, iniciar] = useTransition();
  return (
    <Botao
      estilo={estilo}
      icone={icone}
      ocupado={ocupado}
      onClick={() =>
        iniciar(async () => {
          fecharErros();
          const r = await tentar(acao);
          if (r.erro) avisar(r.erro);
          else if (r.ok) avisar(r.ok, "sucesso");
        })
      }
    >
      {rotulo}
    </Botao>
  );
}

/**
 * Enquanto há cobrança esperando o Asaas, a página confere sozinha a cada 8 segundos: o pagamento
 * do cliente aparece sem ninguém recarregar. Para depois de 15 minutos ou com a aba escondida.
 */
export function AtualizarSozinho() {
  const router = useRouter();
  useEffect(() => {
    const inicio = Date.now();
    const vez = setInterval(() => {
      if (Date.now() - inicio > 15 * 60_000) return clearInterval(vez);
      if (document.visibilityState === "visible") router.refresh();
    }, 8000);
    return () => clearInterval(vez);
  }, [router]);
  return null;
}
