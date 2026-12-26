import { lerCpf } from "./cobranca";

// ------------------------------------------------------------------ o cartão digitado na Pantrex (RF57)
/**
 * RF57. O cartão que o cliente digita na Pantrex. Vai do servidor direto para o Asaas, que processa o
 * pagamento: nada disto é gravado, nem no banco nem no registro do servidor. Do cartão, o sistema só
 * fica com a bandeira e os 4 últimos números, que o Asaas devolve depois de aprovado.
 */
export interface DadosDoCartao {
  /** Só os números */
  numero: string;
  /** Como está impresso no cartão */
  nome: string;
  /** "01" a "12" */
  mes: string;
  /** Com 4 números: "2029" */
  ano: string;
  cvv: string;
}

/** Quem é o titular do cartão: o Asaas pede para analisar o pagamento */
export interface TitularDoCartao {
  /** Só os números */
  cpf: string;
  /** Só os números */
  cep: string;
  /** O número do endereço: "120", "120-A" ou "S/N" */
  numero_endereco: string;
}

export const CAMPOS_DO_CARTAO = ["numero", "nome", "validade", "cvv", "cpf", "cep", "numero_endereco"] as const;
export type CampoDoCartao = (typeof CAMPOS_DO_CARTAO)[number];

/** O formulário como chega: cada campo como a pessoa digitou, com espaços, pontos e barras */
export type CartaoDigitado = Record<CampoDoCartao, string>;

/** RF57. O que a tela recebe do servidor depois de mandar o cartão. limparCvv: o cartão foi recusado */
export type RespostaDoCartao =
  | { ok: true; situacao: "aprovado" | "em_analise" | "ja_pago" }
  | { ok: false; erro: string; erros?: Partial<Record<CampoDoCartao, string>>; limparCvv?: true };

export type CartaoLido =
  | { ok: true; cartao: DadosDoCartao; titular: TitularDoCartao }
  | { ok: false; erros: Partial<Record<CampoDoCartao, string>> };

/** Qualquer coisa que chegue vira texto curto: o que passa disso não é um cartão */
const texto = (recebido: unknown, campo: CampoDoCartao) => {
  const v = (recebido as Record<string, unknown> | null)?.[campo];
  return typeof v === "string" ? v.slice(0, 80) : "";
};

/**
 * De 13 a 19 números, como todo cartão. A conta do dígito final fica com o Asaas: no sandbox, os
 * cartões de teste dele (como o 4444 4444 4444 4444) não passam nela e precisam chegar lá
 */
function lerNumero(digitado: string): string | { erro: string } {
  const n = digitado.replace(/[\s.-]/g, "");
  if (!n) return { erro: "Digite o número do cartão." };
  if (!/^\d{13,19}$/.test(n)) return { erro: "Confira o número do cartão: são de 13 a 19 números." };
  return n;
}

function lerNome(digitado: string): string | { erro: string } {
  const nome = digitado.trim().replace(/\s+/g, " ");
  if (!nome) return { erro: "Digite o nome como está impresso no cartão." };
  if (nome.length > 60) return { erro: "Use até 60 letras, como está impresso no cartão." };
  if (!/^\p{L}[\p{L} .'-]+$/u.test(nome)) return { erro: "Use só letras, como está impresso no cartão." };
  return nome;
}

/** MM/AA, ou MM/AAAA. O cartão vale até o último dia do mês impresso, pela data de São Paulo */
function lerValidade(digitado: string, hoje: string): { mes: string; ano: string } | { erro: string } {
  const lido = /^(\d{2})\/?(\d{2}|\d{4})$/.exec(digitado.replace(/\s/g, ""));
  if (!lido) return { erro: digitado.trim() ? "Escreva a validade como 08/29." : "Digite a validade do cartão, como 08/29." };
  const [, mes = "", fim = ""] = lido;
  if (Number(mes) < 1 || Number(mes) > 12) return { erro: "Confira a validade: o mês vai de 01 a 12." };
  const ano = fim.length === 2 ? `20${fim}` : fim;
  const agora = hoje.slice(0, 7);
  if (`${ano}-${mes}` < agora) return { erro: "Este cartão já venceu. Use outro cartão." };
  if (Number(ano) > Number(hoje.slice(0, 4)) + 20) return { erro: "Confira o ano da validade." };
  return { mes, ano };
}

function lerCep(digitado: string): string | { erro: string } {
  const n = digitado.replace(/[\s.-]/g, "");
  if (!/^\d{8}$/.test(n) || n === "00000000") return { erro: n ? "Confira o CEP: são 8 números." : "Digite o CEP do endereço do titular." };
  return n;
}

function lerNumeroDoEndereco(digitado: string): string | { erro: string } {
  const n = digitado.trim().replace(/\s+/g, " ").toUpperCase();
  if (!n) return { erro: "Digite o número do endereço. Sem número, escreva S/N." };
  if (!/^[\p{L}\d][\p{L}\d /-]{0,9}$/u.test(n)) return { erro: "Use até 10 letras ou números, como 120 ou S/N." };
  return n;
}

/**
 * RF57. Confere o cartão antes de ele sair do servidor, com os mesmos erros que a tela mostra ao lado
 * de cada campo. A tela confere antes também, para quem digita ver o erro na hora; quem decide é esta.
 */
export function conferirCartao(recebido: unknown, hoje: string): CartaoLido {
  const erros: Partial<Record<CampoDoCartao, string>> = {};
  const numero = lerNumero(texto(recebido, "numero"));
  const nome = lerNome(texto(recebido, "nome"));
  const validade = lerValidade(texto(recebido, "validade"), hoje);
  const cvv = texto(recebido, "cvv").trim();
  const cpfDigitado = texto(recebido, "cpf");
  const cpf = lerCpf(cpfDigitado);
  const cep = lerCep(texto(recebido, "cep"));
  const numeroDoEndereco = lerNumeroDoEndereco(texto(recebido, "numero_endereco"));

  if (typeof numero !== "string") erros.numero = numero.erro;
  if (typeof nome !== "string") erros.nome = nome.erro;
  if ("erro" in validade) erros.validade = validade.erro;
  if (!/^\d{3,4}$/.test(cvv)) erros.cvv = "Digite o código de segurança: os 3 ou 4 números do verso do cartão.";
  if (!cpf) erros.cpf = cpfDigitado.trim() ? "Confira o CPF do titular: os números não batem." : "Digite o CPF do titular do cartão.";
  if (typeof cep !== "string") erros.cep = cep.erro;
  if (typeof numeroDoEndereco !== "string") erros.numero_endereco = numeroDoEndereco.erro;

  if (
    Object.keys(erros).length ||
    typeof numero !== "string" ||
    typeof nome !== "string" ||
    "erro" in validade ||
    !cpf ||
    typeof cep !== "string" ||
    typeof numeroDoEndereco !== "string"
  ) {
    return { ok: false, erros };
  }
  return {
    ok: true,
    cartao: { numero, nome, mes: validade.mes, ano: validade.ano, cvv },
    titular: { cpf, cep, numero_endereco: numeroDoEndereco },
  };
}
