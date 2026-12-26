"use client";

import { entrar } from "@/app/(site)/conta/acoes";
import { Botao } from "@/components/ui/botao";
import { CampoDeSenha, Entrada } from "@/components/ui/campo";
import { useFormulario } from "@/components/ui/formulario";

/** RF47. O login da área do cliente, com o e-mail e a senha criados na conversa ou na proposta. "para": a conversa que o link pediu */
export function FormularioDaArea({ para }: { para: string | null }) {
  const { erros, enviando, form } = useFormulario(entrar);
  return (
    <form {...form} className="mt-8 space-y-5">
      {para && <input type="hidden" name="para" value={para} />}
      <Entrada rotulo="E-mail" icone="email" name="email" type="email" autoComplete="username" autoFocus erro={erros.email} />
      <CampoDeSenha rotulo="Senha" icone="senha" name="senha" autoComplete="current-password" erro={erros.senha} />
      <Botao type="submit" ocupado={enviando} className="w-full">
        Entrar
      </Botao>
    </form>
  );
}
