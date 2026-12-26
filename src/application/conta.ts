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

/** RF51. A área criada na proposta: o e-mail e a senha nova. O nome e o celular vêm do pedido, no servidor. */
export const regraDaAreaNova = z.object({ email, senha: lido(lerSenha) });

/** Entrar numa conta que já existe: a senha não passa pela regra da senha nova, só pelo tamanho. */
export const regraDeEntrar = z.object({
  email,
  senha: z.string().min(1, "Digite a sua senha.").max(200, "Confira a senha: ela tem até 72 caracteres."),
});

/** A senha nova pelo link que o consultor mandou. O código é o que veio depois do # do link. */
export const regraDaNovaSenha = z.object({
  codigo: z.string().regex(/^[\w-]{20,200}$/, "Este link não está completo. Peça um novo ao seu consultor."),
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

// ------------------------------------------------------------------ a área pela proposta (RF51)
/** O pedido da proposta com o que a área precisa. Fica no servidor: nunca vai para a tela. */
export interface PedidoDaProposta {
  conta_id: string | null;
  /** O e-mail que o consultor anotou, se anotou */
  cliente_email: string | null;
  cliente_nome: string;
  cliente_celular: string;
}

/**
 * Ligar a conta ao pedido: ligada, ou recusada porque o pedido já é de outra conta, é de outro e-mail
 * ou não tem e-mail anotado
 */
export type Ligacao = "ligada" | "outra_conta" | "outro_email" | "sem_email";

export type AreaPelaProposta =
  | { situacao: "pronta"; criada: boolean }
  /** O e-mail já tem conta, e a senha digitada não é a dela: a proposta pede a senha */
  | { situacao: "pede_senha" }
  | { situacao: "erro"; motivo: "senha_errada" | "senha_fraca" | "muitas_tentativas" | Exclude<Ligacao, "ligada"> | "ja_tem_area" };

type PortasDaArea = { contas: Contas; ligar: (email: string) => Promise<Ligacao> };

/**
 * Só o e-mail que o consultor anotou liga a conta. Sem e-mail anotado, ninguém liga pelo link: ele
 * circula, e quem o usasse primeiro ficaria com o pedido de outra pessoa (revisão de segurança, 26/12)
 */
function barrarEmail(pedido: PedidoDaProposta, email: string): "sem_email" | "outro_email" | null {
  if (!pedido.cliente_email) return "sem_email";
  return pedido.cliente_email.trim().toLowerCase() === email.trim().toLowerCase() ? null : "outro_email";
}

type Ligada = { situacao: "pronta"; criada: boolean } | { situacao: "erro"; motivo: Exclude<Ligacao, "ligada"> };

const ligar = async (portas: PortasDaArea, email: string, criada: boolean): Promise<Ligada> => {
  const ligacao = await portas.ligar(email);
  return ligacao === "ligada" ? { situacao: "pronta", criada } : { situacao: "erro", motivo: ligacao };
};

/**
 * RF51. O lead que o consultor cadastrou cria a área do cliente na proposta, antes de pagar: com o
 * e-mail e uma senha nova, ou entrando na conta que o e-mail já tem, pelas regras da conversa
 * (contaNaConversa). A conta nova leva o nome e o celular do pedido. Só o e-mail que o consultor
 * anotou liga a conta, e sem e-mail anotado a proposta não cria o acesso: o link circula, e quem o
 * recebeu repassado não fica com o pedido de outra pessoa. A conferência vem antes de criar a conta,
 * para não sobrar conta sem pedido, e o banco confere tudo de novo com o pedido travado.
 */
export async function areaComSenha(
  portas: PortasDaArea,
  pedido: PedidoDaProposta,
  dados: { email: string; senha: string; modo: "criar" | "entrar" },
): Promise<AreaPelaProposta> {
  // A página estava aberta havia tempo: o pedido ganhou área enquanto isso
  if (pedido.conta_id) return { situacao: "erro", motivo: "ja_tem_area" };
  const barrado = barrarEmail(pedido, dados.email);
  if (barrado) return { situacao: "erro", motivo: barrado };
  const conta = await contaNaConversa(portas.contas, { ...dados, nome: pedido.cliente_nome, celular: pedido.cliente_celular });
  if (conta.situacao !== "entrou") return conta;
  return ligar(portas, dados.email, conta.criada);
}

/** RF51. Quem já está logado na área continua com a conta dela. O e-mail vem da sessão, nunca da tela. */
export async function areaComContaLogada(
  portas: PortasDaArea,
  pedido: PedidoDaProposta,
  conta: { id: string; email: string },
): Promise<Ligada> {
  if (pedido.conta_id) return pedido.conta_id === conta.id ? { situacao: "pronta", criada: false } : { situacao: "erro", motivo: "outra_conta" };
  const barrado = barrarEmail(pedido, conta.email);
  if (barrado) return { situacao: "erro", motivo: barrado };
  return ligar(portas, conta.email, false);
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

// ------------------------------------------------------------------ os dados da conta (RF58)
const senhaAtual = z.string().min(1, "Digite a sua senha atual.").max(200, "Confira a senha: ela tem até 72 caracteres.");

/**
 * RF58. O nome e o celular, pelas mesmas regras da conversa em que a conta nasceu, com a senha de hoje:
 * o celular é por onde o consultor manda o link de nova senha (revisão de segurança, 26/12)
 */
export const regraDosMeusDados = z.object({ nome: lido(lerNome), celular: lido(lerCelular), senha_atual: senhaAtual });
/** RF58. O e-mail novo, com a senha de hoje: quem pega o celular aberto não leva a conta para outro e-mail */
export const regraDoEmailNovo = z.object({ email, senha_atual: senhaAtual });
/** RF58. A senha nova, com a de hoje */
export const regraDaSenhaNova = z.object({ senha_atual: senhaAtual, senha: lido(lerSenha) });

export interface DadosDaConta {
  id: string;
  nome: string;
  celular: string;
  email: string;
}
/** Só os dados que mudam */
export type MudancaNaConta = Partial<Pick<DadosDaConta, "nome" | "celular" | "email">>;

/** O que os casos de uso dos dados precisam do Supabase Auth e do banco */
export interface ContaDoCliente {
  /** Confere a senha de hoje sem mexer na sessão do navegador */
  conferirSenha(email: string, senha: string): Promise<Entrada>;
  tipoDaConta(email: string): Promise<TipoDaConta>;
  /** Grava no login. "existe": o e-mail já é de outra conta */
  gravar(conta: string, mudanca: MudancaNaConta): Promise<"ok" | "existe">;
  /**
   * Confere a senha de hoje e grava a nova na sessão do navegador; as outras sessões da conta fecham.
   * "mesma": a nova é a de hoje. "fraca": o Supabase Auth pede mais que a nossa regra.
   */
  trocarSenha(email: string, atual: string, nova: string): Promise<Entrada | "mesma" | "fraca">;
  /** Leva os dados a todos os pedidos da conta, com o histórico de cada um. Devolve os que mudaram */
  levarAosPedidos(conta: string, mudanca: MudancaNaConta): Promise<{ pedidos: number; clientes: string[] }>;
  /** A troca de senha no histórico de cada pedido da conta */
  registrarSenha(conta: string): Promise<void>;
}

/** O cadastro do cliente no Asaas, que emite as cobranças */
export interface CadastroNoAsaas {
  atualizarCliente(cliente: string, dados: MudancaNaConta): Promise<void>;
}

export type MudancaNosDados =
  | { situacao: "salvo"; pedidos: number }
  | { situacao: "igual" }
  | { situacao: "erro"; motivo: "senha_errada" | "muitas_tentativas" | "em_uso" | "mesma" | "fraca" };

type PortasDosDados = { contas: ContaDoCliente; asaas: CadastroNoAsaas };

/**
 * O Asaas recebe o que mudou, uma vez por cliente de lá (dois pedidos podem ter o mesmo). Uma falha
 * não desfaz nada: os dados já valem na Pantrex, e o erro fica no log.
 */
async function levarAoAsaas(asaas: CadastroNoAsaas, clientes: string[], mudanca: MudancaNaConta) {
  const feitos = await Promise.allSettled([...new Set(clientes)].map((c) => asaas.atualizarCliente(c, mudanca)));
  for (const f of feitos) if (f.status === "rejected") console.error("Cliente do Asaas sem os dados novos:", f.reason instanceof Error ? f.reason.message : f.reason);
}

/**
 * RF58. O cliente muda o nome e o celular: no login, em todos os pedidos da conta, com o histórico de
 * cada um, e no Asaas. Pede a senha de hoje antes de tudo: o consultor manda o link de nova senha
 * para o celular do pedido, e quem pegasse a área aberta trocaria o número e levaria a conta. Os
 * pedidos recebem os dados inteiros, mesmo quando o login já estava igual: um pedido que ficou para
 * trás numa tentativa que caiu no meio se acerta agora, e o banco só escreve no que está diferente.
 */
export async function mudarMeusDados(
  portas: PortasDosDados,
  conta: DadosDaConta,
  dados: { nome: string; celular: string; senha_atual: string },
): Promise<MudancaNosDados> {
  const senha = await portas.contas.conferirSenha(conta.email, dados.senha_atual);
  if (senha !== "ok") return { situacao: "erro", motivo: senha };
  const novos = { nome: dados.nome, celular: dados.celular };
  const noLogin: MudancaNaConta = {
    ...(novos.nome !== conta.nome && { nome: novos.nome }),
    ...(novos.celular !== conta.celular && { celular: novos.celular }),
  };
  const mudouNoLogin = Object.keys(noLogin).length > 0;
  if (mudouNoLogin) await portas.contas.gravar(conta.id, noLogin);
  const { pedidos, clientes } = await portas.contas.levarAosPedidos(conta.id, novos);
  await levarAoAsaas(portas.asaas, clientes, novos);
  return mudouNoLogin || pedidos > 0 ? { situacao: "salvo", pedidos } : { situacao: "igual" };
}

/**
 * RF58. O e-mail com que o cliente entra, que é também o dos pedidos. Pede a senha de hoje antes de
 * tudo, até de dizer se o e-mail novo já tem conta: quem pegou o aparelho aberto não descobre quais
 * e-mails têm conta. Conta da equipe conta como e-mail em uso, sem dizer de quem é.
 */
export async function mudarMeuEmail(portas: PortasDosDados, conta: DadosDaConta, dados: { email: string; senha_atual: string }): Promise<MudancaNosDados> {
  if (dados.email === conta.email) {
    // O mesmo e-mail: só acerta um pedido que tenha ficado para trás
    const { pedidos } = await portas.contas.levarAosPedidos(conta.id, { email: conta.email });
    return pedidos > 0 ? { situacao: "salvo", pedidos } : { situacao: "igual" };
  }
  const senha = await portas.contas.conferirSenha(conta.email, dados.senha_atual);
  if (senha !== "ok") return { situacao: "erro", motivo: senha };
  if ((await portas.contas.tipoDaConta(dados.email)) !== null) return { situacao: "erro", motivo: "em_uso" };
  // Outra conta pode ter chegado ao e-mail entre a pergunta e a gravação: o Supabase Auth decide
  if ((await portas.contas.gravar(conta.id, { email: dados.email })) === "existe") return { situacao: "erro", motivo: "em_uso" };
  const { pedidos, clientes } = await portas.contas.levarAosPedidos(conta.id, { email: dados.email });
  await levarAoAsaas(portas.asaas, clientes, { email: dados.email });
  return { situacao: "salvo", pedidos };
}

/** RF58. A senha da área, com a de hoje. Depois, a troca entra no histórico dos pedidos da conta */
export async function mudarMinhaSenha(portas: Pick<PortasDosDados, "contas">, conta: DadosDaConta, dados: { senha_atual: string; senha: string }): Promise<MudancaNosDados> {
  if (dados.senha === dados.senha_atual) return { situacao: "erro", motivo: "mesma" };
  const troca = await portas.contas.trocarSenha(conta.email, dados.senha_atual, dados.senha);
  if (troca !== "ok") return { situacao: "erro", motivo: troca };
  // A senha já mudou: sem o histórico, ela vale do mesmo jeito
  await portas.contas.registrarSenha(conta.id).catch((e: unknown) => console.error("Troca de senha no histórico:", e instanceof Error ? e.message : e));
  return { situacao: "salvo", pedidos: 0 };
}
