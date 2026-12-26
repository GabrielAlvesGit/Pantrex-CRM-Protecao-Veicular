"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useListaDaFipe } from "@/app/painel/negociacoes/use-fipe";
import { origemAnotada } from "@/components/site/anotar-origem";
import { Botao, BotaoLink } from "@/components/ui/botao";
import { Busca } from "@/components/ui/busca";
import { BotaoDeVer, ESPACO_DO_OLHO, Selecao } from "@/components/ui/campo";
import { Icone } from "@/components/ui/icone";
import { lerSenha } from "@/domain/conta";
import { ehDoVeiculo, lerCelular, lerEmail, lerNome, perguntasDo, primeiroNome, proximaPergunta, type Leitura, type Pergunta } from "@/domain/conversa";
import { TIPOS_DE_VEICULO } from "@/domain/negociacao";
import type { TipoDeVeiculo } from "@/domain/tipos";
import { CAMINHO_DO_TIPO } from "@/lib/fipe";
import { celularBr, ESTADOS } from "@/lib/formato";
import { conta as pedirConta, enviar, iniciar, responder, type PedidoDeConta, type Pronto } from "./acoes";

const TIPOS = Object.entries(TIPOS_DE_VEICULO) as [TipoDeVeiculo, string][];
const ESTADOS_EM_ORDEM = Object.entries(ESTADOS).sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
const nomeDoAno = (nome: string) => nome.replace(/^32000/, "Zero km");
const SEM_INTERNET = "Não deu para seguir agora. Confira a internet e tente de novo.";
/** Quanto tempo o "digitando" aparece antes de cada pergunta */
const ESPERA = 550;

interface Resposta {
  pergunta: Pergunta;
  /** O que vai para o servidor: o texto limpo, o código da FIPE ou a sigla do estado */
  valor: string;
  /** O que aparece no balão de quem respondeu */
  texto: string;
  /** A pergunta como foi feita, para o histórico não mudar depois */
  perguntou: ReactNode;
  semVeiculo?: true;
}

type Inicio = { estado: "carregando" } | { estado: "pronta"; conversa: string } | { estado: "erro"; erro: string };
type Aviso = { erro: string; recomecar?: boolean };
/** RF47: quem já entrou na área do cliente, para preencher as primeiras respostas */
type ContaLogada = { email: string; nome: string; celular: string };

/**
 * RF41. Em vez de um formulário, uma conversa: uma pergunta por vez, e no fim a cotação pronta.
 * Cada resposta marca até onde a pessoa chegou (RF42), para o administrador ver onde ela para.
 * RF47: quem deixa o e-mail cria uma senha e acompanha o pedido pela área do cliente.
 */
export function ConversaDoCliente({ endereco, pedeVeiculo, conta }: { endereco: string; pedeVeiculo: boolean; conta: ContaLogada | null }) {
  const [tentativa, setTentativa] = useState(0);
  const [logada, setLogada] = useState<ContaLogada | null>(conta);
  /** O e-mail já tem conta: a pergunta da senha vira a de entrar */
  const [entrarNaConta, setEntrarNaConta] = useState(false);
  const [inicio, setInicio] = useState<Inicio>({ estado: "carregando" });
  const [respostas, setRespostas] = useState<Resposta[]>([]);
  const [corrigindo, setCorrigindo] = useState<Resposta | null>(null);
  const [recusou, setRecusou] = useState(false);
  const [digitando, setDigitando] = useState(false);
  const [aceitando, setAceitando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [pronto, setPronto] = useState<Pronto | null>(null);
  const [fipeFora, setFipeFora] = useState(false);
  const feita = useRef(-1);
  const espera = useRef<number | undefined>(undefined);
  const interagiu = useRef(false);
  const router = useRouter();
  const log = useRef<HTMLOListElement>(null);
  const cartao = useRef<HTMLDivElement>(null);
  const isca = useRef<HTMLInputElement>(null);

  // A conversa começa no navegador: robô que só lê a página e prévia de link não entram no funil
  useEffect(() => {
    if (feita.current === tentativa) return; // O modo estrito do React roda duas vezes
    feita.current = tentativa;
    iniciar(endereco, origemAnotada()).then(
      (r) => setInicio("conversa" in r ? { estado: "pronta", conversa: r.conversa } : { estado: "erro", erro: r.erro }),
      () => setInicio({ estado: "erro", erro: SEM_INTERNET }),
    );
  }, [endereco, tentativa]);

  useEffect(() => {
    const timer = espera;
    return () => window.clearTimeout(timer.current);
  }, []);

  const semVeiculo = respostas.some((r) => r.semVeiculo);
  // RF47: sem o e-mail, ou já logada com ele, a senha não aparece
  const emailDado = respostas.find((r) => r.pergunta === "email")?.valor;
  const semSenha = emailDado !== undefined && logada?.email === emailDado;
  const atual = proximaPergunta(respostas.map((r) => r.pergunta), pedeVeiculo, semVeiculo, semSenha);
  const valorDe = (p: Pergunta) => respostas.find((r) => r.pergunta === p && !r.semVeiculo)?.valor ?? "";
  const textoDe = (p: Pergunta) => respostas.find((r) => r.pergunta === p && !r.semVeiculo)?.texto ?? "";
  const cotaVeiculo = pedeVeiculo && !semVeiculo;

  const tipo = valorDe("tipo") as TipoDeVeiculo | "";
  const raiz = tipo && !fipeFora ? `${CAMINHO_DO_TIPO[tipo]}/brands` : null;
  const desistir = () => setFipeFora(true);
  const marcas = useListaDaFipe(cotaVeiculo && raiz ? raiz : null, desistir);
  const modelos = useListaDaFipe(cotaVeiculo && raiz && valorDe("marca") ? `${raiz}/${valorDe("marca")}/models` : null, desistir);
  const anos = useListaDaFipe(
    cotaVeiculo && raiz && valorDe("marca") && valorDe("modelo") ? `${raiz}/${valorDe("marca")}/models/${valorDe("modelo")}/years` : null,
    desistir,
  );

  // A conversa rola dentro do cartão, e a última fala fica sempre à vista. A página só rola o necessário
  // para o cartão inteiro aparecer, e só depois que a pessoa começou: ao abrir, ela fica no topo
  const quantas = respostas.length + Number(digitando) + Number(enviando) + Number(!!aviso) + Number(!!pronto) + Number(recusou);
  useEffect(() => {
    if (!interagiu.current) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior });
    cartao.current?.scrollIntoView({ block: "nearest", behavior });
  }, [quantas, atual, entrarNaConta]);

  // Quando o rodapé cresce (um aviso embaixo do campo, a lista de anos) ou a tela muda de tamanho, a
  // conversa continua no fim. Quem subiu para reler fica onde está
  useEffect(() => {
    const el = log.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let noFim = true;
    const aoRolar = () => {
      noFim = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    };
    const observador = new ResizeObserver(() => {
      if (noFim) el.scrollTop = el.scrollHeight;
    });
    el.addEventListener("scroll", aoRolar, { passive: true });
    observador.observe(el);
    return () => {
      observador.disconnect();
      el.removeEventListener("scroll", aoRolar);
    };
  }, []);

  const mostrarDigitando = () => {
    interagiu.current = true;
    window.clearTimeout(espera.current);
    setDigitando(true);
    espera.current = window.setTimeout(() => setDigitando(false), ESPERA);
  };

  const responderCom = (r: Omit<Resposta, "perguntou">) => {
    if (inicio.estado !== "pronta") return;
    const resposta = { ...r, perguntou: fala(r.pergunta, primeiroNome(valorDe("nome")), pedeVeiculo, fipeFora, entrarNaConta) };
    const depois = [...respostas, resposta];
    setAviso(null);
    setCorrigindo(null);
    setRespostas(depois);
    mostrarDigitando();
    // Quem pula o veículo não passou por ele: conta quando responder o estado
    if (r.semVeiculo) return;
    const dados =
      r.pergunta === "nome" ? { nome: r.valor }
      : r.pergunta === "celular" ? { celular: r.valor }
      : r.pergunta === "uf" ? { sem_veiculo: depois.some((x) => x.semVeiculo) }
      : {};
    // Só conta no funil: se falhar, a conversa segue, e tudo vai de novo no envio
    const conversa = inicio.conversa;
    const registro = responder({ conversa, pergunta: r.pergunta, ...dados });
    // Quem não vê a senha passa por ela: marca logo depois do e-mail, na ordem, para não contar como parada
    const pulaSenha = r.pergunta === "email" && logada?.email === r.valor;
    (pulaSenha ? registro.then(() => responder({ conversa, pergunta: "senha" })) : registro).catch(() => undefined);
  };

  const aceitar = async () => {
    if (inicio.estado !== "pronta") return;
    interagiu.current = true;
    setAceitando(true);
    setAviso(null);
    const r = await responder({ conversa: inicio.conversa, pergunta: "acordo" }).catch(() => ({ ok: false as const, erro: SEM_INTERNET }));
    setAceitando(false);
    // Sem o de acordo gravado, o pedido não entra no fim: aqui a tela espera
    if (!r.ok) return setAviso({ erro: r.erro, recomecar: "recomecar" in r && r.recomecar });
    setRecusou(false);
    setRespostas([{ pergunta: "acordo", valor: "sim", texto: "Tudo bem, vamos lá", perguntou: fala("acordo", "", pedeVeiculo, false) }]);
    mostrarDigitando();
  };

  const corrigir = () => {
    window.clearTimeout(espera.current);
    setDigitando(false);
    setAviso(null);
    setEntrarNaConta(false);
    setCorrigindo(respostas.at(-1) ?? null);
    setRespostas(respostas.slice(0, -1));
  };

  const enviarPedido = async () => {
    if (inicio.estado !== "pronta") return;
    interagiu.current = true;
    setEnviando(true);
    setAviso(null);
    const r = await enviar({
      conversa: inicio.conversa,
      site: isca.current?.value ?? "",
      nome: valorDe("nome"),
      celular: valorDe("celular"),
      email: valorDe("email"),
      uf: valorDe("uf"),
      ...(cotaVeiculo ? { tipo, fipe_marca: valorDe("marca"), fipe_modelo: valorDe("modelo"), fipe_ano: valorDe("ano") } : {}),
    }).catch(() => ({ erro: "Não deu para enviar agora. Confira a internet e tente de novo." }));
    setEnviando(false);
    if (!("pronto" in r)) return setAviso({ erro: r.erro, recomecar: "recomecar" in r && r.recomecar });
    setPronto(r.pronto);
    // RF47: quem tem conta acompanha pela área do cliente, que já abre com o pedido novo. Com a
    // proposta pronta, abre na montagem do plano, com os adicionais (RF56)
    if (r.pronto.naConta) router.replace(r.pronto.proposta ? montagem(r.pronto.numero, true) : `/conta?pedido=${r.pronto.numero}`);
  };

  const recomecar = () => {
    window.clearTimeout(espera.current);
    setRespostas([]);
    setCorrigindo(null);
    setPronto(null);
    setAviso(null);
    setRecusou(false);
    setDigitando(false);
    setFipeFora(false);
    setEntrarNaConta(false);
    setInicio({ estado: "carregando" });
    setTentativa((t) => t + 1);
  };

  const perguntas = perguntasDo(cotaVeiculo, !semSenha);
  const feitas = pronto ? perguntas.length + 1 : respostas.filter((r) => perguntas.includes(r.pergunta)).length;
  const ultima = respostas.at(-1);
  // A conta criada ou aberta não se desfaz: a resposta da senha fica, e o que veio antes dela também
  const comConta = respostas.some((r) => r.pergunta === "senha" && r.valor === "conta");
  const podeCorrigir = !digitando && !enviando && !pronto && ultima !== undefined && ultima.pergunta !== "acordo" && !(ultima.pergunta === "senha" && comConta);
  // Quem já entrou na área do cliente encontra as primeiras respostas preenchidas
  const daConta: Partial<Record<Pergunta, string>> = conta ? { nome: conta.nome, celular: conta.celular, email: conta.email } : {};
  const inicial = (p: Pergunta) => (corrigindo?.pergunta === p && !corrigindo.semVeiculo ? corrigindo.valor : (daConta[p] ?? ""));
  const nome = primeiroNome(valorDe("nome"));
  const naConta = !!valorDe("email") && logada?.email === valorDe("email");
  const idDaConversa = inicio.estado === "pronta" ? inicio.conversa : "";
  // Com a conversa andando, o cartão cabe na tela, abaixo do cabeçalho, e ela rola por dentro. Até 768 px,
  // ele para acima do botão dos cookies, que fica no canto. Antes de começar, o cartão tem a altura do que
  // mostra: numa tela baixa, a pergunta do de acordo não fica cortada
  const comecou = respostas.length > 0 || recusou;

  return (
    <div
      ref={cartao}
      className={`mx-auto flex max-w-2xl scroll-mt-20 scroll-mb-18 flex-col rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5 md:scroll-mb-4 ${comecou ? "max-h-[max(26rem,calc(100dvh-9.5rem))] md:max-h-[max(26rem,calc(100dvh-6.5rem))]" : ""}`}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-linha px-4 py-3 md:px-6">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-indigo-fundo">
          <Image src="/marca/simbolo-claro.svg" alt="" width={24} height={24} unoptimized />
        </span>
        <p className="min-w-0 flex-1 leading-tight">
          <strong className="font-titulo text-lg">Pantrex</strong>
          <span className="block text-sm text-grafite">{pedeVeiculo ? "A sua cotação em poucas perguntas" : "O seu contato em poucas perguntas"}</span>
        </p>
        <div
          role="progressbar"
          aria-label="Andamento da conversa"
          aria-valuemin={0}
          aria-valuemax={perguntas.length + 1}
          aria-valuenow={feitas}
          aria-valuetext={`${feitas} de ${perguntas.length + 1}`}
          className="h-2 w-20 shrink-0 overflow-hidden rounded-full bg-nevoa sm:w-28"
        >
          <div className="suave h-full rounded-full bg-sol" style={{ width: `${(feitas * 100) / (perguntas.length + 1)}%` }} />
        </div>
      </header>

      <ol
        ref={log}
        role="log"
        aria-label="Conversa com a Pantrex"
        className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 py-5 scrollbar-thin md:px-6"
      >
        <DoBot>
          {pedeVeiculo
            ? "Oi! Em poucas perguntas, a gente monta a sua cotação aqui mesmo, com os preços de hoje."
            : "Oi! Em poucas perguntas, você deixa o seu contato e um consultor chama você."}
        </DoBot>

        {respostas.map((r, i) => (
          <Fragment key={i}>
            <DoBot>{r.perguntou}</DoBot>
            <DoCliente aoCorrigir={podeCorrigir && i === respostas.length - 1 ? corrigir : undefined}>{r.texto}</DoCliente>
          </Fragment>
        ))}

        {respostas.length === 0 && <DoBot>{fala("acordo", "", pedeVeiculo, false)}</DoBot>}
        {recusou && respostas.length === 0 && (
          <>
            <DoCliente>Prefiro não</DoCliente>
            <DoBot>
              Sem problema: sem o de acordo, a gente não guarda nada. Se mudar de ideia, é só tocar em “Tudo bem”. Você também pode{" "}
              <Link href="/planos" className="font-semibold text-indigo-forte underline underline-offset-4">conhecer os planos</Link>.
            </DoBot>
          </>
        )}

        {digitando || enviando ? (
          <Digitando>{enviando && cotaVeiculo ? "Calculando os planos" : undefined}</Digitando>
        ) : pronto ? (
          <Final pronto={pronto} pedeVeiculo={pedeVeiculo} />
        ) : (
          respostas.length > 0 &&
          (atual ? (
            <DoBot>{fala(atual, nome, pedeVeiculo, fipeFora, entrarNaConta)}</DoBot>
          ) : (
            <Resumo pedeVeiculo={pedeVeiculo} semVeiculo={semVeiculo} textoDe={textoDe} naConta={naConta} />
          ))
        )}

        {aviso && !enviando && (
          <DoBot tom="perigo">
            <span role="alert">{aviso.erro}</span>
          </DoBot>
        )}
      </ol>

      <div className="min-h-20 shrink-0 rounded-b-cartao border-t border-linha bg-nevoa/50 px-4 py-4 md:px-6">
        {inicio.estado === "erro" ? (
          <div className="space-y-3">
            <p role="alert" className="font-medium text-perigo">{inicio.erro}</p>
            <Botao onClick={recomecar}>Tentar de novo</Botao>
          </div>
        ) : aviso?.recomecar ? (
          <Botao estilo="destaque" icone="seguir" onClick={recomecar}>Começar de novo</Botao>
        ) : pronto ? (
          <AcoesDoFinal pronto={pronto} />
        ) : digitando || enviando ? null : respostas.length === 0 ? (
          <div className="flex flex-wrap items-center gap-3">
            <Botao estilo="destaque" ocupado={aceitando || inicio.estado === "carregando"} onClick={aceitar}>Tudo bem, vamos lá</Botao>
            {!recusou && (
              <Botao
                estilo="discreto"
                onClick={() => {
                  interagiu.current = true;
                  setRecusou(true);
                }}
              >
                Prefiro não
              </Botao>
            )}
          </div>
        ) : atual === null ? (
          <div className="space-y-2">
            {/* Isca para robôs: escondida de quem usa e de quem ouve a tela */}
            <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden">
              <label>
                Deixe em branco
                <input ref={isca} name="site" tabIndex={-1} autoComplete="off" />
              </label>
            </div>
            <Botao estilo="destaque" icone="enviadas" className="w-full sm:w-auto" onClick={enviarPedido}>
              {cotaVeiculo ? "Gerar minha cotação" : "Enviar pedido"}
            </Botao>
          </div>
        ) : atual === "nome" ? (
          <CampoDaConversa key="nome" rotulo="Seu nome" inicial={inicial("nome")} ler={lerNome} autoComplete="name" maxLength={120}
            aoResponder={(valor) => responderCom({ pergunta: "nome", valor, texto: valor })} />
        ) : atual === "celular" ? (
          <CampoDaConversa key="celular" rotulo="Celular com DDD" inicial={celularBr(inicial("celular"))} ler={lerCelular} type="tel" inputMode="tel"
            autoComplete="tel-national" placeholder="(11) 91234-5678" maxLength={20}
            aoResponder={(valor) => responderCom({ pergunta: "celular", valor, texto: celularBr(valor) })} />
        ) : atual === "email" ? (
          <CampoDaConversa key="email" rotulo="E-mail" inicial={inicial("email")} ler={lerEmail} type="email" inputMode="email" autoComplete="email" maxLength={160}
            placeholder="voce@exemplo.com"
            aoResponder={(valor) => responderCom({ pergunta: "email", valor, texto: valor })} />
        ) : atual === "senha" ? (
          <CampoDaSenha
            key={entrarNaConta ? "entrar" : "criar"}
            entrar={entrarNaConta}
            email={valorDe("email")}
            pedir={(senha) =>
              pedirConta(
                { conversa: idDaConversa, email: valorDe("email"), senha, nome: valorDe("nome"), celular: valorDe("celular") },
                entrarNaConta ? "entrar" : "criar",
              )
            }
            aoEntrar={(criada) => {
              setLogada({ email: valorDe("email"), nome: valorDe("nome"), celular: valorDe("celular") });
              responderCom({ pergunta: "senha", valor: "conta", texto: criada ? "Senha criada" : "Entrei na minha conta" });
            }}
            aoPedirSenha={() => setEntrarNaConta(true)}
            aoRecomecar={(erro) => setAviso({ erro, recomecar: true })}
            pular={() => responderCom({ pergunta: "senha", valor: "", texto: "Agora não" })}
          />
        ) : atual === "uf" ? (
          <EscolhaDoEstado key="uf" inicial={inicial("uf")} aoResponder={(uf) => responderCom({ pergunta: "uf", valor: uf, texto: ESTADOS[uf] ?? uf })} />
        ) : (
          <div className="space-y-3">
            {atual === "tipo" ? (
              <div role="group" aria-label="Tipo do veículo" className="grid grid-cols-3 gap-2">
                {TIPOS.map(([valor, nomeDoTipo]) => (
                  <button
                    key={valor}
                    type="button"
                    onClick={() => responderCom({ pergunta: "tipo", valor, texto: nomeDoTipo })}
                    className="suave flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-cartao border-2 border-linha bg-papel px-2 py-2 font-semibold text-grafite hover:border-indigo-forte hover:text-indigo-fundo"
                  >
                    <Icone nome={valor} className="size-8" />
                    {nomeDoTipo}
                  </button>
                ))}
              </div>
            ) : fipeFora ? null : atual === "marca" ? (
              <Busca key="marca" paraCima rotulo="Marca" icone="escudo" dica="Digite para achar, como chevrolet" vazio="Nada com esse nome. Confira como se escreve ou siga sem o veículo."
                itens={marcas.itens} carregando={marcas.carregando} escolhido={null}
                aoEscolher={(m) => responderCom({ pergunta: "marca", valor: m.code, texto: m.name })} />
            ) : atual === "modelo" ? (
              <Busca key="modelo" paraCima rotulo="Modelo" icone={tipo || "carro"} dica="Digite uma parte do nome" vazio="Nada com esse nome. Tente só uma parte, ou siga sem o veículo."
                itens={modelos.itens} carregando={modelos.carregando} escolhido={null}
                aoEscolher={(m) => responderCom({ pergunta: "modelo", valor: m.code, texto: m.name })} />
            ) : (
              <Anos itens={anos.itens} carregando={anos.carregando} aoEscolher={(a) => responderCom({ pergunta: "ano", valor: a.code, texto: nomeDoAno(a.name) })} />
            )}
            <Botao
              estilo={fipeFora ? "principal" : "discreto"}
              onClick={() => responderCom({ pergunta: atual, valor: "", texto: "Vou seguir sem o veículo", semVeiculo: true })}
            >
              Seguir sem o veículo
            </Botao>
          </div>
        )}
      </div>
    </div>
  );
}

/** O que a Pantrex pergunta em cada etapa */
function fala(p: Pergunta, nome: string, pedeVeiculo: boolean, fipeFora: boolean, entrarNaConta = false): ReactNode {
  if (fipeFora && ehDoVeiculo(p) && p !== "tipo") return "A tabela FIPE não respondeu agora. Siga sem o veículo: o consultor confirma os dados com você.";
  switch (p) {
    case "acordo":
      return (
        <>
          Para um consultor falar com você, a gente guarda o seu nome e o seu celular conforme você responde, como explica a{" "}
          <Link href="/privacidade" target="_blank" className="font-semibold text-indigo-forte underline underline-offset-4">política de privacidade</Link>.
          Tudo bem?
        </>
      );
    case "nome":
      return "Como você se chama?";
    case "celular":
      return `Prazer, ${nome}! Qual é o seu celular com DDD? O consultor usa só para falar com você sobre a cotação.`;
    case "email":
      return "Qual é o seu e-mail? É com ele que você entra na área do cliente para acompanhar a cotação.";
    case "senha":
      return entrarNaConta
        ? "Este e-mail já tem conta na Pantrex. Digite a senha dela para entrar."
        : "Quer acompanhar a cotação e pagar sem precisar chamar ninguém? Crie uma senha para a sua área do cliente.";
    case "tipo":
      return "Agora o veículo, para a cotação sair com os preços. Ele é carro, moto ou caminhão?";
    case "marca":
      return "Qual é a marca?";
    case "modelo":
      return "E o modelo? Digite uma parte do nome para achar na lista da tabela FIPE.";
    case "ano":
      return "De que ano é o modelo?";
    case "uf":
      return pedeVeiculo ? "Em que estado o veículo circula? É ele que define a tabela de preços." : "Em que estado você está?";
  }
}

function DoBot({ children, tom }: { children: ReactNode; tom?: "perigo" }) {
  return (
    <li className="balao-chega flex max-w-[88%] sm:max-w-[80%]">
      <span className="sr-only">Pantrex: </span>
      <div className={`rounded-2xl rounded-tl-md px-4 py-2.5 [overflow-wrap:anywhere] ${tom === "perigo" ? "bg-perigo-claro font-medium text-perigo" : "bg-nevoa text-noite"}`}>
        {children}
      </div>
    </li>
  );
}

function DoCliente({ children, aoCorrigir }: { children: ReactNode; aoCorrigir?: () => void }) {
  return (
    <li className="balao-chega ml-auto flex max-w-[88%] flex-col items-end gap-0.5 sm:max-w-[80%]">
      <span className="sr-only">Você: </span>
      <div className="rounded-2xl rounded-tr-md bg-indigo-forte px-4 py-2.5 text-white [overflow-wrap:anywhere]">{children}</div>
      {aoCorrigir && (
        <button type="button" onClick={aoCorrigir} className="cursor-pointer rounded-full px-2 py-1.5 text-sm font-semibold text-indigo-forte underline-offset-4 hover:underline">
          Corrigir
        </button>
      )}
    </li>
  );
}

function Digitando({ children }: { children?: ReactNode }) {
  return (
    <li className="flex">
      <div className="flex items-center gap-2 rounded-2xl rounded-tl-md bg-nevoa px-4 py-3 text-grafite">
        <span aria-hidden="true" className="flex gap-1">
          {[0, 150, 300].map((atraso) => (
            <span key={atraso} className="size-2 rounded-full bg-grafite/60 motion-safe:animate-pulse" style={{ animationDelay: `${atraso}ms` }} />
          ))}
        </span>
        {children ? <span>{children}…</span> : <span className="sr-only">Escrevendo…</span>}
      </div>
    </li>
  );
}

function Resumo({ pedeVeiculo, semVeiculo, textoDe, naConta }: { pedeVeiculo: boolean; semVeiculo: boolean; textoDe: (p: Pergunta) => string; naConta: boolean }) {
  const linhas: [string, string][] = [
    ["Nome", textoDe("nome")],
    ["Celular", textoDe("celular")],
    ["E-mail", textoDe("email")],
    ...(naConta ? [["Conta", "Na sua área do cliente"] as [string, string]] : []),
    ...(pedeVeiculo
      ? [["Veículo", semVeiculo ? "O consultor completa com você" : `${textoDe("marca")} ${textoDe("modelo")}, ${textoDe("ano")}`] as [string, string]]
      : []),
    ["Estado", textoDe("uf")],
  ];
  return (
    <DoBot>
      <p>Confira se está tudo certo:</p>
      <dl className="mt-2 space-y-1.5 rounded-xl bg-papel px-3 py-2.5 text-sm">
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo} className="flex flex-col sm:flex-row sm:gap-2">
            <dt className="shrink-0 text-grafite sm:w-20">{rotulo}</dt>
            <dd className="font-semibold">{valor}</dd>
          </div>
        ))}
      </dl>
    </DoBot>
  );
}

function Final({ pronto, pedeVeiculo }: { pronto: Pronto; pedeVeiculo: boolean }) {
  const { cliente, numero, vendedor, proposta, comVeiculo, foraDaTabela, naConta } = pronto;
  return (
    <>
      <DoBot>
        Pronto, {cliente}! O seu pedido é o nº <strong>{numero}</strong>.
      </DoBot>
      <DoBot>
        {proposta
          ? `A sua cotação já saiu, com os planos e os preços de hoje. ${vendedor} vai atender você e tirar as dúvidas.`
          : foraDaTabela
            ? `O seu veículo não tem plano na nossa tabela de preços. ${vendedor} confere os dados com você: se algum estiver errado, a cotação é refeita.`
            : comVeiculo
              ? `${vendedor} vai conferir os valores do seu veículo e preparar a proposta.`
              : `${vendedor} vai falar com você${pedeVeiculo ? " com os planos e os valores" : ""}.`}
      </DoBot>
      <DoBot>
        {naConta
          ? proposta
            ? `Abrindo a sua área do cliente para você montar o plano, com os adicionais que quiser, e pagar pelo Pix ou pelo cartão.`
            : `Abrindo a sua área do cliente: lá você vê a proposta, paga e conversa com ${vendedor}, quando quiser.`
          : proposta
            ? `Para contratar, abra a cotação e toque em Quero este plano: lá você cria o acesso à sua área e paga pelo Pix ou pelo cartão.`
            : `${vendedor} fala com você pelo celular que você informou.`}
      </DoBot>
    </>
  );
}

/** RF56. A montagem do plano do pedido na área do cliente; "novo" mostra as boas-vindas de quem veio da conversa */
const montagem = (numero: number, novo = false) => `/conta/pedidos/${numero}/plano${novo ? "?novo=1" : ""}`;

function AcoesDoFinal({ pronto }: { pronto: Pronto }) {
  const { numero, proposta, naConta } = pronto;
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      {proposta && naConta && (
        <BotaoLink estilo="destaque" icone="adicionais" href={montagem(numero, true)}>
          Montar o meu plano
        </BotaoLink>
      )}
      {proposta && (
        <BotaoLink estilo={naConta ? "secundario" : "destaque"} icone="cotacoes" href={`/p/${proposta}`} target="_blank" rel="noopener">
          Ver minha cotação
        </BotaoLink>
      )}
      {naConta && !proposta && (
        <BotaoLink estilo="destaque" icone="cliente" href={`/conta?pedido=${numero}`}>
          Abrir a minha área
        </BotaoLink>
      )}
      {!proposta && <BotaoLink estilo="secundario" href="/planos">Conhecer os planos</BotaoLink>}
    </div>
  );
}

/** Uma resposta escrita: confere na hora, com a mesma regra que o servidor usa */
function CampoDaConversa({ rotulo, inicial, ler, aoResponder, ...input }: {
  rotulo: string;
  inicial: string;
  ler: (texto: string) => Leitura;
  aoResponder: (valor: string) => void;
} & Pick<React.ComponentProps<"input">, "type" | "inputMode" | "autoComplete" | "placeholder" | "maxLength">) {
  const [texto, setTexto] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const id = useId();
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const r = ler(texto);
        if ("erro" in r) setErro(r.erro);
        else aoResponder(r.valor);
      }}
      className="space-y-2"
    >
      <label htmlFor={id} className="sr-only">{rotulo}</label>
      <div className="flex gap-2">
        <input
          {...input}
          id={id}
          // Só aparece depois de a pessoa responder a anterior: o foco segue a conversa
          autoFocus
          enterKeyHint="send"
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            setErro(null);
          }}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${id}-erro` : undefined}
          placeholder={input.placeholder ?? rotulo}
          className="min-h-12 w-full min-w-0 flex-1 rounded-full border border-[#8f919b] bg-papel px-4 text-noite placeholder:text-grafite hover:border-indigo aria-invalid:border-perigo"
        />
        <button type="submit" aria-label="Enviar resposta" title="Enviar resposta" className="grid size-12 shrink-0 cursor-pointer place-items-center rounded-full bg-indigo-forte text-white hover:bg-indigo-fundo">
          <Icone nome="enviadas" />
        </button>
      </div>
      {erro && <p id={`${id}-erro`} role="alert" className="px-2 text-sm font-medium text-perigo">{erro}</p>}
    </form>
  );
}

/**
 * RF47. A senha da conta: criar uma nova ou entrar na que o e-mail já tem. Ela fica só neste campo até
 * ir para o servidor, e o balão da conversa mostra "Senha criada", nunca a senha.
 */
function CampoDaSenha({ entrar, email, pedir, aoEntrar, aoPedirSenha, aoRecomecar, pular }: {
  entrar: boolean;
  email: string;
  pedir: (senha: string) => Promise<PedidoDeConta>;
  aoEntrar: (criada: boolean) => void;
  aoPedirSenha: () => void;
  aoRecomecar: (erro: string) => void;
  pular: () => void;
}) {
  const [senha, setSenha] = useState("");
  const [ver, setVer] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const id = useId();

  async function enviarSenha() {
    if (ocupado) return;
    const lida = entrar ? (senha ? { valor: senha } : { erro: "Digite a sua senha." }) : lerSenha(senha);
    if ("erro" in lida) return setErro(lida.erro);
    setOcupado(true);
    setErro(null);
    const r = await pedir(senha).catch((): PedidoDeConta => ({ ok: false, erro: SEM_INTERNET }));
    setOcupado(false);
    if (r.ok) return aoEntrar(r.criada);
    if (r.recomecar) return aoRecomecar(r.erro);
    if (r.pedeSenha) {
      setSenha("");
      return aoPedirSenha();
    }
    setErro(r.erro);
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void enviarSenha();
      }}
      className="space-y-2"
    >
      {/* Para o gerenciador de senhas guardar a senha junto do e-mail certo */}
      <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
      <label htmlFor={id} className="sr-only">{entrar ? "Senha da sua conta" : "Crie uma senha"}</label>
      <div className="flex gap-2">
        <div className="@container relative min-w-0 flex-1">
          <input
            id={id}
            name="senha"
            type={ver ? "text" : "password"}
            autoFocus
            enterKeyHint="send"
            autoComplete={entrar ? "current-password" : "new-password"}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={72}
            value={senha}
            onChange={(e) => {
              setSenha(e.target.value);
              setErro(null);
            }}
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? `${id}-ajuda ${id}-erro` : `${id}-ajuda`}
            placeholder={entrar ? "Senha da sua conta" : "Crie uma senha"}
            className={`min-h-12 w-full rounded-full border border-[#8f919b] bg-papel py-2 pl-4 text-noite placeholder:text-grafite hover:border-indigo aria-invalid:border-perigo ${ESPACO_DO_OLHO}`}
          />
          <BotaoDeVer ver={ver} aoTrocar={() => setVer(!ver)} className="rounded-full" />
        </div>
        <button
          type="submit"
          disabled={ocupado}
          aria-label={entrar ? "Entrar na conta" : "Criar a conta"}
          title={entrar ? "Entrar na conta" : "Criar a conta"}
          className="grid size-12 shrink-0 cursor-pointer place-items-center rounded-full bg-indigo-forte text-white hover:bg-indigo-fundo disabled:cursor-wait disabled:opacity-60"
        >
          <Icone nome="enviadas" />
        </button>
      </div>
      <p id={`${id}-ajuda`} className="px-2 text-sm text-grafite">
        {entrar
          ? "Esqueceu a senha? Toque em Agora não e siga: o consultor ajuda você a criar outra."
          : "Pelo menos 8 caracteres. É com ela que você entra na área do cliente."}
      </p>
      {erro && <p id={`${id}-erro`} role="alert" className="px-2 text-sm font-medium text-perigo">{erro}</p>}
      {ocupado && <p role="status" className="px-2 text-sm text-grafite">{entrar ? "Entrando na sua conta…" : "Criando a sua conta…"}</p>}
      <Botao estilo="discreto" disabled={ocupado} onClick={pular}>Agora não</Botao>
    </form>
  );
}

function EscolhaDoEstado({ inicial, aoResponder }: { inicial: string; aoResponder: (uf: string) => void }) {
  const [uf, setUf] = useState(inicial);
  const [erro, setErro] = useState<string | undefined>();
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (Object.hasOwn(ESTADOS, uf)) aoResponder(uf);
        else setErro("Escolha o estado.");
      }}
      className="flex items-start gap-2"
    >
      <Selecao rotulo="Estado" rotuloOculto icone="regionais" value={uf} erro={erro} className="min-w-0 flex-1" autoFocus
        onChange={(e) => {
          setUf(e.target.value);
          setErro(undefined);
        }}
      >
        <option value="">Escolha o estado</option>
        {ESTADOS_EM_ORDEM.map(([sigla, nomeDoEstado]) => <option key={sigla} value={sigla}>{nomeDoEstado}</option>)}
      </Selecao>
      <button type="submit" aria-label="Enviar resposta" title="Enviar resposta" className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-indigo-forte text-white hover:bg-indigo-fundo">
        <Icone nome="enviadas" />
      </button>
    </form>
  );
}

function Anos({ itens, carregando, aoEscolher }: { itens: { code: string; name: string }[]; carregando: boolean; aoEscolher: (a: { code: string; name: string }) => void }) {
  if (carregando) return <p className="text-grafite">Buscando os anos na tabela FIPE…</p>;
  if (!itens.length) return <p className="text-grafite">Não achei os anos desse modelo na tabela FIPE. Corrija o modelo ou siga sem o veículo.</p>;
  return (
    <div role="group" aria-label="Ano do modelo" className="flex max-h-40 flex-wrap gap-2 overflow-y-auto p-0.5 scrollbar-thin">
      {itens.map((a) => (
        <button
          key={a.code}
          type="button"
          onClick={() => aoEscolher(a)}
          className="suave min-h-11 cursor-pointer rounded-full border border-linha bg-papel px-4 font-semibold hover:border-indigo-forte hover:text-indigo-fundo"
        >
          {nomeDoAno(a.name)}
        </button>
      ))}
    </div>
  );
}
