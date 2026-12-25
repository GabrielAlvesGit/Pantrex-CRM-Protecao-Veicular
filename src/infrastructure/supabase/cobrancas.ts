import "server-only";
import type { BancoDeCobrancas } from "@/application/cobranca";
import type { Assinatura, Cobranca } from "@/domain/cobranca";
import { clienteDaSessao, clienteSecreto } from "./clientes";
import { dados, ErroDoBanco } from "./repositorios";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** RF44 e RF45. Quem grava é o servidor, com a chave secreta, depois de falar com o Asaas. */
export const bancoDeCobrancas: BancoDeCobrancas = {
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

  async registrarPix(p) {
    const { data, error } = await clienteSecreto().rpc("registrar_pix", { p });
    // O índice de um Pix pendente por negociação: outro pedido gravou primeiro
    if (error?.code === "23505") return "repetido";
    if (error) throw new ErroDoBanco(error.code ?? "", error.message);
    return data as string;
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
        .select("plano_nome, mensalidade_centavos, paga_em")
        .eq("negociacao_id", negociacao)
        .eq("tipo", "primeira")
        .eq("status", "paga")
        // A venda é o primeiro pagamento: um segundo veio a mais e não muda a mensalidade
        .order("paga_em", { ascending: true })
        .limit(1)
        .maybeSingle<{ plano_nome: string; mensalidade_centavos: number; paga_em: string }>(),
      banco.from("assinaturas").select("negociacao_id", { count: "exact", head: true }).eq("negociacao_id", negociacao),
    ]);
    if (programada.error) throw new ErroDoBanco(programada.error.code ?? "", programada.error.message);
    const n = dados(venda);
    if (!n) return null;
    return { numero: n.numero, asaas_cliente: n.asaas_cliente, programada: (programada.count ?? 0) > 0, pago: dados(pago) };
  },

  async registrarAssinatura(p) {
    return dados<boolean>(await clienteSecreto().rpc("registrar_assinatura", { p }));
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

/** A proposta pública: só a cotação mais recente da negociação gera Pix */
export async function ehACotacaoMaisRecente(negociacao: string, cotacao: string): Promise<boolean> {
  const ultima = dados(
    await clienteSecreto()
      .from("cotacoes")
      .select("id")
      .eq("negociacao_id", negociacao)
      .order("numero", { ascending: false })
      .limit(1)
      .maybeSingle<{ id: string }>(),
  );
  return ultima?.id === cotacao;
}

/** A negociação da proposta pública, só com o que o Pix precisa. Nunca vai inteira para a tela. */
export async function lerNegociacaoDaProposta(id: string) {
  return dados(
    await clienteSecreto()
      .from("negociacoes")
      .select("id, numero, cliente_nome, asaas_cliente")
      .eq("id", id)
      .maybeSingle<{ id: string; numero: number; cliente_nome: string; asaas_cliente: string | null }>(),
  );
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

export async function lerNumeroDaVenda(venda: string): Promise<number | null> {
  const banco = await clienteDaSessao();
  return dados(await banco.from("negociacoes").select("numero").eq("id", venda).maybeSingle<{ numero: number }>())?.numero ?? null;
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
