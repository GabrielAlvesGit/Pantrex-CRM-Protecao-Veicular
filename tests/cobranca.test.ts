import { describe, expect, it } from "vitest";
import {
  contarPagamento,
  diasDeAtraso,
  lerCpf,
  lerPagamentoDoHistorico,
  mesQueVem,
  pixQueFechou,
  primeiraCobranca,
  reaisParaOAsaas,
  seloDoPagamento,
  vencimentoDoPix,
} from "@/domain/cobranca";
import type { PlanoCotado } from "@/domain/tipos";
import { dataBr, reais } from "@/lib/formato";

const plano = (codigo: string, nome: string, adesao: number, mensalidade: number): PlanoCotado => ({
  plano: codigo,
  nome,
  descricao: "",
  selecionado: false,
  servicos: [],
  adicionais: [],
  mensalidade_original_centavos: mensalidade,
  adicionais_centavos: 0,
  cupom_pct: null,
  mensalidade_final_centavos: mensalidade,
  adesao_original_centavos: adesao,
  adesao_final_centavos: adesao,
});

describe("o CPF do Pix (RF44)", () => {
  it("aceita com ou sem pontos e devolve só os números", () => {
    expect(lerCpf("529.982.247-25")).toBe("52998224725");
    expect(lerCpf("11144477735")).toBe("11144477735");
    expect(lerCpf(" 111.444.777-35 ")).toBe("11144477735");
  });

  it("recusa quando os dígitos do fim não batem, quando falta número e quando é tudo igual", () => {
    expect(lerCpf("529.982.247-24")).toBeNull();
    expect(lerCpf("529.982.247-35")).toBeNull();
    expect(lerCpf("5299822472")).toBeNull();
    expect(lerCpf("529982247255")).toBeNull();
    expect(lerCpf("111.111.111-11")).toBeNull();
    expect(lerCpf("000.000.000-00")).toBeNull();
    expect(lerCpf("")).toBeNull();
  });
});

describe("a primeira cobrança (RF44)", () => {
  const resultado = { planos: [plano("essencial", "Essencial", 30_000, 24_805), plano("completo", "Completo", 0, 31_990)] };

  it("é a adesão mais a 1ª mensalidade do plano escolhido, do retrato", () => {
    expect(primeiraCobranca(resultado, "essencial")).toEqual({
      plano: "essencial",
      plano_nome: "Essencial",
      adesao_centavos: 30_000,
      mensalidade_centavos: 24_805,
      total_centavos: 54_805,
    });
  });

  it("sem adesão, é só a mensalidade", () => {
    expect(primeiraCobranca(resultado, "completo")?.total_centavos).toBe(31_990);
  });

  it("plano que não está na cotação não gera cobrança", () => {
    expect(primeiraCobranca(resultado, "premium")).toBeNull();
  });
});

describe("as datas da cobrança", () => {
  it("o Pix vence em 2 dias, sem passar da validade da proposta", () => {
    expect(vencimentoDoPix("2026-12-25", "2027-01-10")).toBe("2026-12-27");
    expect(vencimentoDoPix("2026-12-25", "2026-12-26")).toBe("2026-12-26");
    expect(vencimentoDoPix("2026-12-25", "2026-12-25")).toBe("2026-12-25");
    expect(vencimentoDoPix("2026-12-30", "2027-02-01")).toBe("2027-01-01");
  });

  it("a mensalidade vence no mesmo dia do mês seguinte, ou no último dia quando o mês é mais curto", () => {
    expect(mesQueVem("2026-12-25")).toBe("2027-01-25");
    expect(mesQueVem("2027-01-31")).toBe("2027-02-28");
    expect(mesQueVem("2028-01-31")).toBe("2028-02-29");
    expect(mesQueVem("2027-03-31")).toBe("2027-04-30");
    expect(mesQueVem("2027-02-28")).toBe("2027-03-28");
  });

  it("conta os dias de atraso pelo calendário, nunca negativo", () => {
    expect(diasDeAtraso("2027-01-25", "2027-02-06")).toBe(12);
    expect(diasDeAtraso("2027-01-25", "2027-01-25")).toBe(0);
    expect(diasDeAtraso("2027-01-25", "2027-01-20")).toBe(0);
    expect(diasDeAtraso("2027-02-25", "2027-03-01")).toBe(4);
  });
});

describe("o valor que vai para o Asaas", () => {
  it("vira reais com duas casas, exatos no JSON", () => {
    expect(JSON.stringify({ value: reaisParaOAsaas(54_805) })).toBe('{"value":548.05}');
    expect(JSON.stringify({ value: reaisParaOAsaas(24_810) })).toBe('{"value":248.1}');
    expect(JSON.stringify({ value: reaisParaOAsaas(30_000) })).toBe('{"value":300}');
    expect(JSON.stringify({ value: reaisParaOAsaas(5) })).toBe('{"value":0.05}');
    expect(JSON.stringify({ value: reaisParaOAsaas(1_234_567_89) })).toBe('{"value":1234567.89}');
  });

  it("os casos que a conta com quebrado erraria também saem certos", () => {
    // 0,1 + 0,2 em ponto flutuante dá 0,30000000000000004; aqui o valor sai dos dígitos
    expect(String(reaisParaOAsaas(30))).toBe("0.3");
    expect(String(reaisParaOAsaas(100_07))).toBe("100.07");
    expect(String(reaisParaOAsaas(1_005))).toBe("10.05");
  });

  it("recusa zero, negativo e centavo quebrado", () => {
    expect(() => reaisParaOAsaas(0)).toThrow(RangeError);
    expect(() => reaisParaOAsaas(-100)).toThrow(RangeError);
    expect(() => reaisParaOAsaas(10.5)).toThrow(RangeError);
  });
});

describe("o selo do card do funil (RF44 e RF45)", () => {
  const HOJE = "2026-12-26";
  const pix = (status: "pendente" | "paga" | "vencida" | "cancelada", vencimento = "2026-12-27", criada_em = "2026-12-25T10:00:00Z") =>
    ({ tipo: "primeira", status, vencimento, valor_centavos: 54_805, paga_em: status === "paga" ? "2026-12-25T14:03:00Z" : null, criada_em }) as const;
  const mes = (status: "pendente" | "paga" | "vencida", vencimento: string, valor = 24_805) =>
    ({ tipo: "mensalidade", status, vencimento, valor_centavos: valor, paga_em: null, criada_em: `${vencimento}T00:00:00Z` }) as const;

  it("sem cobrança, nada", () => {
    expect(seloDoPagamento([], HOJE)).toBeNull();
  });

  it("o Pix mais recente decide: aguardando, pago ou vencido", () => {
    expect(seloDoPagamento([pix("pendente")], HOJE)).toEqual({ tipo: "aguardando", vencimento: "2026-12-27" });
    expect(seloDoPagamento([pix("paga")], HOJE)).toEqual({ tipo: "pago", em: "2026-12-25T14:03:00Z" });
    expect(seloDoPagamento([pix("vencida", "2026-12-24")], HOJE)).toEqual({ tipo: "vencido" });
    // O plano trocado: o Pix cancelado é o mais antigo, e o novo está aguardando
    expect(seloDoPagamento([pix("cancelada", "2026-12-27", "2026-12-25T09:00:00Z"), pix("pendente")], HOJE)).toEqual({
      tipo: "aguardando",
      vencimento: "2026-12-27",
    });
    expect(seloDoPagamento([pix("cancelada")], HOJE)).toBeNull();
  });

  it("o Pix pendente com a data passada já aparece vencido, antes do aviso do Asaas", () => {
    expect(seloDoPagamento([pix("pendente", "2026-12-25")], HOJE)).toEqual({ tipo: "vencido" });
  });

  it("mensalidade vencida vem antes do Pix pago, com os dias da mais antiga e a soma de todas", () => {
    expect(seloDoPagamento([pix("paga"), mes("vencida", "2027-01-25"), mes("vencida", "2027-02-25", 24_810), mes("paga", "2027-03-25")], "2027-03-01")).toEqual({
      tipo: "atrasado",
      dias: 35,
      total_centavos: 49_615,
      quantas: 2,
    });
  });

  it("mensalidade em dia não muda o selo do Pix pago", () => {
    expect(seloDoPagamento([pix("paga"), mes("pendente", "2027-01-25")], HOJE)).toEqual({ tipo: "pago", em: "2026-12-25T14:03:00Z" });
  });

  it("a venda paga continua paga no card, mesmo com um Pix mais novo que saiu do Asaas depois", () => {
    expect(seloDoPagamento([pix("paga"), pix("cancelada", "2026-12-28", "2026-12-25T16:00:00Z")], HOJE)).toEqual({
      tipo: "pago",
      em: "2026-12-25T14:03:00Z",
    });
  });
});

describe("o Pix que fechou a venda (RF44)", () => {
  const pago = (id: string, paga_em: string) => ({ id, tipo: "primeira", status: "paga", paga_em }) as const;

  it("é o primeiro pago: outro pago depois veio a mais", () => {
    const lista = [pago("segundo", "2026-12-26T09:00:00Z"), pago("primeiro", "2026-12-25T14:03:00Z")];
    expect(pixQueFechou(lista)?.id).toBe("primeiro");
  });

  it("mensalidade paga e Pix cancelado não fecham venda", () => {
    expect(
      pixQueFechou([
        { tipo: "mensalidade", status: "paga", paga_em: "2026-12-25T14:03:00Z" },
        { tipo: "primeira", status: "cancelada", paga_em: null },
      ]),
    ).toBeUndefined();
  });
});

describe("o pagamento no histórico", () => {

  it("lê o detalhe gravado pelo banco e recusa o que não é dele", () => {
    expect(lerPagamentoDoHistorico('{"acao": "pago", "tipo": "primeira", "valor": 54805}')).toEqual({ acao: "pago", tipo: "primeira", valor: 54805 });
    expect(lerPagamentoDoHistorico('{"acao": "inventada"}')).toBeNull();
    expect(lerPagamentoDoHistorico("Venda")).toBeNull();
    expect(lerPagamentoDoHistorico("null")).toBeNull();
    expect(lerPagamentoDoHistorico(null)).toBeNull();
  });

  it("conta quem gerou o Pix e o que aconteceu com cada cobrança", () => {
    // O formato de verdade, com o espaço que não quebra entre o R$ e o número
    const conta = (detalhe: string, porAlguem = false) =>
      contarPagamento(lerPagamentoDoHistorico(detalhe)!, porAlguem, reais, dataBr).replaceAll("\u00a0", " ");
    expect(conta('{"acao": "gerado", "tipo": "primeira", "valor": 54805, "plano": "Essencial", "vencimento": "2026-12-27"}')).toBe(
      "Pix de R$ 548,05 gerado pelo cliente, na proposta, plano Essencial. Vence em 27/12/2026",
    );
    expect(conta('{"acao": "gerado", "tipo": "primeira", "valor": 54805, "plano": "Essencial"}', true)).toBe(
      "Pix de R$ 548,05 gerado no painel, plano Essencial",
    );
    expect(conta('{"acao": "pago", "tipo": "primeira", "valor": 54805}')).toBe("Pagamento de R$ 548,05 recebido pelo Pix");
    expect(conta('{"acao": "pago", "tipo": "mensalidade", "valor": 24805}')).toBe("Mensalidade de R$ 248,05 paga");
    expect(conta('{"acao": "pago", "tipo": "primeira", "valor": 61990, "dobro": true}')).toBe(
      "Chegou outro pagamento de R$ 619,90 pelo Pix, com a venda já paga. Devolva pelo Asaas",
    );
    expect(conta('{"acao": "vencido", "tipo": "mensalidade", "valor": 24805, "vencimento": "2027-01-25"}')).toBe(
      "Mensalidade de R$ 248,05 venceu em 25/01/2027 sem pagamento",
    );
    expect(conta('{"acao": "programada", "valor": 24805, "vencimento": "2027-01-25"}')).toBe(
      "Mensalidade de R$ 248,05 programada no Asaas: a primeira vence em 25/01/2027",
    );
    expect(conta('{"acao": "aberto", "valor": 24805, "venda": 14, "vencimento": "2027-01-25"}')).toBe(
      "Entrou na inadimplência: mensalidade de R$ 248,05 do pedido 14 venceu em 25/01/2027",
    );
    expect(conta('{"acao": "regularizado", "valor": 24810}')).toBe("Mensalidades em dia de novo");
  });
});
