import "server-only";
import type { AcaoDaEquipe, Atendimento, AtendimentoDaEquipe, Conversa, Motivo, SituacaoDoAtendimento } from "@/domain/atendimento";
import { clienteDaSessao, clienteSecreto } from "./clientes";
import { dados, ErroDoBanco } from "./repositorios";

// RF46. Os atendimentos no banco. O cliente passa pela chave do servidor, com a conta que a sessão
// dele confirmou (exigirConta); a equipe, pela sessão dela, e o banco confere o papel e de quem é o pedido.

export interface Abertura {
  numero: number;
  /** Já havia um aberto com o mesmo motivo no pedido: a mensagem entrou nele */
  existente: boolean;
}

/** P0002 é "não achou": para quem chama, é o mesmo que não ter */
const ouNada = <T>(e: unknown): T | null => {
  if (e instanceof ErroDoBanco && e.codigo === "P0002") return null;
  throw e;
};

// ------------------------------------------------------------ o cliente
export async function atendimentosDoCliente(conta: string): Promise<Atendimento[]> {
  return dados(await clienteSecreto().rpc("atendimentos_do_cliente", { p_conta: conta })) ?? [];
}

/** Abrir é ler: o aviso de resposta nova some. Null: não é desta conta. */
export async function atendimentoDoCliente(conta: string, numero: number): Promise<Conversa | null> {
  try {
    return dados(await clienteSecreto().rpc("atendimento_do_cliente", { p: { conta, numero } }));
  } catch (e) {
    return ouNada(e);
  }
}

export async function abrirAtendimentoDoCliente(conta: string, p: { pedido: number; motivo: Motivo; titulo: string; texto: string }): Promise<Abertura> {
  return dados(await clienteSecreto().rpc("abrir_atendimento_do_cliente", { p: { conta, ...p } }));
}

export async function responderAtendimentoDoCliente(conta: string, numero: number, texto: string): Promise<{ situacao: SituacaoDoAtendimento }> {
  return dados(await clienteSecreto().rpc("responder_atendimento_do_cliente", { p: { conta, numero, texto } }));
}

/** RF53. O cliente cancelou pela área: o consultor fica sabendo por um atendimento de Cancelamento */
export async function avisarCancelamento(conta: string, pedido: number, texto: string): Promise<Abertura> {
  return dados(await clienteSecreto().rpc("avisar_cancelamento", { p: { conta, pedido, texto } }));
}

// ------------------------------------------------------------ a equipe
export interface FiltroDaEquipe {
  situacao?: SituacaoDoAtendimento;
  /** Só vale para o administrador */
  vendedor?: string;
  negociacao?: string;
}

export async function atendimentosDaEquipe(filtro: FiltroDaEquipe = {}): Promise<AtendimentoDaEquipe[]> {
  const banco = await clienteDaSessao();
  return dados(await banco.rpc("atendimentos_da_equipe", { p: filtro })) ?? [];
}

/** Null: não existe, ou é de outro vendedor */
export async function atendimentoDaEquipe(numero: number): Promise<Conversa | null> {
  const banco = await clienteDaSessao();
  try {
    return dados(await banco.rpc("atendimento_da_equipe", { p_numero: numero }));
  } catch (e) {
    return ouNada(e);
  }
}

/** Quantos esperam resposta de quem está logado: o número no menu do painel */
export async function atendimentosEsperando(): Promise<number> {
  const banco = await clienteDaSessao();
  return dados(await banco.rpc("atendimentos_esperando")) ?? 0;
}

export async function abrirAtendimentoDaEquipe(p: { negociacao: string; motivo: Motivo; titulo: string; texto: string }): Promise<Abertura> {
  const banco = await clienteDaSessao();
  return dados(await banco.rpc("abrir_atendimento_da_equipe", { p }));
}

export async function responderAtendimentoDaEquipe(numero: number, texto: string): Promise<{ situacao: SituacaoDoAtendimento }> {
  const banco = await clienteDaSessao();
  return dados(await banco.rpc("responder_atendimento_da_equipe", { p: { numero, texto } }));
}

/** ultima: o id da última mensagem que a tela mostrava. Se o cliente escreveu depois, o banco recusa (AT004). */
export async function mudarAtendimento(p: { numero: number; acao: AcaoDaEquipe; resumo?: string; ultima: number | null }): Promise<{ situacao: SituacaoDoAtendimento }> {
  const banco = await clienteDaSessao();
  return dados(await banco.rpc("mudar_atendimento", { p }));
}
