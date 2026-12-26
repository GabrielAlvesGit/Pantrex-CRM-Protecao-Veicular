import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { asaas, ErroDoAsaas } = await import("@/infrastructure/asaas");

type Resposta = { status: number; corpo?: unknown } | Error;

/** O fetch do teste: uma resposta para o pedido da devolução e outra para a leitura do pagamento */
function asaasQueResponde(devolver: Resposta, ler: Resposta) {
  const pedidos: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const caminho = url.replace("https://api-sandbox.asaas.com/v3", "");
    pedidos.push(`${init.method} ${caminho}`);
    const r = caminho.endsWith("/refund") ? devolver : ler;
    if (r instanceof Error) throw r;
    return new Response(r.corpo === undefined ? "" : JSON.stringify(r.corpo), { status: r.status });
  });
  return pedidos;
}

const recusa = (descricao: string) => ({ errors: [{ code: "invalid_action", description: descricao }] });

describe("devolver o pagamento no Asaas (RF49)", () => {
  const antes = process.env.ASAAS_API_KEY;
  beforeEach(() => {
    // Uma chave de mentira: só precisa ter o formato que o sistema aceita
    process.env.ASAAS_API_KEY = "$aact_chave_de_teste";
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    process.env.ASAAS_API_KEY = antes;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("o Asaas devolveu: devolvido, sem ler o pagamento de novo", async () => {
    const pedidos = asaasQueResponde({ status: 200, corpo: { id: "pay_1", status: "REFUNDED" } }, new Error("não devia ler"));
    expect(await asaas.devolverPagamento("pay_1", "Pantrex")).toBe("devolvido");
    expect(pedidos).toEqual(["POST /payments/pay_1/refund"]);
  });

  it("já devolvido antes (o Asaas recusa a segunda vez): devolvido", async () => {
    asaasQueResponde({ status: 400, corpo: recusa("Esta cobrança já foi estornada.") }, { status: 200, corpo: { status: "REFUNDED" } });
    expect(await asaas.devolverPagamento("pay_1", "Pantrex")).toBe("devolvido");
  });

  it("o Asaas recusou e o pagamento segue pago: o erro sobe, e nada mudou", async () => {
    asaasQueResponde({ status: 400, corpo: recusa("Saldo insuficiente.") }, { status: 200, corpo: { status: "RECEIVED" } });
    const erro = await asaas.devolverPagamento("pay_1", "Pantrex").catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroDoAsaas);
    expect(erro).toMatchObject({ status: 400, descricao: "Saldo insuficiente." });
  });

  it("erro do próprio Asaas, com o pagamento ainda pago: sem confirmação", async () => {
    asaasQueResponde({ status: 502 }, { status: 200, corpo: { status: "RECEIVED" } });
    expect(await asaas.devolverPagamento("pay_1", "Pantrex")).toBe("sem_confirmacao");
  });

  it("o tempo acabou e a devolução já aparece a caminho: devolvido", async () => {
    asaasQueResponde(new DOMException("tempo esgotado", "TimeoutError"), { status: 200, corpo: { status: "REFUND_REQUESTED" } });
    expect(await asaas.devolverPagamento("pay_1", "Pantrex")).toBe("devolvido");
  });

  it("sem rede nem para conferir: sem confirmação", async () => {
    asaasQueResponde(new TypeError("fetch failed"), new TypeError("fetch failed"));
    expect(await asaas.devolverPagamento("pay_1", "Pantrex")).toBe("sem_confirmacao");
  });

  it("sem a chave, o Asaas nem é chamado: o erro sobe", async () => {
    process.env.ASAAS_API_KEY = "";
    const pedidos = asaasQueResponde({ status: 200 }, { status: 200 });
    await expect(asaas.devolverPagamento("pay_1", "Pantrex")).rejects.toMatchObject({ codigo: "sem_chave" });
    expect(pedidos).toEqual([]);
  });
});
