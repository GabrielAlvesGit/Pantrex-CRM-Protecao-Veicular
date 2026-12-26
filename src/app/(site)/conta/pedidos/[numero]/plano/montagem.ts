import "server-only";
import { podeMontarPlano, situacaoDoPedido } from "@/domain/conta";
import { podeCotar, type Cotacao, type NegociacaoCotavel } from "@/domain/negociacao";
import type { CodigoDeErro } from "@/domain/tipos";
import { lerMinhaConta, pedidoParaMontar } from "@/infrastructure/supabase/conta";
import { hojeEmSaoPaulo } from "@/lib/formato";

/** RF56. Se o cliente pode montar o plano deste pedido agora e, se pode, com o que o servidor calcula */
export type Montagem =
  | { pode: false; motivo: "sem_pedido" }
  | { pode: false; motivo: "fechada" | "sem_base"; vendedor: string }
  | {
      pode: true;
      /** O primeiro nome de quem atende */
      vendedor: string;
      negociacao: NegociacaoCotavel;
      /** A cotação sai em nome do consultor, como a da conversa do site */
      autor: { id: string; nome: string; whatsapp: string };
      base: string;
      ultima: Cotacao | null;
      hoje: string;
    };

/**
 * RF56. Lê o pedido pela conta logada e confere, com as mesmas regras do cartão do pedido, se ainda dá
 * para montar o plano: antes de qualquer dinheiro e com o veículo completo. A página e as ações passam
 * por aqui, então um pedido que mudou com a tela aberta para de aceitar a montagem na hora.
 */
export async function lerMontagem(contaId: string, numero: number): Promise<Montagem> {
  const [pedidos, montar] = await Promise.all([lerMinhaConta(), pedidoParaMontar(contaId, numero)]);
  const pedido = pedidos.find((p) => p.numero === numero);
  if (!pedido || !montar) return { pode: false, motivo: "sem_pedido" };
  const hoje = hojeEmSaoPaulo();
  const { negociacao, autor, ultima } = montar;
  if (!podeMontarPlano(situacaoDoPedido(pedido, hoje)) || !podeCotar(negociacao)) {
    return { pode: false, motivo: "fechada", vendedor: pedido.vendedor };
  }
  // A base de quem atende; sem ela, a da proposta mais recente
  const base = autor.base_id ?? ultima?.retrato.entrada.base;
  if (!base) return { pode: false, motivo: "sem_base", vendedor: pedido.vendedor };
  return {
    pode: true,
    vendedor: pedido.vendedor,
    negociacao,
    autor: { id: autor.id, nome: autor.nome, whatsapp: autor.whatsapp },
    base,
    ultima,
    hoje,
  };
}

/** Por que o pedido não monta o plano agora, na voz de quem compra */
export function semMontagem(m: Exclude<Montagem, { pode: true }>): string {
  if (m.motivo === "sem_pedido") return "Não achamos este pedido na sua conta. Volte para os pedidos.";
  if (m.motivo === "sem_base") return `Este pedido ainda não tem uma base de atendimento. Fale com ${m.vendedor} pelo botão do pedido.`;
  return "Este pedido já não aceita outro plano por aqui. Volte para os pedidos para ver o próximo passo.";
}

/** Os erros do cálculo na voz de quem compra: o que não é escolha dele, o consultor resolve */
export function erroParaOCliente(codigo: CodigoDeErro, vendedor: string): string {
  if (codigo === "plano_indisponivel") return "Esse plano não está disponível para o seu veículo. Escolha outro.";
  if (codigo === "adicionais_conflitantes") return "Esses adicionais não vão juntos no mesmo plano. Desmarque um deles.";
  return `Não deu para calcular os preços deste pedido agora. Fale com ${vendedor} pelo botão do pedido.`;
}
