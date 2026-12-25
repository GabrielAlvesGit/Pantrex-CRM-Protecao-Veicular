"use client";

import Image from "next/image";
import Link from "next/link";
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useListaDaFipe } from "@/app/painel/negociacoes/use-fipe";
import { origemAnotada } from "@/components/site/anotar-origem";
import { Botao, BotaoLink } from "@/components/ui/botao";
import { Busca } from "@/components/ui/busca";
import { Selecao } from "@/components/ui/campo";
import { Icone } from "@/components/ui/icone";
import { ehDoVeiculo, lerCelular, lerEmail, lerNome, perguntasDo, primeiroNome, proximaPergunta, type Leitura, type Pergunta } from "@/domain/conversa";
import { TIPOS_DE_VEICULO } from "@/domain/negociacao";
import type { TipoDeVeiculo } from "@/domain/tipos";
import { CAMINHO_DO_TIPO } from "@/lib/fipe";
import { celularBr, ESTADOS, linkDoWhatsapp } from "@/lib/formato";
import { enviar, iniciar, responder, type Pronto } from "./acoes";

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

/**
 * RF41. Em vez de um formulário, uma conversa: uma pergunta por vez, e no fim a cotação pronta.
 * Cada resposta marca até onde a pessoa chegou (RF42), para o administrador ver onde ela para.
 */
export function ConversaDoCliente({ endereco, pedeVeiculo }: { endereco: string; pedeVeiculo: boolean }) {
  const [tentativa, setTentativa] = useState(0);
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
  const fim = useRef<HTMLDivElement>(null);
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
  const atual = proximaPergunta(respostas.map((r) => r.pergunta), pedeVeiculo, semVeiculo);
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

  // Desce junto com a conversa, mas só depois que a pessoa começou: ao abrir, a página fica no topo
  const quantas = respostas.length + Number(digitando) + Number(enviando) + Number(!!aviso) + Number(!!pronto) + Number(recusou);
  useEffect(() => {
    if (!interagiu.current) return;
    const suave = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    fim.current?.scrollIntoView({ block: "nearest", behavior: suave ? "smooth" : "auto" });
  }, [quantas]);

  const mostrarDigitando = () => {
    interagiu.current = true;
    window.clearTimeout(espera.current);
    setDigitando(true);
    espera.current = window.setTimeout(() => setDigitando(false), ESPERA);
  };

  const responderCom = (r: Omit<Resposta, "perguntou">) => {
    if (inicio.estado !== "pronta") return;
    const resposta = { ...r, perguntou: fala(r.pergunta, primeiroNome(valorDe("nome")), pedeVeiculo, fipeFora) };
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
    responder({ conversa: inicio.conversa, pergunta: r.pergunta, ...dados }).catch(() => undefined);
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
    if ("pronto" in r) setPronto(r.pronto);
    else setAviso({ erro: r.erro, recomecar: "recomecar" in r && r.recomecar });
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
    setInicio({ estado: "carregando" });
    setTentativa((t) => t + 1);
  };

  const perguntas = perguntasDo(cotaVeiculo);
  const feitas = pronto ? perguntas.length + 1 : respostas.filter((r) => perguntas.includes(r.pergunta)).length;
  const ultima = respostas.at(-1);
  const podeCorrigir = !digitando && !enviando && !pronto && ultima !== undefined && ultima.pergunta !== "acordo";
  const inicial = (p: Pergunta) => (corrigindo?.pergunta === p && !corrigindo.semVeiculo ? corrigindo.valor : "");
  const nome = primeiroNome(valorDe("nome"));

  return (
    <div className="mx-auto max-w-2xl rounded-cartao border border-linha bg-papel shadow-lg shadow-noite/5">
      <header className="flex items-center gap-3 border-b border-linha px-4 py-3 md:px-6">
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

      <ol role="log" aria-label="Conversa com a Pantrex" className="space-y-3 px-4 py-5 md:px-6">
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
          respostas.length > 0 && (atual ? <DoBot>{fala(atual, nome, pedeVeiculo, fipeFora)}</DoBot> : <Resumo pedeVeiculo={pedeVeiculo} semVeiculo={semVeiculo} textoDe={textoDe} />)
        )}

        {aviso && !enviando && (
          <DoBot tom="perigo">
            <span role="alert">{aviso.erro}</span>
          </DoBot>
        )}
      </ol>

      <div ref={fim} className="min-h-20 scroll-mb-4 rounded-b-cartao border-t border-linha bg-nevoa/50 px-4 py-4 md:px-6">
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
            aoResponder={(valor) => responderCom({ pergunta: "email", valor, texto: valor || "Prefiro não deixar" })}
            pular={() => responderCom({ pergunta: "email", valor: "", texto: "Prefiro não deixar" })} />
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
              <Busca key="marca" rotulo="Marca" icone="escudo" dica="Digite para achar, como chevrolet" vazio="Nada com esse nome. Confira como se escreve ou siga sem o veículo."
                itens={marcas.itens} carregando={marcas.carregando} escolhido={null}
                aoEscolher={(m) => responderCom({ pergunta: "marca", valor: m.code, texto: m.name })} />
            ) : atual === "modelo" ? (
              <Busca key="modelo" rotulo="Modelo" icone={tipo || "carro"} dica="Digite uma parte do nome" vazio="Nada com esse nome. Tente só uma parte, ou siga sem o veículo."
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
function fala(p: Pergunta, nome: string, pedeVeiculo: boolean, fipeFora: boolean): ReactNode {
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
      return `Prazer, ${nome}! Qual é o seu celular com DDD? É por ele que o consultor chama você no WhatsApp.`;
    case "email":
      return "Quer deixar também o seu e-mail? É opcional.";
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

function Resumo({ pedeVeiculo, semVeiculo, textoDe }: { pedeVeiculo: boolean; semVeiculo: boolean; textoDe: (p: Pergunta) => string }) {
  const linhas: [string, string][] = [
    ["Nome", textoDe("nome")],
    ["Celular", textoDe("celular")],
    ["E-mail", textoDe("email") === "Prefiro não deixar" ? "Não deixou" : textoDe("email")],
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
  const { cliente, numero, vendedor, proposta, comVeiculo } = pronto;
  return (
    <>
      <DoBot>
        Pronto, {cliente}! O seu pedido é o nº <strong>{numero}</strong>.
      </DoBot>
      <DoBot>
        {proposta
          ? `A sua cotação já saiu, com os planos e os preços de hoje. ${vendedor} vai atender você e tirar as dúvidas pelo WhatsApp.`
          : comVeiculo
            ? `${vendedor} vai conferir os valores do seu veículo e chamar você no WhatsApp.`
            : `${vendedor} vai chamar você no WhatsApp${pedeVeiculo ? " com os planos e os valores" : ""}.`}
      </DoBot>
    </>
  );
}

function AcoesDoFinal({ pronto }: { pronto: Pronto }) {
  const { vendedor, whatsapp, numero, proposta } = pronto;
  const mensagem = `Oi, ${vendedor}! Acabei de enviar o pedido nº ${numero} pelo site da Pantrex.`;
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      {proposta && (
        <BotaoLink estilo="destaque" icone="cotacoes" href={`/p/${proposta}`} target="_blank" rel="noopener">
          Ver minha cotação
        </BotaoLink>
      )}
      {whatsapp && (
        <BotaoLink estilo={proposta ? "secundario" : "destaque"} icone="conversa" href={linkDoWhatsapp(whatsapp, mensagem)} target="_blank" rel="noopener">
          Chamar {vendedor} no WhatsApp
        </BotaoLink>
      )}
      {!proposta && <BotaoLink estilo="secundario" href="/planos">Conhecer os planos</BotaoLink>}
    </div>
  );
}

/** Uma resposta escrita: confere na hora, com a mesma regra que o servidor usa */
function CampoDaConversa({ rotulo, inicial, ler, aoResponder, pular, ...input }: {
  rotulo: string;
  inicial: string;
  ler: (texto: string) => Leitura;
  aoResponder: (valor: string) => void;
  pular?: () => void;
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
      {pular && <Botao estilo="discreto" onClick={pular}>Pular</Botao>}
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
    <div role="group" aria-label="Ano do modelo" className="flex max-h-56 flex-wrap gap-2 overflow-y-auto p-0.5 scrollbar-thin">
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
