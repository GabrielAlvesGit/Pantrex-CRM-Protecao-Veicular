"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Botao } from "@/components/ui/botao";
import { Dialogo } from "@/components/ui/dialogo";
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
 * RF52. A mensalidade foi paga com outro valor: depois de combinar com o cliente, quem cuida da venda
 * marca a diferença como acertada. Pede a confirmação, porque fica no histórico com o nome de quem marcou.
 */
export function BotaoDeAcertar({ acao, pago, esperado, vencimento }: {
  acao: () => Promise<Retorno>;
  /** Os valores e a data já escritos, como "R$ 189,05" e "10/01/2027" */
  pago: string;
  esperado: string;
  vencimento: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [ocupado, iniciar] = useTransition();
  const confirmar = () =>
    iniciar(async () => {
      fecharErros();
      const r = await tentar(acao);
      if (r.erro) avisar(r.erro);
      else if (r.ok) avisar(r.ok, "sucesso");
      setAberto(false);
    });
  return (
    <>
      <Botao estilo="secundario" icone="visto" onClick={() => setAberto(true)}>
        Diferença acertada
      </Botao>
      <Dialogo aberto={aberto} titulo="A diferença foi acertada?" aoFechar={() => setAberto(false)}>
        <p className="dinheiro text-grafite">
          A mensalidade com vencimento em {vencimento} foi paga com {pago}, e era de {esperado}. Marque só depois de combinar com o cliente, por
          exemplo quando ele já pagou o resto.
        </p>
        <p className="mt-3 text-grafite">O acerto fica no histórico, com o seu nome, e a mensalidade deixa de contar como pendência.</p>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Botao estilo="discreto" disabled={ocupado} onClick={() => setAberto(false)}>
            Voltar
          </Botao>
          <Botao icone="visto" ocupado={ocupado} onClick={confirmar}>
            Confirmar o acerto
          </Botao>
        </div>
      </Dialogo>
    </>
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
