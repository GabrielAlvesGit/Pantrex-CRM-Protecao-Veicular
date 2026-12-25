"use client";

import { useSyncExternalStore } from "react";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Entrada } from "@/components/ui/campo";
import { useFormulario } from "@/components/ui/formulario";
import { criarNovaSenha } from "../acoes";

/** O código vem depois do # do link: o navegador não o manda ao servidor ao abrir a página */
const lerCodigo = () => window.location.hash.slice(1);
const ouvirCodigo = (mudou: () => void) => {
  window.addEventListener("hashchange", mudou);
  return () => window.removeEventListener("hashchange", mudou);
};

/** RF47. A senha nova da área do cliente, pelo link que o consultor mandou */
export function FormularioDaNovaSenha() {
  const codigo = useSyncExternalStore(ouvirCodigo, lerCodigo, () => null);
  const { erros, enviando, form } = useFormulario(criarNovaSenha);

  if (codigo === null) return <p className="mt-6 text-grafite">Abrindo o link…</p>;
  if (!/^[\w-]{20,200}$/.test(codigo))
    return (
      <Aviso tom="atencao" titulo="Este link não está completo." className="mt-6">
        <p>Peça um novo ao seu consultor pelo WhatsApp. Ele chega com o endereço inteiro.</p>
      </Aviso>
    );

  return (
    <form {...form} className="mt-6 space-y-5">
      <input type="hidden" name="codigo" value={codigo} />
      <Entrada
        rotulo="Senha nova"
        icone="senha"
        name="senha"
        type="password"
        autoComplete="new-password"
        maxLength={72}
        autoFocus
        ajuda="Pelo menos 8 caracteres. Misture letras e números."
        erro={erros.senha}
      />
      <Botao type="submit" ocupado={enviando} className="w-full">
        Salvar a senha e entrar
      </Botao>
    </form>
  );
}
