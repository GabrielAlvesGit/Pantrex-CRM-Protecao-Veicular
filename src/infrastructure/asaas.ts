import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Asaas, CartaoDoPagamento, PagamentoDoAsaas } from "@/application/cobranca";
import { reaisParaOAsaas } from "@/domain/cobranca";

/** RF44. O teste usa só o sandbox: o endereço é fixo e a chave de produção é recusada. */
const ENDERECO = "https://api-sandbox.asaas.com/v3";

export class ErroDoAsaas extends Error {
  constructor(
    public status: number,
    public descricao: string,
    public codigo?: string,
  ) {
    super(`asaas: ${status} ${descricao}`);
  }
}

export type SituacaoDaChave = "ok" | "faltando" | "producao" | "invalida";

/** A chave fica só no servidor. Nunca vai para log, resposta ou mensagem de erro. */
function lerChave(): { situacao: SituacaoDaChave; chave?: string } {
  const chave = process.env.ASAAS_API_KEY?.trim();
  if (!chave) return { situacao: "faltando" };
  if (chave.startsWith("$aact_prod_")) return { situacao: "producao" };
  // No arquivo local de variáveis, o Next troca "$aact..." por vazio se faltar a barra antes do cifrão
  if (!chave.startsWith("$aact_")) return { situacao: "invalida" };
  return { situacao: "ok", chave };
}

export const situacaoDaChave = () => lerChave().situacao;

const SEM_CHAVE: Record<Exclude<SituacaoDaChave, "ok">, string> = {
  faltando: "Falta a variável ASAAS_API_KEY no servidor.",
  producao: "A ASAAS_API_KEY é de produção: este sistema usa só o sandbox.",
  invalida: "A ASAAS_API_KEY não começa com $aact_. No arquivo local de variáveis, escreva \\$ antes do cifrão.",
};

function chave(): string {
  const { situacao, chave } = lerChave();
  if (situacao !== "ok" || !chave) throw new ErroDoAsaas(0, SEM_CHAVE[situacao as Exclude<SituacaoDaChave, "ok">], "sem_chave");
  return chave;
}

/**
 * O token que o Asaas manda em cada aviso de pagamento (cabeçalho asaas-access-token). Sai da
 * própria chave, por HMAC: uma variável só para configurar, e trocar a chave troca o token.
 */
export function tokenDoAviso(): string | null {
  const { situacao, chave } = lerChave();
  if (situacao !== "ok" || !chave) return null;
  return createHmac("sha256", chave).update("pantrex-crm/aviso-de-pagamento").digest("hex");
}

/** Compara em tempo constante, qualquer que seja o tamanho do que chegou. */
export function tokenConfere(recebido: string | null): boolean {
  const esperado = tokenDoAviso();
  if (!esperado || !recebido) return false;
  const resumo = (t: string) => createHash("sha256").update(t).digest();
  return timingSafeEqual(resumo(recebido), resumo(esperado));
}

async function pedir<T>(metodo: "GET" | "POST" | "PUT" | "DELETE", caminho: string, corpo?: object): Promise<T> {
  const resposta = await fetch(`${ENDERECO}${caminho}`, {
    method: metodo,
    headers: {
      access_token: chave(),
      // O Asaas recusa pedidos sem identificação de quem chama
      "User-Agent": "Pantrex CRM",
      ...(corpo ? { "Content-Type": "application/json" } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const texto = await resposta.text();
  let lido: unknown = null;
  try {
    lido = texto ? JSON.parse(texto) : null;
  } catch {
    // Resposta sem JSON: fica o status
  }
  if (!resposta.ok) {
    const erro = (lido as { errors?: { code?: string; description?: string }[] } | null)?.errors?.[0];
    throw new ErroDoAsaas(resposta.status, erro?.description ?? `o Asaas respondeu ${resposta.status}`, erro?.code);
  }
  return lido as T;
}

interface Lista<T> {
  data: T[];
}

/** O Asaas guarda a cobrança apagada, com deleted: true. Paga, ela não sai, e o erro segue. */
async function jaApagada(caminho: string): Promise<boolean> {
  try {
    return (await pedir<{ deleted?: boolean }>("GET", caminho)).deleted === true;
  } catch (e) {
    return e instanceof ErroDoAsaas && e.status === 404;
  }
}

/** O Asaas recusa devolver duas vezes. Devolvido, ou com a devolução a caminho, é o que se queria */
async function jaDevolvido(caminho: string): Promise<boolean> {
  try {
    const { status } = await pedir<{ status?: string }>("GET", caminho);
    return status === "REFUNDED" || status === "REFUND_REQUESTED" || status === "REFUND_IN_PROGRESS";
  } catch {
    return false;
  }
}

/** Só os campos que o sistema usa: o Asaas manda mais, e pode mandar campos novos */
interface Pagamento {
  id: string;
  value: number;
  dueDate: string;
  status: string;
  invoiceUrl?: string | null;
  /** No cartão: os 4 últimos números, a bandeira e, com a tokenização, o token */
  creditCard?: { creditCardNumber?: string | null; creditCardBrand?: string | null; creditCardToken?: string | null } | null;
}

const FORMA_NO_ASAAS = { pix: "PIX", cartao: "CREDIT_CARD" } as const;

export interface ChavePix {
  id: string;
  type: string;
  status: string;
}

export interface AvisoNoAsaas {
  id: string;
  url: string;
  enabled: boolean;
  interrupted: boolean;
  penalizedRequestsCount?: number;
}

const paraOSistema = (p: Pagamento): PagamentoDoAsaas => ({
  id: p.id,
  value: p.value,
  dueDate: p.dueDate,
  status: p.status,
  invoiceUrl: p.invoiceUrl ?? null,
});

export const asaas: Asaas = {
  async acharCliente(referencia) {
    const lista = await pedir<Lista<{ id: string; cpfCnpj?: string | null; deleted?: boolean }>>(
      "GET",
      `/customers?externalReference=${encodeURIComponent(referencia)}&limit=10`,
    );
    const c = lista.data.find((x) => !x.deleted);
    return c ? { id: c.id, cpf: c.cpfCnpj ?? null } : null;
  },

  async trocarCpf(cliente, cpf) {
    await pedir("PUT", `/customers/${encodeURIComponent(cliente)}`, { cpfCnpj: cpf });
  },

  async criarCliente({ nome, cpf, referencia }) {
    // Só o necessário para o Pix. Sem notificação: quem fala com o cliente é o vendedor
    const c = await pedir<{ id: string }>("POST", "/customers", { name: nome, cpfCnpj: cpf, externalReference: referencia, notificationDisabled: true });
    return c.id;
  },

  async criarCobranca({ cliente, forma, valor_centavos, vencimento, descricao, referencia, volta }) {
    // No cartão vai só o valor: o cliente digita o cartão na página do Asaas, e o número não passa por aqui
    const corpo = {
      customer: cliente,
      billingType: FORMA_NO_ASAAS[forma],
      value: reaisParaOAsaas(valor_centavos),
      dueDate: vencimento,
      description: descricao,
      externalReference: referencia,
    };
    if (volta) {
      try {
        const p = await pedir<Pagamento>("POST", "/payments", { ...corpo, callback: { successUrl: volta, autoRedirect: true } });
        return { id: p.id, link: p.invoiceUrl ?? null };
      } catch (e) {
        // O Asaas só leva de volta a um site cadastrado na conta. Sem ele, a cobrança sai sem a volta
        if (!(e instanceof ErroDoAsaas && e.status === 400)) throw e;
        console.warn("Cobrança sem a volta para a proposta:", e.descricao);
      }
    }
    const p = await pedir<Pagamento>("POST", "/payments", corpo);
    return { id: p.id, link: p.invoiceUrl ?? null };
  },

  async lerQrCode(pagamento) {
    const q = await pedir<{ encodedImage: string; payload: string }>("GET", `/payments/${encodeURIComponent(pagamento)}/pixQrCode`);
    return { copia_e_cola: q.payload, imagem: q.encodedImage };
  },

  async lerCartao(pagamento) {
    const p = await pedir<Pagamento>("GET", `/payments/${encodeURIComponent(pagamento)}`);
    const c = p.creditCard;
    const cartao: CartaoDoPagamento = {
      token: typeof c?.creditCardToken === "string" && /^[\w-]{8,200}$/.test(c.creditCardToken) ? c.creditCardToken : null,
      bandeira: typeof c?.creditCardBrand === "string" && /^[A-Z_]{2,30}$/.test(c.creditCardBrand) ? c.creditCardBrand : null,
      final: typeof c?.creditCardNumber === "string" && /^\d{4}$/.test(c.creditCardNumber) ? c.creditCardNumber : null,
    };
    return cartao;
  },

  async cancelar(pagamento) {
    const caminho = `/payments/${encodeURIComponent(pagamento)}`;
    try {
      await pedir("DELETE", caminho);
    } catch (e) {
      // Já apagada, pelo sistema (o Pix que venceu) ou no painel do Asaas: o que se queria já aconteceu
      if (e instanceof ErroDoAsaas && (e.status === 404 || (e.status === 400 && (await jaApagada(caminho))))) return;
      throw e;
    }
  },

  async criarAssinatura({ cliente, forma, valor_centavos, primeiro_vencimento, descricao, referencia, cartao }) {
    const corpo = {
      customer: cliente,
      billingType: FORMA_NO_ASAAS[forma],
      value: reaisParaOAsaas(valor_centavos),
      nextDueDate: primeiro_vencimento,
      cycle: "MONTHLY",
      description: descricao,
      externalReference: referencia,
    };
    if (cartao) {
      try {
        const a = await pedir<{ id: string }>("POST", "/subscriptions", { ...corpo, creditCardToken: cartao.token, remoteIp: cartao.ip });
        return { id: a.id, automatica: true };
      } catch (e) {
        // O Asaas não aceitou cobrar o cartão sozinho: a assinatura sai sem ele, e cada mês chega com o link
        if (!(e instanceof ErroDoAsaas && e.status === 400)) throw e;
        console.warn("Mensalidade no cartão sem a cobrança automática:", e.descricao);
      }
    }
    const a = await pedir<{ id: string }>("POST", "/subscriptions", corpo);
    return { id: a.id, automatica: false };
  },

  async pagamentosDaAssinatura(assinatura) {
    const lista = await pedir<Lista<Pagamento>>("GET", `/subscriptions/${encodeURIComponent(assinatura)}/payments?limit=20`);
    return lista.data.map(paraOSistema);
  },

  async assinaturasDaVenda(referencia) {
    const lista = await pedir<Lista<{ id: string; deleted?: boolean; externalReference?: string | null }>>(
      "GET",
      `/subscriptions?externalReference=${encodeURIComponent(referencia)}&limit=20`,
    );
    // A referência é conferida aqui também: um filtro ignorado traria as assinaturas de todos os clientes
    return lista.data.filter((s) => !s.deleted && s.externalReference === referencia).map((s) => s.id);
  },

  async devolverPagamento(pagamento, descricao) {
    const caminho = `/payments/${encodeURIComponent(pagamento)}`;
    try {
      // Sem valor, o Asaas devolve o pagamento inteiro
      await pedir("POST", `${caminho}/refund`, { description: descricao });
      return "devolvido";
    } catch (e) {
      // Já devolvido, por uma tentativa anterior ou no painel do Asaas, ou devolvido agora com a
      // resposta perdida no caminho: o que se queria já aconteceu
      if (await jaDevolvido(caminho)) return "devolvido";
      // O Asaas respondeu que não devolveu, ou nem foi chamado (sem a chave): nada mudou
      if (e instanceof ErroDoAsaas && e.status < 500) throw e;
      // Sem resposta, ou com erro do próprio Asaas: a devolução pode ter saído e ainda não aparecer
      console.error("Devolução sem confirmação do Asaas:", e instanceof Error ? e.message : e);
      return "sem_confirmacao";
    }
  },

  async mudarValorDaAssinatura(assinatura, valor_centavos, descricao) {
    await pedir("PUT", `/subscriptions/${encodeURIComponent(assinatura)}`, {
      value: reaisParaOAsaas(valor_centavos),
      description: descricao,
      // As mensalidades já criadas e ainda não pagas também mudam
      updatePendingPayments: true,
    });
  },

  async apagarAssinatura(assinatura) {
    const caminho = `/subscriptions/${encodeURIComponent(assinatura)}`;
    try {
      await pedir("DELETE", caminho);
    } catch (e) {
      // Já apagada, por uma tentativa anterior ou no painel do Asaas: o que se queria já aconteceu
      if (e instanceof ErroDoAsaas && (e.status === 404 || (e.status === 400 && (await jaApagada(caminho))))) return;
      throw e;
    }
  },
};

// ------------------------------------------------------------ configuração (administrador)
export const listarChavesPix = async () => (await pedir<Lista<ChavePix>>("GET", "/pix/addressKeys?limit=20")).data;

/** Uma chave aleatória: não expõe CPF, e-mail nem telefone de ninguém */
export const criarChavePix = () => pedir<ChavePix>("POST", "/pix/addressKeys", { type: "EVP" });

export const listarAvisos = async () => (await pedir<Lista<AvisoNoAsaas>>("GET", "/webhooks?limit=20")).data;

const EVENTOS = [
  "PAYMENT_CREATED",
  "PAYMENT_UPDATED",
  "PAYMENT_CONFIRMED",
  "PAYMENT_RECEIVED",
  "PAYMENT_OVERDUE",
  "PAYMENT_DELETED",
  "PAYMENT_REFUNDED",
  // RF48: o cartão que não passou, para o vendedor saber que o cliente tentou
  "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED",
  "PAYMENT_REPROVED_BY_RISK_ANALYSIS",
  // RF48: a contestação no banco do cartão, até ele decidir
  "PAYMENT_CHARGEBACK_REQUESTED",
  "PAYMENT_CHARGEBACK_DISPUTE",
  "PAYMENT_AWAITING_CHARGEBACK_REVERSAL",
  // RF49: a devolução que não aconteceu
  "PAYMENT_REFUND_DENIED",
];

/** Liga o aviso de pagamento, ou atualiza o que já existe com este endereço (e o token da chave atual) */
export async function ligarAviso(url: string, email: string, existente?: string) {
  const token = tokenDoAviso();
  if (!token) throw new ErroDoAsaas(0, SEM_CHAVE.faltando, "sem_chave");
  const aviso = { url, enabled: true, interrupted: false, authToken: token, sendType: "SEQUENTIALLY", events: EVENTOS };
  if (existente) return pedir<AvisoNoAsaas>("PUT", `/webhooks/${encodeURIComponent(existente)}`, aviso);
  return pedir<AvisoNoAsaas>("POST", "/webhooks", { ...aviso, name: "Pantrex CRM", email, apiVersion: 3 });
}

// ------------------------------------------------------------ só no sandbox
/** O Asaas finge o pagamento e manda o aviso de pago, como faria com um Pix de verdade */
export const simularPagamento = (pagamento: string) => pedir("POST", `/sandbox/payment/${encodeURIComponent(pagamento)}/confirm`);

/** O Asaas finge o vencimento e manda o aviso de vencida */
export const simularAtraso = (pagamento: string) => pedir("POST", `/sandbox/payment/${encodeURIComponent(pagamento)}/overdue`);
