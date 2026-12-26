import { cotar } from "@/domain/motor/cotar";
import {
  podeCotar, type Ajustes, type Cotacao, type EscolhaDoCliente, type Negociacao, type NegociacaoCotavel, type Retrato,
} from "@/domain/negociacao";
import type { CodigoDeErro, Configuracao, EntradaDaCotacao, MarcaDaLista, ResultadoDaCotacao } from "@/domain/tipos";

/** De onde vêm os preços. */
export interface FontesDePreco {
  lerConfiguracao(): Promise<Configuracao>;
  lerVeiculosDaMarca(marca: string): Promise<MarcaDaLista[]>;
}

export interface PedidoDeGravacao {
  token: string;
  chave: string;
  negociacao_id: string;
  criado_por: string;
  status: "ok" | "fora_da_tabela";
  data: string;
  valida_ate: string | null;
  mensalidade_centavos: number | null;
  retrato: Retrato;
  /**
   * Gerada sem o vendedor, e o histórico mostra assim: pela conversa do site (RF41) ou pela área do
   * cliente, depois que ele corrigiu o veículo (RF47, 26/12)
   */
  origem?: "site" | "area";
}

export interface GravadorDeCotacao {
  gravar(pedido: PedidoDeGravacao): Promise<{ id: string; numero: number; token: string }>;
}

/** Só com veículo e estado: a tela confere antes (podeCotar). */
export function montarEntrada(negociacao: NegociacaoCotavel, ajustes: Ajustes): EntradaDaCotacao {
  return {
    ...ajustes,
    uf: negociacao.uf,
    tipo: negociacao.tipo,
    marca: negociacao.marca,
    modelo: negociacao.modelo,
    ano_modelo: negociacao.ano_modelo,
    valor_fipe_centavos: negociacao.valor_fipe_centavos,
  };
}

export async function calcularCotacao(fontes: FontesDePreco, entrada: EntradaDaCotacao) {
  const [config, veiculos] = await Promise.all([
    fontes.lerConfiguracao(),
    fontes.lerVeiculosDaMarca(entrada.marca),
  ]);
  return { resultado: cotar(entrada, config, veiculos), config };
}

/** Os preços que a pessoa tinha na tela. Serve para avisar se a tabela mudou nesse meio-tempo. */
export function resumoDosPrecos(r: ResultadoDaCotacao): string {
  if (r.status !== "ok") return JSON.stringify(r);
  return JSON.stringify([
    r.participacao.valor_centavos,
    r.planos.map((p) => [p.plano, p.mensalidade_final_centavos, p.adesao_final_centavos]),
  ]);
}

export type CotacaoGerada =
  | { situacao: "gerada"; id: string; numero: number; token: string; status: PedidoDeGravacao["status"] }
  | { situacao: "erro"; codigo: CodigoDeErro }
  | { situacao: "preco_mudou"; resultado: ResultadoDaCotacao };

/** Recalcula com a tabela deste momento e grava o retrato (R26). Nunca recebe preço pronto. */
export async function gerarCotacao(
  deps: { fontes: FontesDePreco; gravador: GravadorDeCotacao; sortearToken: () => string },
  pedido: {
    negociacao: NegociacaoCotavel;
    ajustes: Ajustes;
    chave: string;
    /** Os preços que a pessoa viu antes de gerar. Null: ninguém viu antes (a conversa do site). */
    resumoVisto: string | null;
    autor: { id: string; nome: string; whatsapp: string };
  },
): Promise<CotacaoGerada> {
  const { negociacao, ajustes, chave, autor } = pedido;
  const entrada = montarEntrada(negociacao, ajustes);
  const { resultado, config } = await calcularCotacao(deps.fontes, entrada);

  if (resultado.status === "erro") return { situacao: "erro", codigo: resultado.codigo };
  if (pedido.resumoVisto !== null && resumoDosPrecos(resultado) !== pedido.resumoVisto) return { situacao: "preco_mudou", resultado };

  const nomear = (lista: { id: string; nome: string }[], id: string) => ({
    id,
    nome: lista.find((x) => x.id === id)?.nome ?? id,
  });
  const escolhido = resultado.status === "ok" ? resultado.planos.find((p) => p.selecionado) : undefined;

  const gravada = await deps.gravador.gravar({
    token: deps.sortearToken(),
    chave,
    negociacao_id: negociacao.id,
    criado_por: autor.id,
    status: resultado.status,
    data: entrada.data,
    valida_ate: resultado.status === "ok" ? resultado.valida_ate : null,
    mensalidade_centavos: escolhido?.mensalidade_final_centavos ?? null,
    retrato: {
      versao: 1,
      vendedor: { nome: autor.nome, whatsapp: autor.whatsapp },
      base: nomear(config.bases, entrada.base),
      cliente: { nome: negociacao.cliente_nome },
      veiculo: {
        tipo: negociacao.tipo,
        marca: negociacao.marca,
        modelo: negociacao.modelo,
        ano_modelo: negociacao.ano_modelo,
        placa: negociacao.placa,
        valor_fipe_centavos: negociacao.valor_fipe_centavos,
        uf: negociacao.uf,
      },
      entrada,
      regional: nomear(config.regionais, resultado.regional),
      tabela: nomear(config.tabelas, resultado.tabela),
      categoria: resultado.categoria ? nomear(config.categorias, resultado.categoria) : null,
      resultado,
    },
  });
  return { situacao: "gerada", status: resultado.status, ...gravada };
}

/**
 * RF41. A conversa do site cota sozinha, com a base de quem vai atender e sem plano escolhido: a
 * proposta mostra todos. Devolve o endereço da proposta só quando há planos para mostrar. Fora da
 * tabela, a cotação fica gravada com o motivo e o cliente fica sabendo; sem veículo ou sem estado,
 * o pedido segue sem cotação e o vendedor completa. A área do cliente cota do mesmo jeito, com a
 * origem "area", depois que o cliente corrige o veículo (RF47, 26/12).
 */
export async function cotarPeloSite(
  deps: { fontes: FontesDePreco; gravador: GravadorDeCotacao; sortearToken: () => string },
  pedido: {
    negociacao: Negociacao;
    autor: { id: string; nome: string; whatsapp: string; base_id: string };
    chave: string;
    hoje: string;
    origem?: "site" | "area";
  },
): Promise<{ status: "ok"; token: string } | { status: "fora_da_tabela" } | null> {
  const { negociacao, autor, chave, hoje, origem = "site" } = pedido;
  if (!podeCotar(negociacao)) return null;
  const r = await gerarCotacao(
    { ...deps, gravador: { gravar: (p) => deps.gravador.gravar({ ...p, origem }) } },
    {
      negociacao,
      ajustes: { data: hoje, base: autor.base_id, plano: null, adicionais: {}, adesoes: {}, cupom_pct: null },
      chave,
      resumoVisto: null,
      autor: { id: autor.id, nome: autor.nome, whatsapp: autor.whatsapp },
    },
  );
  if (r.situacao !== "gerada") return null;
  return r.status === "ok" ? { status: "ok", token: r.token } : { status: "fora_da_tabela" };
}

type PropostaAnterior = Pick<Cotacao, "status" | "valida_ate" | "retrato"> | null;

/**
 * RF56. As condições de quando o cliente monta o plano pela área dele. Enquanto a proposta mais
 * recente vale, ficam a data, a base, o cupom e as adesões dela: o desconto combinado com o consultor
 * continua, e a validade não cresce. Vencida, ou sem planos, valem os preços de hoje, na base de quem
 * atende, sem cupom e com a adesão da tabela. Do cliente vêm só o plano e os adicionais.
 */
export function ajustesDoCliente(ultima: PropostaAnterior, hoje: string, base: string, escolha: EscolhaDoCliente): Ajustes {
  const { plano, adicionais } = escolha;
  if (ultima?.status !== "ok" || !ultima.valida_ate || ultima.valida_ate < hoje) {
    return { data: hoje, base, plano, adicionais, adesoes: {}, cupom_pct: null };
  }
  const e = ultima.retrato.entrada;
  return { data: e.data, base: e.base, plano, adicionais, adesoes: e.adesoes ?? {}, cupom_pct: e.cupom_pct ?? null };
}

/** RF56. A montagem começa de onde a proposta mais recente parou: o plano e os adicionais dela */
export function escolhaDaProposta(ultima: PropostaAnterior): EscolhaDoCliente {
  if (ultima?.status !== "ok") return { plano: null, adicionais: {} };
  const { plano, adicionais } = ultima.retrato.entrada;
  return { plano: plano ?? null, adicionais: adicionais ?? {} };
}
