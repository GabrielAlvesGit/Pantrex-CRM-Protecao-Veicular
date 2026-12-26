"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { CampoDeSenha, Entrada } from "@/components/ui/campo";
import { useFormulario } from "@/components/ui/formulario";
import { celularBr, limparCelular } from "@/lib/formato";
import type { Retorno } from "@/lib/formulario";
import { salvarMeusDados, trocarMeuEmail, trocarMinhaSenha } from "./acoes";

type Acao = (anterior: Retorno, dados: FormData) => Promise<Retorno>;

// Os campos que voltam vazios depois de salvo: a senha não fica na tela
const LIMPAR_DADOS = ["senha_atual"];
const LIMPAR_EMAIL = ["email", "senha_atual"];
const LIMPAR_SENHA = ["senha_atual", "senha"];

/** Um bloco da página: os campos, o botão e a confirmação embaixo dele, que some quando a pessoa mexe de novo */
function Bloco({ id, titulo, texto, acao, botao, limpar, children }: {
  id: string;
  titulo: string;
  texto: ReactNode;
  acao: Acao;
  botao: string;
  limpar: string[];
  children: (erros: Record<string, string>) => ReactNode;
}) {
  const { retorno, erros, enviando, form } = useFormulario(acao);
  const [mexidoDepois, setMexidoDepois] = useState<Retorno | null>(null);
  const salvo = retorno.ok && mexidoDepois !== retorno ? retorno.ok : null;
  const { ref } = form;

  useEffect(() => {
    if (!retorno.ok) return;
    for (const nome of limpar) {
      const campo = ref.current?.elements.namedItem(nome);
      if (campo instanceof HTMLInputElement) campo.value = "";
    }
  }, [limpar, retorno, ref]);

  return (
    <section aria-labelledby={id} className="rounded-cartao border border-linha bg-papel p-5 shadow-lg shadow-noite/5 md:p-6">
      <h2 id={id} className="text-2xl font-bold">{titulo}</h2>
      <p className="mt-1 text-grafite">{texto}</p>
      <form
        {...form}
        onChange={(e) => {
          form.onChange(e);
          setMexidoDepois(retorno);
        }}
        className="mt-5 space-y-5"
      >
        {children(erros)}
        <Botao type="submit" icone="visto" ocupado={enviando}>
          {botao}
        </Botao>
        {salvo && <Aviso tom="sucesso">{salvo}</Aviso>}
      </form>
    </section>
  );
}

/** RF58. O nome e o celular, como o consultor e as propostas chamam o cliente */
export function NomeECelular({ nome, celular }: { nome: string; celular: string }) {
  return (
    <Bloco
      id="nome-e-celular"
      titulo="Nome e celular"
      texto="O seu consultor fala com você por este celular, e o nome sai nas suas propostas. Para salvar, confirme com a sua senha atual."
      acao={salvarMeusDados}
      botao="Salvar nome e celular"
      limpar={LIMPAR_DADOS}
    >
      {(erros) => (
        <>
          <Entrada rotulo="Nome completo" icone="cliente" name="nome" autoComplete="name" maxLength={120} defaultValue={nome} erro={erros.nome} />
          <Entrada
            rotulo="Celular com DDD"
            icone="telefone"
            name="celular"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            defaultValue={celularBr(celular)}
            onBlur={(e) => (e.target.value = celularBr(limparCelular(e.target.value)))}
            erro={erros.celular}
          />
          <CampoDeSenha rotulo="Senha atual" icone="senha" name="senha_atual" autoComplete="current-password" maxLength={72} erro={erros.senha_atual} />
        </>
      )}
    </Bloco>
  );
}

/** RF58. O e-mail com que o cliente entra, que é também o dos pedidos */
export function EmailDeAcesso({ email }: { email: string }) {
  return (
    <Bloco
      id="email-de-acesso"
      titulo="E-mail de acesso"
      texto={
        <>
          Hoje você entra com <strong className="text-noite wrap-anywhere">{email}</strong>. Para trocar, confirme com a sua senha atual.
        </>
      }
      acao={trocarMeuEmail}
      botao="Trocar o e-mail"
      limpar={LIMPAR_EMAIL}
    >
      {(erros) => (
        <>
          <Entrada rotulo="E-mail novo" icone="email" name="email" type="email" inputMode="email" autoComplete="email" maxLength={160} erro={erros.email} />
          <CampoDeSenha rotulo="Senha atual" icone="senha" name="senha_atual" autoComplete="current-password" maxLength={72} erro={erros.senha_atual} />
        </>
      )}
    </Bloco>
  );
}

/** RF58. A senha da área do cliente */
export function SenhaDaArea({ email }: { email: string }) {
  return (
    <Bloco
      id="senha-da-area"
      titulo="Senha"
      texto="Depois da troca, a sua conta fecha nos outros aparelhos em que estiver aberta."
      acao={trocarMinhaSenha}
      botao="Trocar a senha"
      limpar={LIMPAR_SENHA}
    >
      {(erros) => (
        <>
          {/* O gerenciador de senhas do navegador guarda a nova junto do e-mail certo */}
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <CampoDeSenha rotulo="Senha atual" icone="senha" name="senha_atual" autoComplete="current-password" maxLength={72} erro={erros.senha_atual} />
          <CampoDeSenha
            rotulo="Senha nova"
            icone="senha"
            name="senha"
            autoComplete="new-password"
            maxLength={72}
            ajuda="Pelo menos 8 caracteres. Misture letras e números."
            erro={erros.senha}
          />
        </>
      )}
    </Bloco>
  );
}
