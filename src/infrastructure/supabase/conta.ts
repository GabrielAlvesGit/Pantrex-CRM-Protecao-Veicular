import "server-only";
import type { Session } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { ContaDoCliente, Contas, Entrada, Ligacao, PedidoDaProposta, TipoDaConta } from "@/application/conta";
import type { Cobranca } from "@/domain/cobranca";
import type { PedidoDoCliente } from "@/domain/conta";
import type { Cotacao, Negociacao } from "@/domain/negociacao";
import type { VeiculoAchado } from "@/infrastructure/fipe";
import { clienteDaConta, clienteSecreto, clienteSemSessao } from "./clientes";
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

type ErroDoAuth = { code?: string; status?: number; message: string };
const doAuth = (e: ErroDoAuth) => `${e.code ?? e.status} ${e.message}`;

type Avulso = { certa: true; avulso: ReturnType<typeof clienteSemSessao>; sessao: Session } | { certa: false; falha: Exclude<Entrada, "ok"> };

/** A senha de hoje, numa sessão avulsa. Certa, devolve a sessão que nasceu */
async function entrarAvulso(email: string, senha: string): Promise<Avulso> {
  const avulso = clienteSemSessao();
  const { data, error } = await avulso.auth.signInWithPassword({ email, password: senha });
  if (!error) return { certa: true, avulso, sessao: data.session };
  if (error.status === 429) return { certa: false, falha: "muitas_tentativas" };
  if (error.code === "invalid_credentials") return { certa: false, falha: "senha_errada" };
  throw new Error(`conferir a senha: ${doAuth(error)}`);
}

/** RF58. O login do cliente, para os casos de uso dos dados da conta (src/application/conta.ts) */
export const contaDoCliente: ContaDoCliente = {
  async conferirSenha(email, senha) {
    const r = await entrarAvulso(email, senha);
    if (!r.certa) return r.falha;
    // A sessão só serviu para conferir: fecha, e a do navegador fica como estava
    const saida = await r.avulso.auth.signOut({ scope: "local" });
    if (saida.error) console.error("Fechar a sessão que conferiu a senha:", doAuth(saida.error));
    return "ok";
  },

  tipoDaConta: (email) => contas.tipoDaConta(email),

  async gravar(conta, mudanca) {
    const metadados = { ...(mudanca.nome && { nome: mudanca.nome }), ...(mudanca.celular && { celular: mudanca.celular }) };
    const { error } = await clienteSecreto().auth.admin.updateUserById(conta, {
      // Sem um servidor de e-mail próprio, o Supabase não manda a confirmação: a senha de hoje confirmou que é a pessoa
      ...(mudanca.email && { email: mudanca.email, email_confirm: true }),
      ...(Object.keys(metadados).length > 0 && { user_metadata: metadados }),
    });
    if (!error) return "ok";
    if (error.code === "email_exists" || error.code === "user_already_exists") return "existe";
    throw new Error(`gravar a conta: ${doAuth(error)}`);
  },

  async trocarSenha(email, atual, nova) {
    const r = await entrarAvulso(email, atual);
    if (!r.certa) return r.falha;
    // A sessão que acabou de nascer passa a ser a do navegador: a troca vale nela, que é recente (o
    // Supabase pode pedir login recente para trocar a senha), e o Supabase fecha todas as outras
    const banco = await clienteDaConta();
    const ligada = await banco.auth.setSession({ access_token: r.sessao.access_token, refresh_token: r.sessao.refresh_token });
    if (ligada.error) throw new Error(`sessão nova: ${doAuth(ligada.error)}`);
    const troca = await banco.auth.updateUser({ password: nova });
    if (troca.error) {
      if (troca.error.code === "same_password") return "mesma";
      if (troca.error.code === "weak_password") return "fraca";
      throw new Error(`gravar a senha nova: ${doAuth(troca.error)}`);
    }
    // O Supabase já fecha as outras sessões na troca: fechar de novo garante, e uma falha fica no log
    const saida = await banco.auth.signOut({ scope: "others" });
    if (saida.error) console.error("Fechar as outras sessões da conta:", doAuth(saida.error));
    return "ok";
  },

  async levarAosPedidos(conta, mudanca) {
    const r = dados<{ pedidos: number; clientes_no_asaas: string[] }>(await clienteSecreto().rpc("atualizar_dados_do_cliente", { p: { conta, ...mudanca } }));
    return { pedidos: r.pedidos, clientes: r.clientes_no_asaas };
  },

  async registrarSenha(conta) {
    dados(await clienteSecreto().rpc("registrar_senha_do_cliente", { p_conta: conta }));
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
