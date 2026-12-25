import { seloDoPagamento, type CobrancaNoCard } from "./cobranca";
import type { Leitura } from "./conversa";
import type { TipoDeVeiculo } from "./tipos";

// ------------------------------------------------------------------ a senha (RF47)
/** Senhas que qualquer um tenta primeiro. A lista é curta de propósito: pega o óbvio, sem irritar. */
const OBVIAS = new Set(["12345678", "123456789", "1234567890", "87654321", "senha123", "senha1234", "password", "password1", "qwerty123", "abcd1234", "pantrex123", "mudar123"]);

/**
 * A senha da conta do cliente: de 8 a 72 bytes, que é o que o Supabase Auth aceita guardar.
 * Não tira os espaços: o que a pessoa digitou é a senha. A tela e o servidor usam a mesma regra.
 */
export function lerSenha(texto: string): Leitura {
  if (!texto.trim()) return { erro: "Crie uma senha com pelo menos 8 caracteres." };
  if ([...texto].length < 8) return { erro: "Use pelo menos 8 caracteres." };
  if (new TextEncoder().encode(texto).length > 72) return { erro: "Use até 72 caracteres." };
  if (/^(.)\1+$/u.test(texto) || OBVIAS.has(texto.toLowerCase())) return { erro: "Essa senha é fácil de adivinhar. Misture letras e números." };
  return { valor: texto };
}

// ------------------------------------------------------------------ a área do cliente (RF47)
export type TipoDaEtapa = "aberta" | "ganha" | "perdida";

/** Uma cobrança como a área do cliente recebe: sem os dados do Pix, com o link só enquanto vale pagar */
export interface CobrancaDoCliente extends CobrancaNoCard {
  plano_nome: string | null;
  mensalidade_centavos: number | null;
  link: string | null;
}

/** Um pedido na área do cliente: o que é dele, sem o histórico nem as anotações da equipe */
export interface PedidoDoCliente {
  id: string;
  numero: number;
  criado_em: string;
  tipo: TipoDeVeiculo | null;
  marca: string | null;
  modelo: string | null;
  ano_modelo: number | null;
  uf: string | null;
  etapa_tipo: TipoDaEtapa;
  /** O primeiro nome de quem atende */
  vendedor: string;
  whatsapp: string | null;
  /** A cotação mais recente */
  cotacao: { token: string; valida_ate: string | null; status: string } | null;
  cobrancas: CobrancaDoCliente[];
  assinatura: { plano_nome: string; valor_centavos: number; primeiro_vencimento: string } | null;
}

export type SituacaoDoPedido =
  | { tipo: "em_analise" }
  | { tipo: "proposta_pronta"; ate: string }
  | { tipo: "proposta_vencida" }
  | { tipo: "pix_vencido" }
  | { tipo: "aguardando"; vencimento: string; link: string | null }
  | { tipo: "em_conferencia" }
  | { tipo: "ativa"; plano: string | null; desde: string | null; proxima: CobrancaDoCliente | null }
  | { tipo: "em_aberto"; dias: number; total_centavos: number; quantas: number; link: string | null }
  | { tipo: "encerrado" };

/**
 * Em que pé está o pedido, do ponto de vista do cliente, e o que ele pode fazer. Usa o mesmo selo
 * do card do funil (seloDoPagamento): o cliente e o vendedor nunca veem situações diferentes.
 * Mensalidade em aberto vem antes de tudo; depois, o que o dinheiro diz; por fim, a proposta.
 */
export function situacaoDoPedido(pedido: Pick<PedidoDoCliente, "etapa_tipo" | "cotacao" | "cobrancas">, hoje: string): SituacaoDoPedido {
  const { cobrancas, cotacao } = pedido;
  const selo = seloDoPagamento(cobrancas, hoje);
  const maisAntiga = (lista: CobrancaDoCliente[]) => lista.reduce<CobrancaDoCliente | null>((a, b) => (!a || b.vencimento < a.vencimento ? b : a), null);

  if (selo?.tipo === "atrasado") {
    const vencida = maisAntiga(cobrancas.filter((c) => c.tipo === "mensalidade" && c.status === "vencida"));
    return { tipo: "em_aberto", dias: selo.dias, total_centavos: selo.total_centavos, quantas: selo.quantas, link: vencida?.link ?? null };
  }
  if (selo?.tipo === "pago" || (pedido.etapa_tipo === "ganha" && selo?.tipo !== "conferir")) {
    const paga = cobrancas.filter((c) => c.tipo === "primeira" && c.status === "paga" && !c.conferir).sort((a, b) => (a.paga_em ?? "").localeCompare(b.paga_em ?? ""))[0];
    const proxima = maisAntiga(cobrancas.filter((c) => c.tipo === "mensalidade" && c.status === "pendente"));
    return { tipo: "ativa", plano: paga?.plano_nome ?? null, desde: selo?.tipo === "pago" ? selo.em : null, proxima };
  }
  if (selo?.tipo === "conferir") return { tipo: "em_conferencia" };
  if (pedido.etapa_tipo === "perdida") return { tipo: "encerrado" };
  if (selo?.tipo === "aguardando") {
    const pix = cobrancas.filter((c) => c.tipo === "primeira" && c.status === "pendente").sort((a, b) => b.criada_em.localeCompare(a.criada_em))[0];
    return { tipo: "aguardando", vencimento: selo.vencimento, link: pix?.link ?? null };
  }
  if (!cotacao || cotacao.status !== "ok" || !cotacao.valida_ate) return { tipo: "em_analise" };
  if (cotacao.valida_ate < hoje) return { tipo: "proposta_vencida" };
  if (selo?.tipo === "vencido") return { tipo: "pix_vencido" };
  return { tipo: "proposta_pronta", ate: cotacao.valida_ate };
}

/** Como o veículo aparece no pedido: "Chevrolet Onix, 2022", ou nada quando o consultor completa */
export function veiculoDoPedido(p: Pick<PedidoDoCliente, "marca" | "modelo" | "ano_modelo">): string | null {
  if (!p.marca || !p.modelo) return null;
  return p.ano_modelo ? `${p.marca} ${p.modelo}, ${p.ano_modelo}` : `${p.marca} ${p.modelo}`;
}
