import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Contas, Ligacao, PedidoDaProposta, TipoDaConta } from "@/application/conta";
import type { Cobranca } from "@/domain/cobranca";
import type { PedidoDoCliente } from "@/domain/conta";
import type { Cotacao, Negociacao } from "@/domain/negociacao";
import type { VeiculoAchado } from "@/infrastructure/fipe";
import { clienteDaConta, clienteSecreto } from "./clientes";
import { dados, ErroDoBanco } from "./repositorios";

export interface Conta {
  id: string;
  email: string;
  /** O nome e o celular que a pessoa deu na conversa em que criou a conta */
  nome: string;
  celular: string;
}

const texto = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * RF47. Quem está logado na área do cliente, ou null. Vale só a conta marcada como cliente no
 * app_metadata, que só o servidor grava; o user_metadata o próprio usuário muda, então não decide nada.
 */
export const obterConta = cache(async (): Promise<Conta | null> => {
  const banco = await clienteDaConta();
  const { data } = await banco.auth.getUser();
  const u = data.user;
  if (!u || u.app_metadata?.tipo !== "cliente") return null;
  return { id: u.id, email: (u.email ?? "").toLowerCase(), nome: texto(u.user_metadata?.nome), celular: texto(u.user_metadata?.celular) };
});

/** Toda página e toda ação da área do cliente começa por aqui */
export async function exigirConta(): Promise<Conta> {
  const conta = await obterConta();
  if (!conta) redirect("/conta/entrar");
  return conta;
}

/** O Supabase Auth de verdade, para o caso de uso de src/application/conta.ts */
export const contas: Contas = {
  async tipoDaConta(email) {
    const { data, error } = await clienteSecreto().rpc("tipo_da_conta", { p_email: email });
    if (error) throw new Error(`tipo_da_conta: ${error.message}`);
    return (data ?? null) as TipoDaConta;
  },

  async criar({ email, senha, nome, celular }) {
    const { error } = await clienteSecreto().auth.admin.createUser({
      email,
      password: senha,
      // Sem um servidor de e-mail próprio, o Supabase não manda a confirmação para fora da equipe do projeto
      email_confirm: true,
      app_metadata: { tipo: "cliente" },
      user_metadata: { nome, celular },
    });
    if (!error) return "criada";
    if (error.code === "email_exists" || error.code === "user_already_exists") return "existe";
    if (error.code === "weak_password") return "senha_fraca";
    throw new Error(`criar conta: ${error.code ?? error.status} ${error.message}`);
  },

  async entrar(email, senha) {
    const banco = await clienteDaConta();
    const { data, error } = await banco.auth.signInWithPassword({ email, password: senha });
    if (error) {
      if (error.status === 429) return "muitas_tentativas";
      if (error.code === "invalid_credentials") return "senha_errada";
      throw new Error(`entrar na conta: ${error.code ?? error.status} ${error.message}`);
    }
    // O caso de uso já barrou a equipe antes da senha; isto é a segunda porta
    if (data.user?.app_metadata?.tipo !== "cliente") {
      await banco.auth.signOut({ scope: "local" });
      return "senha_errada";
    }
    return "ok";
  },
};

/**
 * RF47. O código de uso único do link de nova senha, que o consultor manda pelo WhatsApp. Só para
 * conta de cliente: o link nunca abre a conta de alguém da equipe. Null: a conta não existe mais.
 * O Supabase não manda e-mail nenhum aqui: só devolve o código.
 */
export async function codigoDeNovaSenha(contaId: string): Promise<string | null> {
  const admin = clienteSecreto().auth.admin;
  const { data, error } = await admin.getUserById(contaId);
  if (error) {
    if (error.status === 404) return null;
    throw new Error(`ler a conta: ${error.code ?? error.status} ${error.message}`);
  }
  const email = data.user.email;
  if (!email || data.user.app_metadata?.tipo !== "cliente") return null;
  const link = await admin.generateLink({ type: "recovery", email });
  if (link.error) throw new Error(`link de nova senha: ${link.error.code ?? link.error.status} ${link.error.message}`);
  return link.data.properties.hashed_token;
}

/**
 * RF47. Se a conta tem pedido de outro consultor. O link de nova senha abre a conta inteira, e por
 * ela o consultor veria o pedido do colega; com um assim, quem gera o link é o administrador. Lido
 * com a chave do servidor, porque o consultor não enxerga os pedidos dos outros.
 */
export async function temPedidoDeOutroConsultor(contaId: string, consultor: string): Promise<boolean> {
  const { count, error } = await clienteSecreto()
    .from("negociacoes")
    .select("id", { count: "exact", head: true })
    .eq("conta_id", contaId)
    .neq("vendedor_id", consultor);
  if (error || count === null) throw new Error(`pedidos da conta: ${error?.message ?? "sem contagem"}`);
  return count > 0;
}

export type TrocaDeSenha = "trocada" | "mesma" | "vencido" | "recusada" | "muitas_tentativas";

/**
 * RF47. Troca a senha pelo código do link: o código abre a sessão da conta e, com ela, a senha nova
 * é gravada. Se a troca falhar depois, a sessão é desfeita: ninguém fica dentro da conta sem saber
 * a senha. "mesma": digitou a senha que já tinha, então sabe qual é, e fica dentro. Depois da troca,
 * as outras sessões da conta são fechadas: quem entrou com a senha de antes sai.
 */
export async function trocarSenhaPeloLink(codigo: string, senha: string): Promise<TrocaDeSenha> {
  const banco = await clienteDaConta();
  const { data, error } = await banco.auth.verifyOtp({ type: "recovery", token_hash: codigo });
  if (error) {
    if (error.status === 429) return "muitas_tentativas";
    if (error.code === "otp_expired" || error.status === 403) return "vencido";
    throw new Error(`código de nova senha: ${error.code ?? error.status} ${error.message}`);
  }
  if (data.user?.app_metadata?.tipo !== "cliente") {
    await banco.auth.signOut({ scope: "local" });
    return "vencido";
  }
  const troca = await banco.auth.updateUser({ password: senha });
  if (!troca.error || troca.error.code === "same_password") {
    // O link pode ter sido pedido porque outra pessoa entrou na conta. A troca já valeu; se fechar
    // as outras sessões falhar, o cliente segue dentro e o motivo fica no log
    const saida = await banco.auth.signOut({ scope: "others" });
    if (saida.error) console.error("Fechar as outras sessões da conta:", saida.error.code ?? saida.error.status, saida.error.message);
    return troca.error ? "mesma" : "trocada";
  }
  await banco.auth.signOut({ scope: "local" });
  if (troca.error.code === "weak_password") return "recusada";
  throw new Error(`gravar a senha nova: ${troca.error.code ?? troca.error.status} ${troca.error.message}`);
}

/** RF51. O pedido da proposta com o que a área precisa. Lido com a chave do servidor: nunca vai para a tela. */
export async function lerPedidoDaProposta(negociacao: string): Promise<PedidoDaProposta | null> {
  return dados(
    await clienteSecreto()
      .from("negociacoes")
      .select("conta_id, cliente_email, cliente_nome, cliente_celular")
      .eq("id", negociacao)
      .maybeSingle<PedidoDaProposta>(),
  );
}

/**
 * RF51. Liga a conta de cliente do e-mail ao pedido da proposta, pela função do banco, que confere
 * de novo com o pedido travado e escreve no histórico. Só depois de a senha conferir, ou com a sessão
 * da própria conta: o e-mail nunca vem direto da tela.
 */
export async function vincularContaPelaProposta(token: string, email: string): Promise<Ligacao> {
  const { error } = await clienteSecreto().rpc("vincular_conta_pela_proposta", { p: { token, email } });
  if (!error) return "ligada";
  if (error.code === "CT001") return "outra_conta";
  if (error.code === "CT002") return "outro_email";
  // Sem o e-mail anotado no pedido, o link não abre a área de ninguém
  if (error.code === "CT003") return "sem_email";
  throw new ErroDoBanco(error.code ?? "", error.message);
}

export async function sairDaConta() {
  const banco = await clienteDaConta();
  await banco.auth.signOut({ scope: "local" });
}

/** Os pedidos da conta logada, pela função do banco, que confere o token do próprio cliente */
export async function lerMinhaConta(): Promise<PedidoDoCliente[]> {
  const banco = await clienteDaConta();
  const { data, error } = await banco.rpc("minha_conta");
  if (error) throw new Error(`minha_conta: ${error.message}`);
  return ((data as { pedidos?: PedidoDoCliente[] } | null)?.pedidos ?? []) as PedidoDoCliente[];
}

/**
 * RF48 a RF50. Um pedido da conta, pelo número, com a cotação mais recente dele, para o servidor
 * calcular a troca de plano e cancelar. Lido com a chave do servidor e sempre preso à conta: o número
 * de um pedido de outra pessoa não devolve nada. A cotação nunca vai inteira para a tela.
 */
export async function pedidoDaConta(contaId: string, numero: number): Promise<{ id: string; numero: number; cotacao: Cotacao | null } | null> {
  if (!Number.isSafeInteger(numero) || numero < 1) return null;
  const banco = clienteSecreto();
  const pedido = await banco
    .from("negociacoes")
    .select("id, numero")
    .eq("conta_id", contaId)
    .eq("numero", numero)
    .maybeSingle<{ id: string; numero: number }>();
  if (pedido.error) throw new Error(`pedido da conta: ${pedido.error.message}`);
  if (!pedido.data) return null;
  // A mais recente, como o banco a define (privado.ultima_cotacao): a de maior número
  const cotacao = await banco
    .from("cotacoes")
    .select("*")
    .eq("negociacao_id", pedido.data.id)
    .order("numero", { ascending: false })
    .limit(1)
    .maybeSingle<Cotacao>();
  if (cotacao.error) throw new Error(`cotação do pedido: ${cotacao.error.message}`);
  return { ...pedido.data, cotacao: cotacao.data };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** RF57. Uma cobrança de um pedido da conta, com o que o servidor precisa para ela ser paga na Pantrex */
export interface CobrancaParaPagar {
  cobranca: Cobranca;
  pedido: { id: string; numero: number; cliente_celular: string };
  /** O link da proposta mais recente: a adesão com o prazo vencido se paga de novo por ela */
  proposta: string | null;
}

/**
 * RF57. A cobrança, achada pelo pedido e pelo id dela, sempre presa à conta: o id de uma cobrança de
 * outra pessoa, ou de outro pedido, não devolve nada. Lida com a chave do servidor: o id da cobrança
 * no Asaas, o Pix e o celular não vão inteiros para a tela.
 */
export async function cobrancaParaPagar(contaId: string, numero: number, cobrancaId: string): Promise<CobrancaParaPagar | null> {
  if (!Number.isSafeInteger(numero) || numero < 1 || !UUID.test(cobrancaId)) return null;
  const banco = clienteSecreto();
  const pedido = await banco
    .from("negociacoes")
    .select("id, numero, cliente_celular")
    .eq("conta_id", contaId)
    .eq("numero", numero)
    .maybeSingle<CobrancaParaPagar["pedido"]>();
  if (pedido.error) throw new Error(`pedido da cobrança: ${pedido.error.message}`);
  if (!pedido.data) return null;
  const [cobranca, cotacao] = await Promise.all([
    banco.from("cobrancas").select("*").eq("id", cobrancaId).eq("negociacao_id", pedido.data.id).maybeSingle<Cobranca>(),
    banco.from("cotacoes").select("token").eq("negociacao_id", pedido.data.id).order("numero", { ascending: false }).limit(1).maybeSingle<{ token: string }>(),
  ]);
  if (cobranca.error) throw new Error(`cobrança para pagar: ${cobranca.error.message}`);
  if (cotacao.error) throw new Error(`proposta da cobrança: ${cotacao.error.message}`);
  if (!cobranca.data) return null;
  return { cobranca: cobranca.data, pedido: pedido.data, proposta: cotacao.data?.token ?? null };
}

/** RF56. O pedido inteiro, quem atende e a proposta mais recente: só para o servidor montar o plano */
export interface PedidoParaMontar {
  negociacao: Negociacao;
  autor: { id: string; nome: string; whatsapp: string; base_id: string | null };
  ultima: Cotacao | null;
}

/**
 * RF56. O que o servidor precisa quando o cliente monta o plano: o veículo do pedido, o consultor
 * (a cotação sai em nome dele, como a da conversa do site) e a proposta mais recente, de onde vêm o
 * cupom e a adesão. Lido com a chave do servidor e sempre preso à conta; nada disso vai para a tela.
 */
export async function pedidoParaMontar(contaId: string, numero: number): Promise<PedidoParaMontar | null> {
  if (!Number.isSafeInteger(numero) || numero < 1) return null;
  const banco = clienteSecreto();
  const pedido = await banco
    .from("negociacoes")
    .select("*, vendedor:perfis(id, nome, whatsapp, base_id)")
    .eq("conta_id", contaId)
    .eq("numero", numero)
    .maybeSingle<Negociacao & { vendedor: PedidoParaMontar["autor"] | null }>();
  if (pedido.error) throw new Error(`pedido para montar: ${pedido.error.message}`);
  if (!pedido.data?.vendedor) return null;
  const { vendedor, ...negociacao } = pedido.data;
  const cotacao = await banco
    .from("cotacoes")
    .select("*")
    .eq("negociacao_id", negociacao.id)
    .order("numero", { ascending: false })
    .limit(1)
    .maybeSingle<Cotacao>();
  if (cotacao.error) throw new Error(`proposta para montar: ${cotacao.error.message}`);
  return { negociacao, autor: vendedor, ultima: cotacao.data };
}

/** RF47 (26/12). O pedido depois da correção do veículo, com o que o servidor precisa para cotar em seguida */
export type VeiculoNoPedido =
  | { mudou: false; vendedor: string }
  | {
      mudou: true;
      /** O pedido tinha veículo: o cliente corrigiu. Sem ele, informou */
      corrigido: boolean;
      vendedor: string;
      /** Só para o servidor cotar: nunca vai para a tela */
      negociacao: Negociacao;
      autor: { id: string; nome: string; whatsapp: string; base_id: string };
    };

/**
 * RF47 (26/12). Troca o veículo de um pedido da conta pela função do banco, que confere tudo de novo
 * com o pedido travado. VC001: o pedido já não está fora da tabela nem sem veículo. P0002: o pedido não
 * é desta conta. O mesmo veículo, com o mesmo valor, não grava nada (mudou: false).
 */
export async function corrigirVeiculoDoCliente(p: { conta: string; numero: number } & VeiculoAchado): Promise<VeiculoNoPedido> {
  return dados(await clienteSecreto().rpc("corrigir_veiculo_do_cliente", { p }));
}
