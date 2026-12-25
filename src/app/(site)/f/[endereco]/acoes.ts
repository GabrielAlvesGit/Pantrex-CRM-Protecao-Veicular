"use server";

import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { cotarPeloSite } from "@/application/cotacao";
import { regraDaResposta, regraDoEnvio } from "@/application/conversa";
import { regraDoVeiculoDaFipe } from "@/application/pipelines";
import { primeiroNome } from "@/domain/conversa";
import { lerOrigem, type Origem, type OrigemAnotada } from "@/domain/origem";
import { caminhoFipeValido, consultarFipe } from "@/infrastructure/fipe";
import { contarAcesso, ipDe } from "@/infrastructure/supabase/bloqueio";
import {
  ErroDoBanco, fontesDoServidor, gravadorDeCotacao, iniciarConversa, receberFormulario, registrarEtapa, type PedidoRecebido,
} from "@/infrastructure/supabase/repositorios";
import { CAMINHO_DO_TIPO } from "@/lib/fipe";
import { hojeEmSaoPaulo } from "@/lib/formato";
import { validar } from "@/lib/formulario";

const FORA_DO_AR = "Este formulário não está recebendo pedidos agora. Fale com a gente pelos outros canais do site.";
const SEM_INTERNET = "Não deu para seguir agora. Confira a internet e tente de novo.";
const espere = (segundos: number) => `Recebemos muitos pedidos seguidos da sua rede. Tente de novo em ${Math.ceil(segundos / 60)} min.`;
const ENCERRADA = "Esta conversa ficou aberta tempo demais. Comece de novo: leva menos de um minuto.";

const ip = async () => ipDe(await headers());
const codigo = (e: unknown) => (e instanceof ErroDoBanco ? e.codigo : "");

export type Inicio = { conversa: string } | { erro: string };

/**
 * RF41. Cada página aberta começa uma conversa: é o topo do funil do RF42. Junto vem o que o
 * navegador anotou de onde a pessoa chegou (RF43), lido de novo aqui: a tela pode mandar qualquer coisa.
 */
export async function iniciar(endereco: unknown, anotada?: unknown): Promise<Inicio> {
  if (typeof endereco !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(endereco) || endereco.length > 40) return { erro: FORA_DO_AR };
  const cabecalhos = await headers();
  const espera = await contarAcesso("conversas", ipDe(cabecalhos));
  if (espera > 0) return { erro: espere(espera) };
  const origem =
    typeof anotada === "object" && anotada !== null
      ? lerOrigem(anotada as OrigemAnotada, { hostDoSite: cabecalhos.get("host") ?? "", agente: cabecalhos.get("user-agent") })
      : null;
  return comecar(endereco, origem);
}

async function comecar(endereco: string, origem: Origem | null): Promise<Inicio> {
  try {
    return { conversa: await iniciarConversa(endereco, origem) };
  } catch (e) {
    if (codigo(e) === "P0002") return { erro: FORA_DO_AR };
    console.error(e);
    // A origem é um extra: se o banco recusou algo nela, a conversa começa sem ela
    return origem ? comecar(endereco, null) : { erro: SEM_INTERNET };
  }
}

export type Registro = { ok: true } | { ok: false; erro: string; recomecar?: true };

/**
 * RF42. Marca até onde a conversa chegou. Só o de acordo precisa dar certo para seguir (a tela
 * espera por ele); as outras respostas vão inteiras no envio, e uma falha aqui só deixa de contar
 * no funil.
 */
export async function responder(recebido: unknown): Promise<Registro> {
  const r = regraDaResposta.safeParse(recebido);
  if (!r.success) return { ok: false, erro: r.error.issues[0]?.message ?? SEM_INTERNET };
  const espera = await contarAcesso("respostas", await ip());
  if (espera > 0) return { ok: false, erro: espere(espera) };
  try {
    await registrarEtapa(r.data);
    return { ok: true };
  } catch (e) {
    if (codigo(e) === "P0003") return { ok: false, erro: ENCERRADA, recomecar: true };
    if (codigo(e) !== "22023") console.error(e);
    return { ok: false, erro: SEM_INTERNET };
  }
}

export interface Pronto {
  numero: number;
  /** O primeiro nome de quem vai atender */
  vendedor: string;
  whatsapp: string | null;
  cliente: string;
  /** O fim do link da proposta (/p/...), quando a cotação saiu com planos */
  proposta: string | null;
  /** O veículo entrou no pedido (achado na FIPE) */
  comVeiculo: boolean;
}

export type Envio = { pronto: Pronto } | { erro: string; recomecar?: true };

/**
 * RF41. O pedido no fim da conversa. O cliente não entra no sistema: tudo é conferido aqui, e o banco
 * só aceita o pedido vindo do servidor. O valor do veículo nunca vem da tela: o servidor busca de
 * novo na FIPE pelos códigos, e o preço sai do motor, com a tabela deste momento.
 */
export async function enviar(recebido: unknown): Promise<Envio> {
  const campos: Record<string, unknown> = typeof recebido === "object" && recebido !== null ? { ...recebido } : {};
  // Isca: o campo fica escondido de quem usa, e só um robô preenche
  if (campos.site) return { erro: "Não deu para enviar. Tente de novo." };

  const { dados, erros } = validar(regraDoEnvio, campos);
  if (erros) return { erro: Object.values(erros)[0]! };

  const espera = await contarAcesso("formularios", await ip());
  if (espera > 0) return { erro: espere(espera) };

  try {
    const veiculo = await veiculoDaFipe(campos);
    const pedido = await receberFormulario({
      conversa: dados.conversa, cliente_nome: dados.nome, cliente_celular: dados.celular, cliente_email: dados.email, uf: dados.uf, ...veiculo,
    });
    const proposta = await cotar(pedido, dados.conversa);
    return {
      pronto: {
        numero: pedido.numero,
        vendedor: pedido.vendedor,
        whatsapp: pedido.whatsapp,
        cliente: primeiroNome(dados.nome),
        proposta,
        comVeiculo: "marca" in veiculo,
      },
    };
  } catch (e) {
    if (codigo(e) === "P0002") return { erro: FORA_DO_AR };
    if (codigo(e) === "P0003") return { erro: ENCERRADA, recomecar: true };
    if (codigo(e) === "P0004") return { erro: "Não deu para enviar. Confira as respostas e tente de novo em alguns segundos." };
    console.error(e);
    return { erro: "Não deu para enviar agora. As suas respostas continuam aqui: tente de novo." };
  }
}

/** Sem o veículo (ou com a FIPE fora do ar), o pedido entra assim mesmo, e o consultor completa */
async function veiculoDaFipe(campos: Record<string, unknown>) {
  const codigos = regraDoVeiculoDaFipe.safeParse({ tipo: campos.tipo, marca: campos.fipe_marca, modelo: campos.fipe_modelo, ano: campos.fipe_ano });
  if (!codigos.success) return {};
  const { tipo, marca, modelo, ano } = codigos.data;
  const caminho = `${CAMINHO_DO_TIPO[tipo]}/brands/${marca}/models/${modelo}/years/${ano}`;
  const achado = caminhoFipeValido(caminho) ? await consultarFipe(caminho) : null;
  if (!achado || Array.isArray(achado)) return {};
  return { tipo, marca: achado.marca, modelo: achado.modelo, ano_modelo: achado.ano_modelo, valor_fipe_centavos: achado.valor_centavos };
}

/** O pedido já entrou: se a cotação falhar, o vendedor cota pelo painel, e o cliente não fica sem resposta */
async function cotar(pedido: PedidoRecebido, chave: string): Promise<string | null> {
  try {
    const r = await cotarPeloSite(
      { fontes: fontesDoServidor, gravador: gravadorDeCotacao, sortearToken: () => randomBytes(18).toString("base64url") },
      { negociacao: pedido.negociacao, autor: pedido.autor, chave, hoje: hojeEmSaoPaulo() },
    );
    return r?.token ?? null;
  } catch (e) {
    console.error(e);
    return null;
  }
}
