import "server-only";
import type { BancoDeCobrancas, CobrancaRecusada, ReservaNoAsaas, TravaDoCartao, VendaParaProgramar } from "@/application/cobranca";
import type { BancoDaProtecao } from "@/application/protecao";
import { pagamentoQueFechou, type Assinatura, type Cobranca, type PagamentoDaVenda } from "@/domain/cobranca";
import { clienteDaSessao, clienteSecreto } from "./clientes";
import { dados, ErroDoBanco } from "./repositorios";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** RF57. Uma tentativa de cada vez no cartão de cada cobrança, no banco: vale entre os servidores */
export const travaDoCartao: TravaDoCartao = {
  async reservar(cobranca) {
    return dados<string | null>(await clienteSecreto().rpc("reservar_pagamento_no_cartao", { p_cobranca: cobranca }));
  },
  async liberar(cobranca, reserva) {
    dados(await clienteSecreto().rpc("liberar_pagamento_no_cartao", { p_cobranca: cobranca, p_reserva: reserva }));
  },
};

/** Uma operação no Asaas por venda de cada vez (a função do banco trava a negociação para reservar) */
const reservaNoAsaas: ReservaNoAsaas = {
  async reservar(negociacao, operacao) {
    return dados<string | null>(await clienteSecreto().rpc("reservar_no_asaas", { p_negociacao: negociacao, p_operacao: operacao }));
  },
  async liberar(negociacao, reserva) {
    dados(await clienteSecreto().rpc("liberar_no_asaas", { p_negociacao: negociacao, p_reserva: reserva }));
  },
};

/** Os códigos que registrar_cobranca devolve quando confere a negociação travada */
const RECUSA_DA_COBRANCA = new Map<string, CobrancaRecusada>([
  // O índice de uma cobrança pendente por negociação: outro pedido gravou primeiro
  ["23505", "repetido"],
  ["PX001", "ja_pago"],
  ["PX002", "antiga"],
]);

/** RF44 e RF45. Quem grava é o servidor, com a chave secreta, depois de falar com o Asaas. */
export const bancoDeCobrancas: BancoDeCobrancas = {
  ...reservaNoAsaas,

  async pixDaNegociacao(negociacao) {
    return dados(
      await clienteSecreto()
        .from("cobrancas")
        .select("*")
        .eq("negociacao_id", negociacao)
        .eq("tipo", "primeira")
        .order("criada_em", { ascending: false })
        .limit(20)
        .returns<Cobranca[]>(),
    );
  },

  async ultimaCotacao(negociacao) {
    const ultima = dados(
      await clienteSecreto()
        .from("cotacoes")
        .select("id")
        .eq("negociacao_id", negociacao)
        .order("numero", { ascending: false })
        .limit(1)
        .maybeSingle<{ id: string }>(),
    );
    return ultima?.id ?? null;
  },

  async registrarCobranca(p) {
    const { data, error } = await clienteSecreto().rpc("registrar_cobranca", { p });
    const recusa = RECUSA_DA_COBRANCA.get(error?.code ?? "");
    if (recusa) return { recusa };
    if (error) throw new ErroDoBanco(error.code ?? "", error.message);
    return { id: data as string };
  },

  async cancelarNoBanco(asaasId, autor) {
    dados(await clienteSecreto().rpc("cancelar_cobranca", { p_asaas: asaasId, p_autor: autor }));
  },

  async vendaParaProgramar(negociacao) {
    const banco = clienteSecreto();
    const [venda, pago, programada] = await Promise.all([
      banco.from("negociacoes").select("numero, asaas_cliente").eq("id", negociacao).maybeSingle<{ numero: number; asaas_cliente: string | null }>(),
      banco
        .from("cobrancas")
        .select("asaas_id, forma, plano, plano_nome, cotacao_id, mensalidade_centavos, paga_em")
        .eq("negociacao_id", negociacao)
        .eq("tipo", "primeira")
        .eq("status", "paga")
        // O pagamento a conferir só programa a mensalidade depois que o vendedor aceita
        .is("conferir", null)
        // A venda é o primeiro pagamento: um segundo veio a mais e não muda a mensalidade
        .order("paga_em", { ascending: true })
        .limit(1)
        .maybeSingle<NonNullable<VendaParaProgramar["pago"]>>(),
      banco.from("assinaturas").select("negociacao_id", { count: "exact", head: true }).eq("negociacao_id", negociacao),
    ]);
    if (programada.error) throw new ErroDoBanco(programada.error.code ?? "", programada.error.message);
    const n = dados(venda);
    if (!n) return null;
    const pagou = dados(pago);
    // O IP fica fora das tabelas que a equipe lê: só esta função do banco devolve
    const ip = pagou?.forma === "cartao" ? dados<string | null>(await banco.rpc("ip_do_cartao", { p_negociacao: negociacao })) : null;
    return { numero: n.numero, asaas_cliente: n.asaas_cliente, programada: (programada.count ?? 0) > 0, pago: pagou, ip };
  },

  async registrarAssinatura(p) {
    return dados<boolean>(await clienteSecreto().rpc("registrar_assinatura", { p }));
  },
};

/** RF49 e RF50. Quem grava é o servidor, depois de conferir que o pedido é de quem pede. */
export const bancoDaProtecao: BancoDaProtecao = {
  ...reservaNoAsaas,

  async assinaturaDaVenda(negociacao) {
    if (!UUID.test(negociacao)) return null;
    return dados(await clienteSecreto().from("assinaturas").select("*").eq("negociacao_id", negociacao).maybeSingle<Assinatura>());
  },

  async pagamentoDaVenda(negociacao) {
    if (!UUID.test(negociacao)) return null;
    const pagos = dados(
      await clienteSecreto()
        .from("cobrancas")
        .select("tipo, conferir, asaas_id, forma, valor_centavos, paga_em, status, contestada_em")
        .eq("negociacao_id", negociacao)
        .eq("tipo", "primeira")
        .in("status", ["paga", "estornada"])
        // O pagamento a conferir não fechou a venda: quem decide é o vendedor
        .is("conferir", null)
        .order("paga_em", { ascending: true })
        // Paga ou devolvida e sem nada a conferir, quase sempre há uma só: o limite só protege a leitura
        .limit(50)
        .returns<(PagamentoDaVenda & Pick<Cobranca, "tipo" | "conferir">)[]>(),
    );
    return pagamentoQueFechou(pagos ?? []);
  },

  async mensalidadesVencidas(negociacao) {
    if (!UUID.test(negociacao)) return [];
    const vencidas = dados(
      await clienteSecreto()
        .from("cobrancas")
        .select("tipo, status, valor_centavos, plano_nome, vencimento")
        .eq("negociacao_id", negociacao)
        .eq("tipo", "mensalidade")
        .eq("status", "vencida")
        .order("vencimento", { ascending: true })
        // Vencidas da mesma venda são poucas: o limite só protege a leitura
        .limit(50)
        .returns<Pick<Cobranca, "tipo" | "status" | "valor_centavos" | "plano_nome" | "vencimento">[]>(),
    );
    return vencidas ?? [];
  },

  async cancelarProtecao(p) {
    const { data, error } = await clienteSecreto().rpc("cancelar_protecao", { p });
    if (error?.code === "PX004") return "ja_cancelada";
    if (error?.code === "P0002") return "sem_assinatura";
    if (error) throw new ErroDoBanco(error.code ?? "", error.message);
    return { vale_ate: (data as { vale_ate: string }).vale_ate };
  },

  async trocarPlano(p) {
    const { data, error } = await clienteSecreto().rpc("trocar_plano", { p });
    if (error?.code === "PX002") return "antiga";
    if (error?.code === "PX006") return "vencida_na_troca";
    if (error?.code === "PX007") return "em_atraso";
    if (error?.code === "PX004") return "cancelada";
    if (error?.code === "P0002") return "sem_assinatura";
    if (error) throw new ErroDoBanco(error.code ?? "", error.message);
    return (data as { resultado: "pedida" | "desfeita" | "igual" }).resultado;
  },

  async desfazerTroca(p) {
    const { data, error } = await clienteSecreto().rpc("desfazer_troca", { p });
    if (error?.code === "PX004") return "cancelada";
    if (error?.code === "PX006") return "vencida_na_troca";
    if (error?.code === "P0002") return "sem_assinatura";
    if (error) throw new ErroDoBanco(error.code ?? "", error.message);
    return (data as { resultado: "desfeita" | "sem_troca" }).resultado;
  },
};

/** O que o aviso do Asaas fez, e o que o servidor ainda faz no Asaas depois dele */
export interface AvisoRecebido {
  resultado: string;
  /** A venda paga agora, que passa a ter mensalidade */
  programar: string | null;
  /** Os Pix que saem do Asaas: o que venceu, ou os outros da venda que acabou de ser paga */
  apagar?: string[] | null;
}

/** RF44. Só depois de conferir o token. Erro aqui faz o Asaas mandar o aviso de novo. */
export async function receberAviso(aviso: unknown): Promise<AvisoRecebido> {
  return dados(await clienteSecreto().rpc("receber_aviso_do_asaas", { p: aviso }));
}

/**
 * RF44. O pagamento a conferir passa a valer como a venda. Devolve os Pix em aberto, que o servidor
 * tira do Asaas. ja_fechada: outro Pix fechou a venda. nada_a_conferir: alguém já conferiu.
 * Quem chama confere antes, com a sessão, que a negociação é de quem pede.
 */
export async function aceitarNoBanco(cobranca: string, autor: string): Promise<{ apagar: string[] } | "ja_fechada" | "nada_a_conferir"> {
  const { data, error } = await clienteSecreto().rpc("aceitar_pagamento", { p_cobranca: cobranca, p_autor: autor });
  if (error?.code === "PX001") return "ja_fechada";
  if (error?.code === "PX003") return "nada_a_conferir";
  if (error) throw new ErroDoBanco(error.code ?? "", error.message);
  return { apagar: (data as { apagar: string[] | null }).apagar ?? [] };
}

/** A proposta pública: só a cotação mais recente da negociação gera cobrança */
export async function ehACotacaoMaisRecente(negociacao: string, cotacao: string): Promise<boolean> {
  return (await bancoDeCobrancas.ultimaCotacao(negociacao)) === cotacao;
}

/**
 * A negociação da proposta pública, só com o que a cobrança precisa. Nunca vai inteira para a tela.
 * Do e-mail, só se o consultor anotou (RF51): o endereço não sai daqui, porque o link circula.
 */
export async function lerNegociacaoDaProposta(id: string) {
  const negociacao = dados(
    await clienteSecreto()
      .from("negociacoes")
      .select("id, numero, cliente_nome, asaas_cliente, conta_id, cliente_email")
      .eq("id", id)
      .maybeSingle<{ id: string; numero: number; cliente_nome: string; asaas_cliente: string | null; conta_id: string | null; cliente_email: string | null }>(),
  );
  if (!negociacao) return null;
  const { cliente_email, ...resto } = negociacao;
  return { ...resto, tem_email: cliente_email !== null };
}

/** RF57. O e-mail e o celular do pedido, só para o cadastro do cliente no Asaas. Nunca vão para a tela */
export async function contatoDoPedido(id: string): Promise<{ cliente_email: string | null; cliente_celular: string | null }> {
  const contato = dados(
    await clienteSecreto()
      .from("negociacoes")
      .select("cliente_email, cliente_celular")
      .eq("id", id)
      .maybeSingle<{ cliente_email: string | null; cliente_celular: string | null }>(),
  );
  return contato ?? { cliente_email: null, cliente_celular: null };
}

// ------------------------------------------------------------ painel (as políticas do banco valem)
/** As cobranças da negociação e, num caso de inadimplência, as mensalidades que entraram nele */
export async function lerCobrancas(negociacao: string): Promise<Cobranca[]> {
  if (!UUID.test(negociacao)) return [];
  const banco = await clienteDaSessao();
  return dados(
    await banco
      .from("cobrancas")
      .select("*")
      .or(`negociacao_id.eq.${negociacao},caso_id.eq.${negociacao}`)
      .order("criada_em", { ascending: false })
      .limit(100)
      .returns<Cobranca[]>(),
  );
}

/**
 * RF52. A diferença da mensalidade paga com outro valor foi combinada com o cliente. O banco confere
 * quem pode (o administrador, ou o vendedor da venda ou do caso), grava no histórico e, sem outra
 * pendência, leva o caso para a etapa de pago.
 */
export async function acertarDiferencaNoBanco(cobranca: string): Promise<{ regularizado: boolean }> {
  const banco = await clienteDaSessao();
  return dados(await banco.rpc("acertar_diferenca", { p_cobranca: cobranca }));
}

export async function lerAssinatura(negociacao: string): Promise<Assinatura | null> {
  const banco = await clienteDaSessao();
  return dados(await banco.from("assinaturas").select("*").eq("negociacao_id", negociacao).maybeSingle<Assinatura>());
}

/** Os casos de inadimplência que nasceram desta venda, do mais novo ao mais antigo */
export async function lerCasosDaVenda(venda: string): Promise<{ id: string; numero: number; etapa_id: string }[]> {
  const banco = await clienteDaSessao();
  return dados(
    await banco.from("negociacoes").select("id, numero, etapa_id").eq("venda_id", venda).order("criado_em", { ascending: false }).limit(20),
  );
}

/**
 * RF45 e RF57. A venda de onde o caso nasceu: o número e, para a mensalidade se pagar na Pantrex, a conta
 * do cliente ou, sem ela, a proposta mais recente, onde ele cria o acesso
 */
export async function lerVendaDoCaso(venda: string): Promise<{ numero: number; conta_id: string | null; proposta: string | null } | null> {
  const banco = await clienteDaSessao();
  const [negociacao, cotacao] = await Promise.all([
    banco.from("negociacoes").select("numero, conta_id").eq("id", venda).maybeSingle<{ numero: number; conta_id: string | null }>(),
    banco.from("cotacoes").select("token").eq("negociacao_id", venda).order("numero", { ascending: false }).limit(1).maybeSingle<{ token: string }>(),
  ]);
  const lida = dados(negociacao);
  const ultima = dados(cotacao);
  return lida && { ...lida, proposta: ultima?.token ?? null };
}

export interface AvisoDoAsaas {
  id: string;
  evento: string;
  pagamento: string | null;
  resultado: string | null;
  recebido_em: string;
}

/** Só o administrador lê (a política do banco confere) */
export async function lerUltimosAvisos(): Promise<AvisoDoAsaas[]> {
  const banco = await clienteDaSessao();
  return dados(await banco.from("asaas_eventos").select("*").order("recebido_em", { ascending: false }).limit(15).returns<AvisoDoAsaas[]>());
}
