import { somarDias } from "@/domain/motor/basico";

/** O que pede ação do vendedor, do mais urgente para o menos (RF16). */
export const MOTIVOS = {
  vence_hoje: "A proposta vence hoje",
  vencendo: "A proposta está para vencer",
  vencida: "A proposta venceu",
  sem_envio: "Cotação pronta, falta enviar",
  sem_cotacao: "Falta cotar",
} as const;

export type MotivoDaPendencia = keyof typeof MOTIVOS;

interface Aberta {
  /** Pipeline de venda: sem cotação, falta cotar. Numa reunião, não */
  deVenda: boolean;
  /** Ainda antes da etapa de "proposta enviada" da pipeline */
  antesDoEnvio: boolean;
  cotacoes: { status: string; valida_ate: string | null }[];
}

/** Olha só a última cotação, que vem primeiro na lista. */
export function pendenciaDe(n: Aberta, hoje: string): MotivoDaPendencia | null {
  const ultima = n.cotacoes[0];
  if (!ultima) return n.deVenda ? "sem_cotacao" : null;
  // Fora da tabela: não há preço a oferecer, então não há o que cobrar do vendedor
  if (!ultima.valida_ate) return null;
  if (ultima.valida_ate < hoje) return "vencida";
  if (ultima.valida_ate === hoje) return "vence_hoje";
  if (n.antesDoEnvio) return "sem_envio";
  return ultima.valida_ate <= somarDias(hoje, 2) ? "vencendo" : null;
}

const URGENCIA = Object.keys(MOTIVOS) as MotivoDaPendencia[];

export function listarPendencias<T extends Aberta>(abertas: T[], hoje: string): { negociacao: T; motivo: MotivoDaPendencia }[] {
  return abertas
    .flatMap((negociacao) => {
      const motivo = pendenciaDe(negociacao, hoje);
      return motivo ? [{ negociacao, motivo }] : [];
    })
    .sort((a, b) => URGENCIA.indexOf(a.motivo) - URGENCIA.indexOf(b.motivo));
}
