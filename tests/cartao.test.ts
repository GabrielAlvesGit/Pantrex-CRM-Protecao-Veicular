import { describe, expect, it } from "vitest";
import { pagarNoCartao, type Asaas, type TitularParaOAsaas, type TravaDoCartao } from "@/application/cobranca";
import { CAMPOS_DO_CARTAO, conferirCartao, type CartaoDigitado, type DadosDoCartao } from "@/domain/cartao";

const HOJE = "2026-12-26";

const DIGITADO: CartaoDigitado = {
  numero: "4539 6560 4839 2220",
  nome: "  Juliana   Prado ",
  validade: "12/30",
  cvv: "123",
  cpf: "529.982.247-25",
  cep: "01310-100",
  numero_endereco: "120-a",
};

describe("conferir o cartão digitado (RF57)", () => {
  it("lê o que a pessoa digitou do jeito que o Asaas pede: só números, ano com 4 dígitos, nome sem espaço sobrando", () => {
    expect(conferirCartao(DIGITADO, HOJE)).toEqual({
      ok: true,
      cartao: { numero: "4539656048392220", nome: "Juliana Prado", mes: "12", ano: "2030", cvv: "123" },
      titular: { cpf: "52998224725", cep: "01310100", numero_endereco: "120-A" },
    });
  });

  it("aceita o cartão de teste do sandbox do Asaas, que não passa na conta do dígito final", () => {
    expect(conferirCartao({ ...DIGITADO, numero: "4444 4444 4444 4444" }, HOJE)).toMatchObject({ ok: true, cartao: { numero: "4444444444444444" } });
  });

  it("vale até o último dia do mês impresso, pela data de São Paulo", () => {
    expect(conferirCartao({ ...DIGITADO, validade: "12/26" }, HOJE)).toMatchObject({ ok: true, cartao: { mes: "12", ano: "2026" } });
    expect(conferirCartao({ ...DIGITADO, validade: "11/26" }, HOJE)).toEqual({ ok: false, erros: { validade: "Este cartão já venceu. Use outro cartão." } });
    expect(conferirCartao({ ...DIGITADO, validade: "01/2027" }, HOJE)).toMatchObject({ ok: true, cartao: { mes: "01", ano: "2027" } });
  });

  it("explica cada erro ao lado do campo, todos de uma vez", () => {
    const lido = conferirCartao({ numero: "4539 6560", nome: "J4", validade: "13/30", cvv: "12", cpf: "111.111.111-11", cep: "0131", numero_endereco: "#" }, HOJE);
    expect(lido).toEqual({
      ok: false,
      erros: {
        numero: "Confira o número do cartão: são de 13 a 19 números.",
        nome: "Use só letras, como está impresso no cartão.",
        validade: "Confira a validade: o mês vai de 01 a 12.",
        cvv: "Digite o código de segurança: os 3 ou 4 números do verso do cartão.",
        cpf: "Confira o CPF do titular: os números não batem.",
        cep: "Confira o CEP: são 8 números.",
        numero_endereco: "Use até 10 letras ou números, como 120 ou S/N.",
      },
    });
  });

  it("vazio, pede cada campo; o que não é texto conta como vazio, sem quebrar", () => {
    for (const recebido of [{}, null, "4539656048392220", { numero: 4539656048392220, cvv: ["123"] }]) {
      const lido = conferirCartao(recebido, HOJE);
      expect(lido.ok).toBe(false);
      if (!lido.ok) expect(Object.keys(lido.erros).sort()).toEqual([...CAMPOS_DO_CARTAO].sort());
    }
  });

  it("aceita o código de 4 números (Amex), o endereço sem número e a validade sem a barra", () => {
    expect(conferirCartao({ ...DIGITADO, cvv: "1234", numero_endereco: "s/n", validade: "0830" }, HOJE)).toMatchObject({
      ok: true,
      cartao: { cvv: "1234", mes: "08", ano: "2030" },
      titular: { numero_endereco: "S/N" },
    });
  });

  it("o texto longo é cortado antes de qualquer conta: ninguém manda um formulário gigante", () => {
    const lido = conferirCartao({ ...DIGITADO, nome: "A".repeat(10_000) }, HOJE);
    expect(lido).toEqual({ ok: false, erros: { nome: "Use até 60 letras, como está impresso no cartão." } });
  });
});

// ------------------------------------------------------------------ pagar no Asaas
const CARTAO: DadosDoCartao = { numero: "4539656048392220", nome: "Juliana Prado", mes: "12", ano: "2030", cvv: "123" };
const TITULAR: TitularParaOAsaas = {
  cpf: "52998224725",
  cep: "01310100",
  numero_endereco: "120",
  nome: "Juliana Prado",
  email: "cliente.demo@example.com",
  celular: "11987654321",
};

type Situacoes = (string | Error)[];

/**
 * O Asaas de mentira: devolve as situações na ordem e responde ao pagamento como mandado. A trava de
 * mentira anota o que reservou e liberou; ocupada, outra tentativa da cobrança está na operadora.
 */
function montar(
  situacoes: Situacoes,
  pagamento: Awaited<ReturnType<Asaas["pagarComCartao"]>> | Error = { status: "CONFIRMED" },
  { ocupada = false, liberarFalha = false } = {},
) {
  const chamadas: string[] = [];
  const travas: string[] = [];
  const trava: TravaDoCartao = {
    reservar: async (cobranca) => {
      travas.push(`reservar ${cobranca}`);
      return ocupada ? null : "r1";
    },
    liberar: async (cobranca, reserva) => {
      travas.push(`liberar ${cobranca} ${reserva}`);
      if (liberarFalha) throw new Error("o banco não respondeu");
    },
  };
  const recebidos: { cartao: DadosDoCartao; titular: TitularParaOAsaas }[] = [];
  const fila = [...situacoes];
  const asaas: Pick<Asaas, "situacaoNoAsaas" | "pagarComCartao"> = {
    situacaoNoAsaas: async (id) => {
      chamadas.push(`ler ${id}`);
      const s = fila.shift() ?? "PENDING";
      if (s instanceof Error) throw s;
      return s;
    },
    pagarComCartao: async (id, cartao, titular) => {
      chamadas.push(`pagar ${id}`);
      recebidos.push({ cartao, titular });
      if (pagamento instanceof Error) throw pagamento;
      return pagamento;
    },
  };
  return { asaas, trava, chamadas, travas, recebidos };
}

const pagar = (m: ReturnType<typeof montar>) =>
  pagarNoCartao({ asaas: m.asaas, trava: m.trava }, { cobranca: "cob_1", pagamento: "pay_1", cartao: CARTAO, titular: TITULAR });

describe("pagar a cobrança no cartão (RF57)", () => {
  it("confere que a cobrança espera, paga com o cartão e o titular, e o aprovado espera o aviso do Asaas", async () => {
    const m = montar(["PENDING"]);
    expect(await pagar(m)).toEqual({ situacao: "aprovado" });
    expect(m.chamadas).toEqual(["ler pay_1", "pagar pay_1"]);
    expect(m.recebidos).toEqual([{ cartao: CARTAO, titular: TITULAR }]);
  });

  it("a mensalidade vencida também se paga", async () => {
    const m = montar(["OVERDUE"], { status: "RECEIVED" });
    expect(await pagar(m)).toEqual({ situacao: "aprovado" });
  });

  it("já paga, em análise ou fora do Asaas: o cartão nem é cobrado", async () => {
    for (const [situacao, esperado] of [
      ["CONFIRMED", "ja_pago"],
      ["RECEIVED", "ja_pago"],
      ["AWAITING_RISK_ANALYSIS", "em_analise"],
      ["DELETED", "fechada"],
      ["REFUNDED", "fechada"],
    ] as const) {
      const m = montar([situacao]);
      expect(await pagar(m)).toEqual({ situacao: esperado });
      expect(m.chamadas).toEqual(["ler pay_1"]);
    }
  });

  it("recusado: devolve o motivo do Asaas, quando ele mandou", async () => {
    expect(await pagar(montar(["PENDING"], { recusa: "Transação não autorizada. Verifique os dados do cartão." }))).toEqual({
      situacao: "recusado",
      motivo: "Transação não autorizada. Verifique os dados do cartão.",
    });
    expect(await pagar(montar(["PENDING"], { recusa: null }))).toEqual({ situacao: "recusado", motivo: null });
  });

  it("o Asaas aceitou o pedido sem cobrar: conta como recusado, e a cobrança segue esperando", async () => {
    expect(await pagar(montar(["PENDING"], { status: "PENDING" }))).toEqual({ situacao: "recusado", motivo: null });
  });

  it("em análise depois de pagar: o aviso do Asaas confirma depois", async () => {
    expect(await pagar(montar(["PENDING"], { status: "AWAITING_RISK_ANALYSIS" }))).toEqual({ situacao: "em_analise" });
  });

  it("sem resposta, confere de novo antes de dizer qualquer coisa: nunca diz que falhou o que passou", async () => {
    const semResposta = new Error("o Asaas não respondeu");
    const passou = montar(["PENDING", "CONFIRMED"], semResposta);
    expect(await pagar(passou)).toEqual({ situacao: "aprovado" });
    expect(passou.chamadas).toEqual(["ler pay_1", "pagar pay_1", "ler pay_1"]);

    expect(await pagar(montar(["PENDING", "AWAITING_RISK_ANALYSIS"], semResposta))).toEqual({ situacao: "em_analise" });
    expect(await pagar(montar(["PENDING", "PENDING"], semResposta))).toEqual({ situacao: "sem_resposta" });
    expect(await pagar(montar(["PENDING", semResposta], semResposta))).toEqual({ situacao: "sem_resposta" });
  });

  it("se nem a situação da cobrança vem, nada é cobrado e o erro sobe", async () => {
    const m = montar([new Error("o Asaas não respondeu")]);
    await expect(pagar(m)).rejects.toThrow("não respondeu");
    expect(m.chamadas).toEqual(["ler pay_1"]);
    // Nada foi à operadora: a cobrança fica livre para tentar de novo
    expect(m.travas).toEqual(["reservar cob_1", "liberar cob_1 r1"]);
  });
});

describe("uma tentativa de cada vez no cartão de cada cobrança (RF57)", () => {
  it("com outra tentativa da cobrança na operadora, o cartão nem é cobrado", async () => {
    const m = montar(["PENDING"], { status: "CONFIRMED" }, { ocupada: true });
    expect(await pagar(m)).toEqual({ situacao: "em_curso" });
    expect(m.chamadas).toEqual([]);
    expect(m.travas).toEqual(["reservar cob_1"]);
  });

  it("com resposta da operadora, aprovada ou recusada, a cobrança fica livre", async () => {
    for (const resposta of [{ status: "CONFIRMED" }, { recusa: "Cartão recusado." }, { status: "AWAITING_RISK_ANALYSIS" }]) {
      const m = montar(["PENDING"], resposta);
      await pagar(m);
      expect(m.travas).toEqual(["reservar cob_1", "liberar cob_1 r1"]);
    }
  });

  it("sem resposta, a trava fica até vencer: o cartão pode ter passado", async () => {
    const m = montar(["PENDING", "PENDING"], new Error("o Asaas não respondeu"));
    expect(await pagar(m)).toEqual({ situacao: "sem_resposta" });
    expect(m.travas).toEqual(["reservar cob_1"]);
  });

  it("a trava que não sai não muda a resposta: ela vence sozinha", async () => {
    const m = montar(["PENDING"], { status: "CONFIRMED" }, { liberarFalha: true });
    expect(await pagar(m)).toEqual({ situacao: "aprovado" });
  });
});
