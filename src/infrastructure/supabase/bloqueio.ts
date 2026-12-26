import "server-only";
import { clienteSecreto } from "./clientes";

/** Quantos pedidos cada IP pode fazer e por quanto tempo fica de fora quando passa disso. */
const LIMITES = {
  /** Folgado de propósito: uma equipe inteira de vendas costuma sair pelo mesmo IP */
  pedidos: { p_limite: 600, p_janela: "1 minute", p_bloqueio: "5 minutes" },
  /** A tentativa certa é devolvida: no fim, só senha errada conta */
  senhas: { p_limite: 9, p_janela: "15 minutes", p_bloqueio: "15 minutes" },
  /** Formulário público: quem pede de verdade manda um ou dois */
  formularios: { p_limite: 8, p_janela: "10 minutes", p_bloqueio: "30 minutes" },
  /** RF41: cada página da conversa aberta começa uma. Folgado: no celular, muita gente sai pelo mesmo IP */
  conversas: { p_limite: 30, p_janela: "10 minutes", p_bloqueio: "30 minutes" },
  /** Cada resposta da conversa conta: são umas dez por conversa */
  respostas: { p_limite: 300, p_janela: "10 minutes", p_bloqueio: "15 minutes" },
  /** A tabela FIPE sem login, para o formulário público: dá para escolher vários veículos com folga */
  fipe: { p_limite: 200, p_janela: "10 minutes", p_bloqueio: "10 minutes" },
  /** RF44: cada Pix pedido na proposta fala com o Asaas. Quem paga pede um, ou troca de plano uma vez */
  pix: { p_limite: 10, p_janela: "10 minutes", p_bloqueio: "30 minutes" },
  /** RF47: criar ou entrar na conta pela conversa. Também segura quem testa e-mails para ver quais têm conta */
  contas: { p_limite: 10, p_janela: "30 minutes", p_bloqueio: "30 minutes" },
  /**
   * RF51: em cada proposta, os e-mails que não são o do pedido, de qualquer rede. Folgado e com espera
   * curta: quem tem o link não testa e-mails sem fim, e também não trava o cliente por muito tempo
   */
  propostas: { p_limite: 20, p_janela: "30 minutes", p_bloqueio: "15 minutes" },
  /** RF46: as mensagens do cliente nos atendimentos. Uma conversa de verdade fica bem abaixo disso */
  mensagens: { p_limite: 60, p_janela: "10 minutes", p_bloqueio: "15 minutes" },
  /** RF56: cada plano ou adicional marcado na montagem recalcula os preços. Contado por conta */
  montagens: { p_limite: 300, p_janela: "10 minutes", p_bloqueio: "10 minutes" },
  /** RF56: cada proposta que o cliente gera na montagem, que também cancela a cobrança da anterior. Por conta */
  cotacoes: { p_limite: 12, p_janela: "30 minutes", p_bloqueio: "30 minutes" },
  /**
   * RF57: cada cartão digitado vai à operadora. Quem paga erra um número ou dois; quem testa cartões
   * roubados tenta dezenas. Por IP, com folga para o celular, que divide o IP com muita gente
   */
  cartoes: { p_limite: 20, p_janela: "30 minutes", p_bloqueio: "30 minutes" },
  /** RF57: o mesmo, por conta do cliente, de qualquer rede */
  cartoesDaConta: { p_limite: 8, p_janela: "30 minutes", p_bloqueio: "30 minutes" },
  /** RF58: cada vez que o cliente salva os dados, eles vão a todos os pedidos e ao Asaas. Por conta */
  dadosDaConta: { p_limite: 20, p_janela: "30 minutes", p_bloqueio: "15 minutes" },
  /** RF58: a senha de hoje errada, para trocar o e-mail ou a senha, por conta e de qualquer rede. A certa é devolvida */
  senhasDaConta: { p_limite: 5, p_janela: "15 minutes", p_bloqueio: "15 minutes" },
} as const;

/** Na Vercel, o x-real-ip é escrito por ela: quem acessa não consegue inventar outro. */
export const ipDe = (cabecalhos: Headers) => cabecalhos.get("x-real-ip") ?? cabecalhos.get("x-forwarded-for") ?? "local";

/**
 * Soma ao contador do IP e devolve quantos segundos faltam de bloqueio (0 = liberado).
 * O contador fica no banco porque cada pedido pode cair num servidor diferente.
 * Se ele não responder, o pedido passa: uma falha aqui não pode parar quem está vendendo.
 */
export async function contarAcesso(tipo: keyof typeof LIMITES, ip: string, soma = 1): Promise<number> {
  const { data, error } = await clienteSecreto().rpc("contar_acesso", { p_chave: `${tipo}:${ip}`, p_soma: soma, ...LIMITES[tipo] });
  if (error) console.error("Contador de acessos fora do ar:", error.message);
  return data ?? 0;
}

/**
 * RF57. Igual ao contarAcesso, mas fecha quando o contador não responde: o cartão vai à operadora, e
 * deixar passar sem contar abre a porta para quem testa cartão roubado. Null: não deu para contar.
 */
export async function contarAcessoOuFechar(tipo: keyof typeof LIMITES, chave: string): Promise<number | null> {
  const { data, error } = await clienteSecreto().rpc("contar_acesso", { p_chave: `${tipo}:${chave}`, p_soma: 1, ...LIMITES[tipo] });
  if (error || typeof data !== "number") {
    console.error("Contador do cartão fora do ar:", error?.message ?? "sem resposta");
    return null;
  }
  return data;
}
