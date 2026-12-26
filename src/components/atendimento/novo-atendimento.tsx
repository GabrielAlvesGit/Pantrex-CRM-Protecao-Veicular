"use client";

import { useState } from "react";
import { Botao } from "@/components/ui/botao";
import { AreaDeTexto, Entrada, Selecao } from "@/components/ui/campo";
import { useFormulario } from "@/components/ui/formulario";
import { ehMotivo, MOTIVOS, TAMANHOS, type Motivo } from "@/domain/atendimento";
import type { Retorno } from "@/lib/formulario";

/**
 * RF46. Abrir um atendimento: o motivo, um título curto e a primeira mensagem. Com um atendimento já
 * aberto no mesmo motivo, a mensagem entra nele: o formulário avisa e não pede o título de novo.
 */
export function NovoAtendimento({ acao, inicial, abertos, enviarPara, motivos = MOTIVOS }: {
  acao: (anterior: Retorno, dados: FormData) => Promise<Retorno>;
  inicial?: { motivo: Motivo; titulo: string; texto: string };
  /** Os atendimentos abertos do pedido, pelo motivo */
  abertos: Partial<Record<Motivo, { numero: number; titulo: string }>>;
  /** O botão: "Enviar para Vera", "Enviar para Juliana" */
  enviarPara: string;
  motivos?: Partial<Record<Motivo, string>>;
}) {
  const { erros, enviando, form } = useFormulario(acao);
  const [motivo, setMotivo] = useState<Motivo | "">(inicial?.motivo ?? "");
  const aberto = motivo ? abertos[motivo] : undefined;

  return (
    <form {...form} className="space-y-5">
      <Selecao rotulo="Motivo" name="motivo" value={motivo} onChange={(e) => setMotivo(ehMotivo(e.target.value) ? e.target.value : "")} erro={erros.motivo}>
        <option value="" disabled>
          Escolha o motivo
        </option>
        {Object.entries(motivos).map(([valor, nome]) => (
          <option key={valor} value={valor}>
            {nome}
          </option>
        ))}
      </Selecao>
      {aberto ? (
        <p role="status" className="rounded-campo bg-ceu-claro px-4 py-3">
          Já existe o atendimento nº {aberto.numero}, “{aberto.titulo}”, aberto com este motivo. A mensagem entra nele.
          <input type="hidden" name="titulo" value={aberto.titulo} />
        </p>
      ) : (
        <Entrada
          rotulo="Título"
          name="titulo"
          defaultValue={inicial?.titulo}
          maxLength={TAMANHOS.titulo[1] * 4}
          autoComplete="off"
          erro={erros.titulo}
          ajuda="Em poucas palavras, como “Boleto de janeiro”."
        />
      )}
      <AreaDeTexto rotulo="Mensagem" name="texto" rows={5} defaultValue={inicial?.texto} maxLength={TAMANHOS.mensagem[1] * 4} erro={erros.texto} />
      <Botao type="submit" icone="enviadas" ocupado={enviando}>
        {enviando ? "Enviando…" : enviarPara}
      </Botao>
    </form>
  );
}
