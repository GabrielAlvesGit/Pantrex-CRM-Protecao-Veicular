"use client";

import { Botao } from "@/components/ui/botao";
import { CampoDeSenha, Entrada } from "@/components/ui/campo";
import { useFormulario } from "@/components/ui/formulario";
import { entrar } from "../acoes";

/** RF47. O login da área do cliente, com o e-mail e a senha criados na conversa */
export function FormularioDaArea() {
  const { erros, enviando, form } = useFormulario(entrar);
  return (
    <form {...form} className="mt-6 space-y-5">
      <Entrada rotulo="E-mail" icone="email" name="email" type="email" autoComplete="username" autoFocus erro={erros.email} />
      <CampoDeSenha rotulo="Senha" icone="senha" name="senha" autoComplete="current-password" erro={erros.senha} />
      <Botao type="submit" ocupado={enviando} className="w-full">
        Entrar
      </Botao>
    </form>
  );
}
