"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Botao } from "@/components/ui/botao";
import { CampoDeSenha, Entrada } from "@/components/ui/campo";
import { Dialogo } from "@/components/ui/dialogo";
import { Icone } from "@/components/ui/icone";
import { lerSenha } from "@/domain/conta";
import { lerEmail } from "@/domain/conversa";
import { continuarComMinhaConta, criarAreaPelaProposta, type PedidoDeArea } from "./acoes";

/**
 * RF51. A área do cliente do pedido, como a proposta a vê: o pedido já tem; falta o e-mail no pedido
 * (sem ele, a proposta não cria o acesso); quem abriu já entrou numa conta; ou falta criar
 */
export type Area = "tem" | "sem_email" | "criar" | { logada: string };

/**
 * RF51. Sem o e-mail anotado no pedido, a proposta não cria o acesso: o aviso diz o que o cliente faz.
 * contexto: o que a área tem, neste lugar da proposta.
 */
export function SemEmailNoPedido({ consultor, contexto, aoFechar }: { consultor: string; contexto: string; aoFechar?: () => void }) {
  return (
    <div className="space-y-4">
      <p className="text-grafite">
        {contexto} Ela é criada com o e-mail anotado no seu pedido, e ele ainda não está lá: peça para {consultor} anotar o
        seu e-mail e abra este link de novo.
      </p>
      {aoFechar && (
        <Botao estilo="secundario" onClick={aoFechar}>
          Fechar
        </Botao>
      )}
    </div>
  );
}

const SEM_SERVIDOR = "Não deu para falar com o servidor. Confira a internet e tente de novo.";

type Erro = { texto: string; campo?: "email" | "senha" };

/**
 * RF51. O acesso à área do cliente, na proposta: o e-mail e uma senha nova, ou a senha da conta que o
 * e-mail já tem. Quem já entrou na área continua com ela. A senha fica só neste campo até ir para o
 * servidor, que confere tudo de novo e liga o pedido à conta.
 */
export function PassoDaArea({ token, area, rotulos, aoEntrar, aoCancelar }: {
  token: string;
  area: Exclude<Area, "tem" | "sem_email">;
  /** O botão ao criar e ao entrar: diz o que vem depois do acesso */
  rotulos: { criar: string; entrar: string };
  aoEntrar: () => void;
  aoCancelar?: () => void;
}) {
  const router = useRouter();
  const [outroEmail, setOutroEmail] = useState(false);
  const [entrar, setEntrar] = useState(false);
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<Erro | null>(null);
  // Depois do acesso, o botão segue ocupado até a página mudar
  const [pronto, setPronto] = useState(false);
  const [enviando, iniciar] = useTransition();
  const ocupado = enviando || pronto;

  const pedir = (acao: () => Promise<PedidoDeArea>) =>
    iniciar(async () => {
      let r: PedidoDeArea;
      try {
        r = await acao();
      } catch {
        setErro({ texto: SEM_SERVIDOR });
        return;
      }
      if (r.ok) {
        setPronto(true);
        aoEntrar();
        return;
      }
      if (r.pedeSenha) {
        setEntrar(true);
        setSenha("");
      }
      if (r.recarregar) router.refresh();
      setErro({ texto: r.erro, campo: r.campo });
    });

  const cancelar = aoCancelar && (
    <Botao estilo="discreto" disabled={ocupado} onClick={aoCancelar}>
      Agora não
    </Botao>
  );

  if (typeof area === "object" && !outroEmail) {
    return (
      <div className="space-y-4">
        <p>
          Você já está na área do cliente com o e-mail <strong className="break-all">{area.logada}</strong>. O pedido entra nela.
        </p>
        {erro && <p role="alert" className="font-medium text-perigo">{erro.texto}</p>}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <Botao
            icone="cliente"
            ocupado={ocupado}
            onClick={() => {
              setErro(null);
              pedir(() => continuarComMinhaConta(token));
            }}
          >
            Continuar com este e-mail
          </Botao>
          <Botao
            estilo="secundario"
            disabled={ocupado}
            onClick={() => {
              setOutroEmail(true);
              setErro(null);
            }}
          >
            Usar outro e-mail
          </Botao>
          {cancelar}
        </div>
      </div>
    );
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    const lidoEmail = lerEmail(email);
    if ("erro" in lidoEmail) return setErro({ texto: lidoEmail.erro, campo: "email" });
    const lidaSenha = entrar ? (senha ? { valor: senha } : { erro: "Digite a senha da sua conta." }) : lerSenha(senha);
    if ("erro" in lidaSenha) return setErro({ texto: lidaSenha.erro, campo: "senha" });
    setErro(null);
    pedir(() => criarAreaPelaProposta(token, { email: lidoEmail.valor, senha }, entrar ? "entrar" : "criar"));
  }

  return (
    <form onSubmit={enviar} noValidate className="space-y-4" aria-label={entrar ? "Entrar na área do cliente" : "Criar o acesso à área do cliente"}>
      <Entrada
        rotulo="E-mail"
        icone="email"
        name="email"
        type="email"
        inputMode="email"
        autoComplete="username"
        maxLength={160}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        erro={erro?.campo === "email" ? erro.texto : undefined}
      />
      <CampoDeSenha
        rotulo={entrar ? "Senha da sua conta" : "Crie uma senha"}
        icone="senha"
        name="senha"
        autoComplete={entrar ? "current-password" : "new-password"}
        maxLength={200}
        value={senha}
        onChange={(e) => setSenha(e.target.value)}
        erro={erro?.campo === "senha" ? erro.texto : undefined}
        ajuda={
          entrar
            ? "Esqueceu a senha? Peça ao seu consultor um link para criar outra."
            : "Pelo menos 8 caracteres. É com ela e com o e-mail que você entra na área do cliente."
        }
      />
      {erro && !erro.campo && <p role="alert" className="font-medium text-perigo">{erro.texto}</p>}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Botao type="submit" icone="cliente" ocupado={ocupado}>
          {entrar ? rotulos.entrar : rotulos.criar}
        </Botao>
        {cancelar}
      </div>
      <p className="text-sm text-grafite">
        {entrar ? "Ainda não tem conta na Pantrex? " : "Já tem conta na Pantrex? "}
        <button
          type="button"
          disabled={ocupado}
          className="cursor-pointer font-semibold text-indigo-forte underline underline-offset-4 disabled:cursor-not-allowed"
          onClick={() => {
            setEntrar(!entrar);
            setSenha("");
            setErro(null);
          }}
        >
          {entrar ? "Criar com uma senha nova" : "Entrar com a minha senha"}
        </button>
      </p>
    </form>
  );
}

/**
 * RF51. "Falar com" na proposta: as conversas com o consultor ficam na área do cliente. Com a área,
 * o botão leva direto a elas (ou ao login da área, que volta para elas). Sem a área, ele abre o acesso
 * e, criado o acesso, segue para a conversa.
 */
export function FalarComOConsultor({ token, area, falar, consultor, rotulo, className }: {
  token: string;
  area: Area;
  /** href: o pedido tem área. depois: para onde ir quando o acesso ficar pronto */
  falar: { href: string } | { depois: string };
  consultor: string;
  rotulo: string;
  className: string;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);

  if ("href" in falar || area === "tem") {
    return (
      <Link href={"href" in falar ? falar.href : falar.depois} className={className}>
        <Icone nome="conversa" /> {rotulo}
      </Link>
    );
  }
  return (
    <>
      <button type="button" className={`cursor-pointer ${className}`} onClick={() => setAberto(true)}>
        <Icone nome="conversa" /> {rotulo}
      </button>
      <Dialogo aberto={aberto} titulo={`Conversar com ${consultor}`} aoFechar={() => setAberto(false)}>
        {area === "sem_email" ? (
          <SemEmailNoPedido
            consultor={consultor}
            contexto={`As conversas com ${consultor} ficam na sua área do cliente, junto da proposta e dos pagamentos.`}
            aoFechar={() => setAberto(false)}
          />
        ) : (
          <>
            <p className="mb-5 text-grafite">
              As conversas com {consultor} ficam na sua área do cliente, junto da proposta e dos pagamentos.
              {typeof area === "object" ? "" : " Crie o acesso com o seu e-mail e uma senha."}
            </p>
            <PassoDaArea
              token={token}
              area={area}
              rotulos={{ criar: "Criar o acesso e conversar", entrar: "Entrar e conversar" }}
              aoEntrar={() => router.push(falar.depois)}
              aoCancelar={() => setAberto(false)}
            />
          </>
        )}
      </Dialogo>
    </>
  );
}

/**
 * RF51. Pago sem área do cliente, como numa cobrança que o consultor gerou pelo painel: o acesso
 * ainda pode ser criado, para o comprovante, as próximas mensalidades e as conversas.
 */
export function CriarAreaDepois({ token, area, consultor }: { token: string; area: Exclude<Area, "tem">; consultor: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);

  return (
    <section aria-labelledby="titulo-area-depois" className="rounded-cartao border border-linha px-5 py-4 print:hidden">
      <h2 id="titulo-area-depois" className="font-semibold">A sua área do cliente</h2>
      {area === "sem_email" ? (
        <div className="mt-1">
          <SemEmailNoPedido
            consultor={consultor}
            contexto={`É nela que ficam o comprovante, as próximas mensalidades e as conversas com ${consultor}.`}
          />
        </div>
      ) : (
        <>
          <p className="mt-1 text-grafite">
            Crie o acesso para ver o comprovante, pagar as próximas mensalidades e conversar com {consultor}.
          </p>
          {aberto ? (
            <div className="mt-4">
              <PassoDaArea
                token={token}
                area={area}
                rotulos={{ criar: "Criar o acesso", entrar: "Entrar" }}
                aoEntrar={() => router.refresh()}
                aoCancelar={() => setAberto(false)}
              />
            </div>
          ) : (
            <Botao estilo="secundario" icone="cliente" className="mt-3" onClick={() => setAberto(true)}>
              Criar o acesso
            </Botao>
          )}
        </>
      )}
    </section>
  );
}
