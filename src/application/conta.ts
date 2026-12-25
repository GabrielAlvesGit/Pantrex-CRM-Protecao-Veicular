import { z } from "zod";
import { lerSenha } from "@/domain/conta";
import { lerCelular, lerEmail, lerNome, type Leitura } from "@/domain/conversa";

/** Passa o texto pela leitura do domínio: o mesmo que a tela confere, o servidor confere de novo. */
const lido = (ler: (texto: string) => Leitura) =>
  z.string().max(400).transform((texto, ctx) => {
    const r = ler(texto);
    if ("erro" in r) {
      ctx.addIssue({ code: "custom", message: r.erro });
      return z.NEVER;
    }
    return r.valor;
  });

const email = lido(lerEmail).pipe(z.email("Confira o e-mail: falta alguma parte, como o @ ou o .com."));

/** RF47. A conta criada na conversa: o e-mail que a pessoa deixou, a senha nova, o nome e o celular. */
export const regraDaContaNova = z.object({
  conversa: z.uuid(),
  email,
  senha: lido(lerSenha),
  nome: lido(lerNome),
  celular: lido(lerCelular),
});

/** Entrar numa conta que já existe: a senha não passa pela regra da senha nova, só pelo tamanho. */
export const regraDeEntrar = z.object({
  email,
  senha: z.string().min(1, "Digite a sua senha.").max(200, "Confira a senha: ela tem até 72 caracteres."),
});

/** A senha nova pelo link que o consultor mandou. O código é o que veio depois do # do link. */
export const regraDaNovaSenha = z.object({
  codigo: z.string().regex(/^[\w-]{20,200}$/, "Este link não está completo. Peça um novo ao seu consultor pelo WhatsApp."),
  senha: lido(lerSenha),
});

export type TipoDaConta = "cliente" | "equipe" | "outra" | null;
export type Entrada = "ok" | "senha_errada" | "muitas_tentativas";

/** O que o caso de uso precisa do Supabase Auth. O servidor liga ao de verdade; o teste, a um falso. */
export interface Contas {
  /** Que conta usa o e-mail: de cliente, da equipe, outra, ou nenhuma (null) */
  tipoDaConta(email: string): Promise<TipoDaConta>;
  /**
   * Cria a conta já marcada como cliente. "existe": outra chegou antes com o mesmo e-mail.
   * "senha_fraca": a regra de senha do Supabase Auth pede mais que a nossa.
   */
  criar(dados: { email: string; senha: string; nome: string; celular: string }): Promise<"criada" | "existe" | "senha_fraca">;
  /** Entra e deixa a sessão do cliente no cookie dele */
  entrar(email: string, senha: string): Promise<Entrada>;
}

export type ContaNaConversa =
  | { situacao: "entrou"; criada: boolean }
  /** O e-mail já tem conta, e a senha digitada não é a dela: a conversa pede a senha */
  | { situacao: "pede_senha" }
  | { situacao: "erro"; motivo: "senha_errada" | "senha_fraca" | "muitas_tentativas" };

/**
 * RF47. Na conversa, depois do e-mail: cria a conta e entra, ou entra na que já existe. Nunca cria
 * duas para o mesmo e-mail, e conta da equipe nunca vira conta de cliente. A conta da equipe recebe
 * a mesma resposta da conta de cliente com a senha errada, para a conversa não contar quem é da
 * equipe, e a senha dela nem é tentada: entrar criaria uma sessão nova e derrubaria a do painel.
 */
export async function contaNaConversa(
  contas: Contas,
  dados: { email: string; senha: string; nome: string; celular: string; modo: "criar" | "entrar" },
): Promise<ContaNaConversa> {
  const tipo = await contas.tipoDaConta(dados.email);
  if (tipo === "equipe" || tipo === "outra") return senhaQueNaoConfere(dados.modo);

  if (tipo === null && dados.modo === "criar") {
    const r = await contas.criar(dados);
    if (r === "criada") return entrarDepois(contas, dados, true);
    if (r === "senha_fraca") return { situacao: "erro", motivo: "senha_fraca" };
  }

  // Já tem conta de cliente: quem digitou a senha certa entra, mesmo achando que criava uma nova
  const entrada = await contas.entrar(dados.email, dados.senha);
  if (entrada === "ok") return { situacao: "entrou", criada: false };
  if (entrada === "muitas_tentativas") return { situacao: "erro", motivo: "muitas_tentativas" };
  return senhaQueNaoConfere(dados.modo);
}

/** Quem criava ouve que o e-mail já tem conta e que falta a senha dela; quem entrava, que a senha não confere */
const senhaQueNaoConfere = (modo: "criar" | "entrar"): ContaNaConversa =>
  modo === "criar" ? { situacao: "pede_senha" } : { situacao: "erro", motivo: "senha_errada" };

async function entrarDepois(contas: Contas, dados: { email: string; senha: string }, criada: boolean): Promise<ContaNaConversa> {
  const entrada = await contas.entrar(dados.email, dados.senha);
  if (entrada === "ok") return { situacao: "entrou", criada };
  // A conta nasceu, mas a sessão não: quem tentar de novo entra com a mesma senha
  return { situacao: "erro", motivo: entrada === "muitas_tentativas" ? "muitas_tentativas" : "senha_errada" };
}

/**
 * RF47. A área do cliente: entrar com e-mail e senha. Conta da equipe recebe a mesma resposta de
 * senha errada (não diz quem é da equipe) e não tenta entrar, pelo mesmo motivo do de cima.
 */
export async function entrarNaArea(contas: Contas, dados: { email: string; senha: string }): Promise<Entrada> {
  const tipo = await contas.tipoDaConta(dados.email);
  if (tipo !== "cliente") return "senha_errada";
  return contas.entrar(dados.email, dados.senha);
}
