/**
 * RF55. A fila do rodízio como o banco calcula (fila_do_rodizio), na mesma ordem que ele usa para
 * escolher quem recebe: o primeiro de cada grupo recebe o próximo pedido.
 */
export interface VezNoRodizio {
  id: string;
  nome: string;
  /** O último pedido que chegou para a pessoa por formulário. Null: ainda não recebeu */
  ultimo_em: string | null;
  ultimo_pedido: { id: string; numero: number } | null;
  /** Quantos pedidos chegaram para a pessoa por formulário, de todos eles */
  recebidos: number;
}

/** Os formulários sem vendedor fixo de uma base, ou da equipe toda (base null), e a fila deles */
export interface GrupoDoRodizio {
  base: { id: string; nome: string } | null;
  formularios: { nome: string; endereco: string }[];
  fila: VezNoRodizio[];
}

export interface FilaDoRodizio {
  grupos: GrupoDoRodizio[];
  /** Os formulários com vendedor fixo, que ficam fora do rodízio */
  fixos: { formulario: string; endereco: string; vendedor: string; ativo: boolean }[];
}
