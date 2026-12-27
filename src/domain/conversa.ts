import { somarDias } from "@/domain/motor/basico";
import { limparCelular } from "@/lib/formato";

/**
 * RF41 e RF42. A conversa do site faz uma pergunta por vez, nesta ordem. O banco guarda a etapa
 * mais adiantada de cada conversa, com a mesma ordem (privado.ordem_da_etapa): mude as duas juntas.
 */
export const ETAPAS_DA_CONVERSA = ["abriu", "acordo", "nome", "celular", "email", "senha", "tipo", "marca", "modelo", "ano", "uf", "enviou"] as const;

export type EtapaDaConversa = (typeof ETAPAS_DA_CONVERSA)[number];
export type Pergunta = Exclude<EtapaDaConversa, "abriu" | "enviou">;

const DO_VEICULO: readonly Pergunta[] = ["tipo", "marca", "modelo", "ano"];

export const ehDoVeiculo = (p: Pergunta) => DO_VEICULO.includes(p);

/** Como cada etapa aparece em Conversão por etapa */
export const NOME_DA_ETAPA: Record<Exclude<EtapaDaConversa, "abriu">, string> = {
  acordo: "De acordo com a privacidade",
  nome: "Nome",
  celular: "Celular",
  email: "E-mail",
  senha: "Senha da conta",
  tipo: "Tipo do veículo",
  marca: "Marca",
  modelo: "Modelo",
  ano: "Ano",
  uf: "Estado",
  enviou: "Enviou o pedido",
};

export const ordemDa = (etapa: EtapaDaConversa) => ETAPAS_DA_CONVERSA.indexOf(etapa);

/**
 * As perguntas de um formulário, na ordem. A senha (RF47) vem logo depois do e-mail. Sem o veículo,
 * o estado vem depois dela. O funil sempre conta a senha: quem não a vê passa por ela.
 */
export const perguntasDo = (pedeVeiculo: boolean, pedeSenha = true): Pergunta[] => [
  "acordo",
  "nome",
  "celular",
  "email",
  ...(pedeSenha ? (["senha"] as const) : []),
  ...(pedeVeiculo ? DO_VEICULO : []),
  "uf",
];

/**
 * O que perguntar agora. Quem segue sem o veículo (ou fica sem a tabela FIPE) pula o resto dele, e
 * quem já entrou na conta com o e-mail que deu pula a senha.
 * Null: tudo respondido, falta só conferir e enviar.
 */
export function proximaPergunta(respondidas: readonly Pergunta[], pedeVeiculo: boolean, semVeiculo: boolean, semSenha = false): Pergunta | null {
  return perguntasDo(pedeVeiculo && !semVeiculo, !semSenha).find((p) => !respondidas.includes(p)) ?? null;
}

// ------------------------------------------------------------------ respostas
export type Leitura = { valor: string } | { erro: string };

/** Tira o que não se vê (caracteres de controle, de largura zero e de troca de direção) e junta os espaços */
export const limparTexto = (texto: string) =>
  texto.normalize("NFC").replace(/\p{Cf}/gu, "").replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();

/** Letras de qualquer língua, com acento, apóstrofo, ponto e hífen: "Ana Maria", "D'Ávila", "Jr." */
const NOME = /^\p{L}[\p{L}\p{M}'’. -]*$/u;

export function lerNome(texto: string): Leitura {
  const nome = limparTexto(texto);
  if (!nome) return { erro: "Digite o seu nome." };
  if (nome.length > 120) return { erro: "Use até 120 letras." };
  if (!NOME.test(nome) || (nome.match(/\p{L}/gu)?.length ?? 0) < 2) return { erro: "Escreva o seu nome só com letras, como Maria Souza." };
  return { valor: nome };
}

export function lerCelular(texto: string): Leitura {
  const numeros = limparCelular(limparTexto(texto));
  if (!numeros) return { erro: "Digite o seu celular com DDD." };
  if (!/^[1-9]{2}(9\d{8}|[2-9]\d{7})$/.test(numeros)) return { erro: "Digite o celular com DDD, como (11) 91234-5678." };
  return { valor: numeros };
}

/** O e-mail é obrigatório (26/12): é com ele que o cliente entra na área do cliente. O servidor confere de novo. */
export function lerEmail(texto: string): Leitura {
  const email = limparTexto(texto).toLowerCase();
  if (!email) return { erro: "Digite o seu e-mail." };
  if (email.length > 160) return { erro: "Use até 160 letras." };
  if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email)) return { erro: "Confira o e-mail: falta alguma parte, como o @ ou o .com." };
  return { valor: email };
}

export const primeiroNome = (nome: string) => limparTexto(nome).split(" ")[0] ?? "";

// ------------------------------------------------------------------ funil (RF42)
export interface LinhaDoFunil {
  etapa: Exclude<EtapaDaConversa, "abriu">;
  /** Viram a pergunta: responderam a anterior */
  chegaram: number;
  /** Responderam e foram adiante */
  passaram: number;
  /** Viram a pergunta e saíram sem responder */
  pararam: number;
  /** Quantos passaram, sobre quantos abriram a conversa, em pontos inteiros */
  pct: number;
  /** Quem saiu nesta pergunta já tinha deixado o celular: dá para chamar */
  comCelular: boolean;
}

export interface Funil {
  abriram: number;
  linhas: LinhaDoFunil[];
  /** A linha onde mais gente saiu, ou -1 se ninguém saiu */
  maiorParada: number;
  enviaram: number;
  /** Saíram no meio depois de deixar o celular */
  pararamComCelular: number;
  /** Saíram antes de deixar o celular, sem contato para chamar */
  pararamSemCelular: number;
}

/**
 * Monta o funil a partir de quantas conversas pararam em cada etapa. Quem pulou o veículo conta
 * como tendo passado pelas perguntas dele.
 */
export function montarFunil(porEtapa: Partial<Record<EtapaDaConversa, number>>, pedeVeiculo: boolean): Funil {
  const noMinimo = (etapa: EtapaDaConversa) =>
    ETAPAS_DA_CONVERSA.reduce((soma, e) => (ordemDa(e) >= ordemDa(etapa) ? soma + Math.max(0, porEtapa[e] ?? 0) : soma), 0);

  const abriram = noMinimo("abriu");
  let chegaram = abriram;
  const linhas = [...perguntasDo(pedeVeiculo), "enviou" as const].map((etapa) => {
    const passaram = noMinimo(etapa);
    const linha = {
      etapa,
      chegaram,
      passaram,
      pararam: chegaram - passaram,
      pct: abriram ? Math.round((passaram * 100) / abriram) : 0,
      comCelular: ordemDa(etapa) > ordemDa("celular"),
    };
    chegaram = passaram;
    return linha;
  });

  const maiorParada = linhas.reduce((maior, l, i) => (l.pararam > 0 && (maior < 0 || l.pararam > linhas[maior]!.pararam) ? i : maior), -1);
  const enviaram = linhas.at(-1)?.passaram ?? 0;
  const pararamComCelular = linhas.reduce((soma, l) => (l.comCelular ? soma + l.pararam : soma), 0);
  return { abriram, linhas, maiorParada, enviaram, pararamComCelular, pararamSemCelular: abriram - enviaram - pararamComCelular };
}

/**
 * Quantas perguntas a pessoa respondeu, de quantos passos (as perguntas mais a conferência).
 * Conta pela ordem, e não pela posição na lista: vale também se o formulário mudou depois.
 */
export function progressoDa(ultima: EtapaDaConversa, pedeVeiculo: boolean): { respondidas: number; total: number } {
  const perguntas = perguntasDo(pedeVeiculo);
  const respondidas = perguntas.filter((p) => ordemDa(p) <= ordemDa(ultima)).length;
  return { respondidas: ultima === "enviou" ? perguntas.length + 1 : respondidas, total: perguntas.length + 1 };
}

/**
 * A pergunta em que a pessoa saiu: a seguinte à última que respondeu. Quem pula o veículo só fica
 * marcado ao responder o estado, então aqui as perguntas do veículo sempre contam.
 */
export function ondeParou(ultima: EtapaDaConversa, pedeVeiculo: boolean): string {
  if (ultima === "enviou") return "Enviou o pedido";
  const perguntas = perguntasDo(pedeVeiculo);
  const seguinte = ultima === "abriu" ? perguntas[0] : perguntas[perguntas.indexOf(ultima as Pergunta) + 1];
  return seguinte ? NOME_DA_ETAPA[seguinte] : "Conferência, antes de enviar";
}

// ------------------------------------------------------------------ dia a dia (RF42)
export interface ConversasDoDia {
  /** "aaaa-mm-dd", no calendário de São Paulo */
  dia: string;
  abriram: number;
  /** Das conversas abertas neste dia, quantas chegaram ao pedido */
  enviaram: number;
}

/**
 * Os `dias` do período, do mais antigo até `hoje`, um por dia. O banco manda só os dias com conversa:
 * os outros entram com zero, e um dia fora do período fica de fora.
 */
export function montarDiaADia(porDia: readonly ConversasDoDia[], dias: number, hoje: string): ConversasDoDia[] {
  const doBanco = new Map(porDia.map((d) => [d.dia, d]));
  return Array.from({ length: dias }, (_, i) => {
    const dia = somarDias(hoje, i - dias + 1);
    return { dia, abriram: doBanco.get(dia)?.abriram ?? 0, enviaram: doBanco.get(dia)?.enviaram ?? 0 };
  });
}
