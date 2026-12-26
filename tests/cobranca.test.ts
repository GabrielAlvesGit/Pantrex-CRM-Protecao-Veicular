import { describe, expect, it } from "vitest";
import {
  contarPagamento,
  contestacaoEncurta,
  diasDeAtraso,
  ehMotivoDoCancelamento,
  lerCpf,
  lerPagamentoDoHistorico,
  mesQueVem,
  motivosDoCancelamento,
  noMeioDaFrase,
  nomeDaForma,
  nomeDoCartao,
  pagamentoQueFechou,
  pagosAConferir,
  pixQueFechou,
  primeiraAindaPorVir,
  primeiraCobranca,
  reaisParaOAsaas,
  reembolsoDaVenda,
  reembolsoSeCancelar,
  seloDoPagamento,
  ultimoDiaDoArrependimento,
  mensalidadeVencida,
  valeAteSeCancelar,
  vencidaNaTroca,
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
  const pix = (
    status: "pendente" | "paga" | "vencida" | "cancelada" | "estornada",
    vencimento = "2026-12-27",
    criada_em = "2026-12-25T10:00:00Z",
    conferir: "antigo" | null = null,
    contestada_em: string | null = null,
  ) =>
    ({
      tipo: "primeira",
      status,
      conferir,
      vencimento,
      valor_centavos: 54_805,
      paga_em: status === "paga" || status === "estornada" ? "2026-12-25T14:03:00Z" : null,
      criada_em,
      contestada_em,
    }) as const;
  const mes = (status: "pendente" | "paga" | "vencida", vencimento: string, valor = 24_805, contestada_em: string | null = null) =>
    ({ tipo: "mensalidade", status, conferir: null, vencimento, valor_centavos: valor, paga_em: null, criada_em: `${vencimento}T00:00:00Z`, contestada_em }) as const;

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

  it("o pagamento a conferir pede o vendedor no card, até que um pagamento feche a venda", () => {
    const aConferir = pix("paga", "2026-12-27", "2026-12-25T09:00:00Z", "antigo");
    expect(seloDoPagamento([aConferir], HOJE)).toEqual({ tipo: "conferir" });
    // Um Pix pendente mais novo não esconde o dinheiro que já chegou
    expect(seloDoPagamento([pix("pendente"), aConferir], HOJE)).toEqual({ tipo: "conferir" });
    expect(seloDoPagamento([pix("paga"), aConferir], HOJE)).toEqual({ tipo: "pago", em: "2026-12-25T14:03:00Z" });
  });

  it("o pagamento contestado no cartão vem antes do pago, que ele desmente (RF48)", () => {
    const contestado = pix("paga", "2026-12-27", "2026-12-25T10:00:00Z", null, "2026-12-26T09:00:00Z");
    expect(seloDoPagamento([contestado], HOJE)).toEqual({ tipo: "contestado", total_centavos: 54_805, devolvido: false });
    // O banco do cartão deu razão ao cliente: o dinheiro voltou para ele. A soma junta tudo o que foi contestado
    const devolvido = pix("estornada", "2026-12-27", "2026-12-25T10:00:00Z", null, "2026-12-26T09:00:00Z");
    expect(seloDoPagamento([devolvido, mes("paga", "2027-01-25", 24_805, "2027-01-26T10:00:00Z")], HOJE)).toEqual({
      tipo: "contestado",
      total_centavos: 79_610,
      devolvido: true,
    });
    // A mensalidade vencida ainda vem antes: é o que o vendedor cobra
    expect(seloDoPagamento([contestado, mes("vencida", "2026-12-20")], HOJE)).toMatchObject({ tipo: "atrasado", quantas: 1 });
    // Revertida a contestação, o pago volta
    expect(seloDoPagamento([pix("paga")], HOJE)).toEqual({ tipo: "pago", em: "2026-12-25T14:03:00Z" });
  });
});

describe("o Pix que fechou a venda (RF44)", () => {
  const pago = (id: string, paga_em: string, conferir: "dobro" | "antigo" | "fora_da_validade" | null = null) =>
    ({ id, tipo: "primeira", status: "paga", conferir, paga_em }) as const;

  it("é o primeiro pago: outro pago depois veio a mais", () => {
    const lista = [pago("segundo", "2026-12-26T09:00:00Z"), pago("primeiro", "2026-12-25T14:03:00Z")];
    expect(pixQueFechou(lista)?.id).toBe("primeiro");
  });

  it("mensalidade paga e Pix cancelado não fecham venda", () => {
    expect(
      pixQueFechou([
        { tipo: "mensalidade", status: "paga", conferir: null, paga_em: "2026-12-25T14:03:00Z" },
        { tipo: "primeira", status: "cancelada", conferir: null, paga_em: null },
      ]),
    ).toBeUndefined();
  });

  it("pagamento a conferir não fecha a venda: espera o vendedor, do mais antigo ao mais novo", () => {
    const lista = [pago("vencida", "2026-12-28T10:00:00Z", "fora_da_validade"), pago("antiga", "2026-12-25T14:03:00Z", "antigo")];
    expect(pixQueFechou(lista)).toBeUndefined();
    expect(pagosAConferir(lista).map((c) => c.id)).toEqual(["antiga", "vencida"]);
    // Aceito, ele fecha a venda; o que chegar depois dele veio a mais
    const aceito = pago("aceito", "2026-12-25T14:03:00Z");
    expect(pixQueFechou([pago("dobro", "2026-12-26T09:00:00Z", "dobro"), aceito])?.id).toBe("aceito");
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
    expect(conta('{"acao": "pago", "tipo": "mensalidade", "valor": 24805}')).toBe("Mensalidade de R$ 248,05 paga pelo Pix");
    expect(conta('{"acao": "pago", "tipo": "primeira", "valor": 61990, "conferir": "dobro"}')).toBe(
      "Chegou outro pagamento de R$ 619,90 pelo Pix, com a venda já paga",
    );
    expect(conta('{"acao": "pago", "tipo": "primeira", "valor": 54805, "conferir": "antigo"}')).toBe(
      "Chegou um pagamento de R$ 548,05 pelo Pix de uma proposta antiga. A venda não fechou sozinha",
    );
    expect(conta('{"acao": "pago", "tipo": "primeira", "valor": 54805, "conferir": "fora_da_validade"}')).toBe(
      "Chegou um pagamento de R$ 548,05 pelo Pix depois da validade da proposta. A venda não fechou sozinha",
    );
    expect(conta('{"acao": "pago", "tipo": "primeira", "valor": 54805, "conferir": "cancelado"}')).toBe(
      "Chegou um pagamento de R$ 548,05 por um Pix cancelado. A venda não fechou sozinha",
    );
    // Um motivo que o sistema não conhece conta como o pagamento comum
    expect(conta('{"acao": "pago", "tipo": "primeira", "valor": 54805, "conferir": "toString"}')).toBe("Pagamento de R$ 548,05 recebido pelo Pix");
    expect(conta('{"acao": "aceito", "tipo": "primeira", "valor": 54805}', true)).toBe("Pagamento de R$ 548,05 aceito como a venda");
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

  it("no cartão, diz a bandeira e o final quando o Asaas contou, e nunca mais do que isso (RF48)", () => {
    const conta = (detalhe: string, porAlguem = false) =>
      contarPagamento(lerPagamentoDoHistorico(detalhe)!, porAlguem, reais, dataBr).replaceAll("\u00a0", " ");
    expect(conta('{"acao": "gerado", "tipo": "primeira", "forma": "cartao", "valor": 54805, "plano": "Essencial", "vencimento": "2026-12-27"}')).toBe(
      "Cobrança no cartão de R$ 548,05 gerada pelo cliente, na proposta, plano Essencial. Vence em 27/12/2026",
    );
    expect(conta('{"acao": "pago", "tipo": "primeira", "forma": "cartao", "valor": 54805, "cartao": "VISA", "final": "2220"}')).toBe(
      "Pagamento de R$ 548,05 recebido no cartão Visa final 2220",
    );
    expect(conta('{"acao": "pago", "tipo": "mensalidade", "forma": "cartao", "valor": 24805}')).toBe("Mensalidade de R$ 248,05 paga no cartão");
    expect(conta('{"acao": "pago", "tipo": "primeira", "forma": "cartao", "valor": 54805, "cartao": "VISA", "final": "2220", "conferir": "cancelado"}')).toBe(
      "Chegou um pagamento de R$ 548,05 no cartão Visa final 2220, por uma cobrança cancelada. A venda não fechou sozinha",
    );
    expect(conta('{"acao": "recusado", "tipo": "mensalidade", "forma": "cartao", "valor": 24805}')).toBe(
      "Mensalidade de R$ 248,05: o cartão foi recusado. Dá para tentar outro cartão no mesmo link",
    );
    expect(conta('{"acao": "vencido", "tipo": "primeira", "forma": "cartao", "valor": 54805}')).toBe("A cobrança no cartão de R$ 548,05 venceu sem pagamento");
    expect(conta('{"acao": "cancelado", "tipo": "primeira", "forma": "cartao", "valor": 54805}')).toBe("Cobrança no cartão de R$ 548,05 cancelada");
    expect(conta('{"acao": "programada", "forma": "cartao", "automatica": true, "valor": 24805, "vencimento": "2027-01-25"}')).toBe(
      "Mensalidade de R$ 248,05 programada no Asaas, cobrada no cartão todo mês: a primeira vence em 25/01/2027",
    );
    expect(conta('{"acao": "programada", "forma": "cartao", "automatica": false, "valor": 24805}')).toBe(
      "Mensalidade de R$ 248,05 programada no Asaas, paga no cartão pelo link de cada mês",
    );
  });

  it("conta o cancelamento e a troca de plano, com quem fez (RF49 e RF50)", () => {
    const conta = (detalhe: string) => contarPagamento(lerPagamentoDoHistorico(detalhe)!, false, reais, dataBr).replaceAll("\u00a0", " ");
    expect(conta('{"acao": "cancelada", "quem": "cliente", "motivo": "preco", "vencimento": "2027-01-24", "abertas": 1}')).toBe(
      "Proteção cancelada pelo cliente, na área do cliente. Motivo: Ficou caro. Vale até 24/01/2027",
    );
    // Um motivo que o sistema não conhece não aparece
    expect(conta('{"acao": "cancelada", "quem": "equipe", "motivo": "toString"}')).toBe("Proteção cancelada no painel");
    expect(conta('{"acao": "cancelada", "quem": "cliente", "motivo": "preco", "vencimento": "2026-12-28", "abertas": 0, "reembolso": 54805}')).toBe(
      "Proteção cancelada pelo cliente, na área do cliente. Motivo: Ficou caro. Cancelada em até 7 dias do pagamento: R$ 548,05 devolvidos ao cliente. Vale até 28/12/2026",
    );
    expect(conta('{"acao": "troca_pedida", "de": "Essencial", "plano": "Completo", "valor": 31990, "quem": "cliente"}')).toBe(
      "Troca de plano pedida pelo cliente, na área do cliente: de Essencial para Completo, R$ 319,90 por mês. Vale quando a primeira mensalidade no valor novo for paga",
    );
    expect(conta('{"acao": "troca_pedida", "de": "Essencial", "plano": "Completo", "valor": 31990, "quem": "equipe"}')).toBe(
      "Troca de plano pedida no painel: de Essencial para Completo, R$ 319,90 por mês. Vale quando a primeira mensalidade no valor novo for paga",
    );
    expect(conta('{"acao": "troca_desfeita", "de": "Completo", "plano": "Essencial", "valor": 24805, "quem": "cliente"}')).toBe(
      "Troca para o Completo desfeita pelo cliente, na área do cliente. Continua o plano Essencial, R$ 248,05 por mês",
    );
    expect(conta('{"acao": "plano_trocado", "de": "Essencial", "plano": "Completo", "valor": 31990, "quem": "cliente"}')).toBe(
      "Plano trocado de Essencial para Completo: a primeira mensalidade de R$ 319,90 foi paga",
    );
  });

  it("conta a contestação no cartão, do começo ao fim, e a devolução que o Asaas não fez (RF48 e RF49)", () => {
    const conta = (detalhe: string) => contarPagamento(lerPagamentoDoHistorico(detalhe)!, false, reais, dataBr).replaceAll("\u00a0", " ");
    expect(conta('{"acao": "contestado", "tipo": "primeira", "forma": "cartao", "valor": 54805, "cartao": "VISA", "final": "2220"}')).toBe(
      "Pagamento de R$ 548,05 (cartão Visa final 2220) contestado pelo cliente no banco do cartão. O dinheiro pode voltar para ele",
    );
    // No caso de inadimplência, o evento não traz o cartão
    expect(conta('{"acao": "contestado", "tipo": "mensalidade", "valor": 24805, "vencimento": "2027-01-25"}')).toBe(
      "Mensalidade de R$ 248,05 contestada pelo cliente no banco do cartão. O dinheiro pode voltar para ele",
    );
    expect(conta('{"acao": "aberto", "venda": 14, "valor": 54805, "vencimento": "2026-12-27", "motivo": "contestado", "tipo": "primeira"}')).toBe(
      "Entrou na inadimplência: pagamento de R$ 548,05 do pedido 14 contestado no banco do cartão",
    );
    expect(conta('{"acao": "aberto", "venda": 14, "valor": 24805, "vencimento": "2027-01-25", "motivo": "contestado", "tipo": "mensalidade"}')).toBe(
      "Entrou na inadimplência: mensalidade de R$ 248,05 do pedido 14 contestada no banco do cartão",
    );
    expect(conta('{"acao": "contestacao_revertida", "tipo": "primeira", "forma": "cartao", "valor": 54805}')).toBe(
      "O banco do cartão deu razão à Pantrex: o pagamento de R$ 548,05 continua pago",
    );
    expect(conta('{"acao": "contestacao_revertida", "tipo": "mensalidade", "forma": "cartao", "valor": 24805}')).toBe(
      "O banco do cartão deu razão à Pantrex: a mensalidade de R$ 248,05 continua paga",
    );
    // Contestado depois do cancelamento, o mês deixa de contar: a proteção vale só até o que ainda vale
    expect(conta('{"acao": "contestado", "tipo": "mensalidade", "forma": "cartao", "valor": 24805, "vale_ate": "2027-01-24"}')).toBe(
      "Mensalidade de R$ 248,05 contestada pelo cliente no banco do cartão. O dinheiro pode voltar para ele. A proteção cancelada passa a valer só até 24/01/2027",
    );
    // Devolvido depois do cancelamento (pelo painel do Asaas), também
    expect(conta('{"acao": "estornado", "tipo": "mensalidade", "forma": "pix", "valor": 24805, "vale_ate": "2027-01-24"}')).toBe(
      "Pagamento de R$ 248,05 devolvido ao cliente. A proteção cancelada passa a valer só até 24/01/2027",
    );
    expect(conta('{"acao": "estornado", "tipo": "primeira", "forma": "pix", "valor": 54805}')).toBe("Pagamento de R$ 548,05 devolvido ao cliente");
    // A proteção cancelada durante a contestação passa a valer até o fim do que o pagamento cobre
    expect(conta('{"acao": "contestacao_revertida", "tipo": "primeira", "forma": "cartao", "valor": 54805, "vale_ate": "2027-01-24"}')).toBe(
      "O banco do cartão deu razão à Pantrex: o pagamento de R$ 548,05 continua pago. A proteção cancelada vale até 24/01/2027",
    );
    // A mensalidade paga com outro valor, fora da troca pedida
    expect(conta('{"acao": "pago", "tipo": "mensalidade", "forma": "pix", "valor": 22905, "esperado": 18905}')).toBe(
      "Mensalidade de R$ 229,05 paga pelo Pix, diferente dos R$ 189,05 esperados. Combine a diferença com o cliente",
    );
    expect(conta('{"acao": "devolucao_negada", "tipo": "primeira", "forma": "pix", "valor": 54805}')).toBe(
      "O Asaas não conseguiu devolver o pagamento de R$ 548,05. Devolva ao cliente por outro meio",
    );
  });

  it("conta a diferença acertada no painel e o caso que sai da inadimplência por ela (RF52)", () => {
    const conta = (detalhe: string) => contarPagamento(lerPagamentoDoHistorico(detalhe)!, true, reais, dataBr).replaceAll("\u00a0", " ");
    expect(conta('{"acao": "diferenca_acertada", "valor": 22905, "esperado": 18905, "vencimento": "2027-01-25"}')).toBe(
      "Diferença acertada com o cliente: a mensalidade de 25/01/2027 foi paga com R$ 229,05, e era de R$ 189,05",
    );
    expect(conta('{"acao": "regularizado", "valor": 22905, "acerto": true}')).toBe("Mensalidades em dia de novo, com a diferença acertada no painel");
  });
});

describe("o cartão na tela (RF48)", () => {
  it("só a bandeira e os 4 últimos números, do jeito que a pessoa lê", () => {
    expect(nomeDoCartao("VISA", "2220")).toBe("Cartão Visa final 2220");
    expect(nomeDoCartao("MASTERCARD", null)).toBe("Cartão Mastercard");
    expect(nomeDoCartao("UNKNOWN", "1234")).toBe("Cartão final 1234");
    expect(nomeDoCartao("NOVABANDEIRA", null)).toBe("Cartão Novabandeira");
    expect(nomeDoCartao(null, null)).toBe("Cartão");
  });

  it("a forma de pagamento, sozinha e no meio da frase", () => {
    const pix = { forma: "pix", cartao_bandeira: null, cartao_final: null } as const;
    const visa = { forma: "cartao", cartao_bandeira: "VISA", cartao_final: "2220" } as const;
    expect(nomeDaForma(pix)).toBe("Pix");
    expect(nomeDaForma(visa)).toBe("Cartão Visa final 2220");
    expect(noMeioDaFrase(pix)).toBe("no Pix");
    expect(noMeioDaFrase(visa)).toBe("no cartão Visa final 2220");
    expect(noMeioDaFrase({ forma: "cartao", cartao_bandeira: null, cartao_final: null })).toBe("no cartão");
  });
});

describe("o cancelamento (RF49)", () => {
  const paga = (tipo: "primeira" | "mensalidade", vencimento: string, extra: { conferir?: "dobro"; contestada_em?: string } = {}) => ({
    tipo,
    vencimento,
    status: "paga" as const,
    conferir: extra.conferir ?? null,
    contestada_em: extra.contestada_em ?? null,
  });
  const adesao = paga("primeira", "2026-12-27");
  const HOJE = "2026-12-26";

  it("vale até a véspera do primeiro vencimento, ou do mês seguinte à última mensalidade paga, como o banco grava", () => {
    expect(valeAteSeCancelar("2027-01-25", [adesao], HOJE)).toBe("2027-01-24");
    expect(valeAteSeCancelar("2027-01-25", [adesao, paga("mensalidade", "2027-01-25"), paga("mensalidade", "2027-02-25")], HOJE)).toBe("2027-03-24");
    // Mês mais curto: 31/01 + 1 mês é 28/02, igual ao Postgres
    expect(valeAteSeCancelar("2027-01-31", [adesao, paga("mensalidade", "2027-01-31")], HOJE)).toBe("2027-02-27");
    // Uma paga antes do primeiro vencimento não encurta a proteção
    expect(valeAteSeCancelar("2027-01-25", [adesao, paga("mensalidade", "2026-12-01")], HOJE)).toBe("2027-01-24");
  });

  it("o pagamento contestado no cartão e o pago a conferir não contam; sem nada que valha, acaba hoje", () => {
    const contestada = { contestada_em: "2026-12-26T10:00:00Z" };
    expect(valeAteSeCancelar("2027-01-25", [paga("primeira", "2026-12-27", contestada)], HOJE)).toBe(HOJE);
    // A mensalidade de fevereiro contestada: vale até o fim do mês que a de janeiro cobre
    const fevereiro = paga("mensalidade", "2027-02-25", contestada);
    expect(valeAteSeCancelar("2027-01-25", [adesao, paga("mensalidade", "2027-01-25"), fevereiro], "2027-03-01")).toBe("2027-02-24");
    // O pago a conferir não fechou a venda
    expect(valeAteSeCancelar("2027-01-25", [paga("primeira", "2026-12-27", { conferir: "dobro" })], HOJE)).toBe(HOJE);
    // Devolvida ou vencida não cobre nada
    expect(valeAteSeCancelar("2027-01-25", [{ ...adesao, status: "estornada" }, { ...paga("mensalidade", "2027-01-25"), status: "vencida" }], HOJE)).toBe(HOJE);
    // A tela avisa só quando a contestação encurta a proteção
    expect(contestacaoEncurta("2027-01-25", [paga("primeira", "2026-12-27", contestada)], HOJE)).toBe(true);
    expect(contestacaoEncurta("2027-01-25", [adesao, paga("mensalidade", "2027-01-25"), fevereiro], "2027-03-01")).toBe(true);
    // Uma mensalidade antiga contestada, com a seguinte paga: a data não muda
    const marco = paga("mensalidade", "2027-03-25");
    expect(contestacaoEncurta("2027-01-25", [adesao, paga("mensalidade", "2027-01-25"), fevereiro, marco], "2027-03-26")).toBe(false);
    expect(contestacaoEncurta("2027-01-25", [paga("primeira", "2026-12-27", { conferir: "dobro", ...contestada })], HOJE)).toBe(false);
    expect(contestacaoEncurta("2027-01-25", [adesao], HOJE)).toBe(false);
  });

  it("a tela diz quando vence a primeira mensalidade só até ela chegar do Asaas", () => {
    const mensalidade = (vencimento: string) => ({ tipo: "mensalidade" as const, vencimento });
    expect(primeiraAindaPorVir("2027-01-25", [adesao], HOJE)).toBe(true);
    // Chegou, paga adiantada ou não: a lista mostra a data dela
    expect(primeiraAindaPorVir("2027-01-25", [adesao, mensalidade("2027-01-25")], HOJE)).toBe(false);
    // Uma de antes do primeiro vencimento não é a primeira
    expect(primeiraAindaPorVir("2027-01-25", [adesao, mensalidade("2026-12-01")], HOJE)).toBe(true);
    // Passou o dia sem ela chegar: a frase não promete uma data que já passou
    expect(primeiraAindaPorVir("2027-01-25", [adesao], "2027-01-26")).toBe(false);
  });

  it("a troca fica travada pela mensalidade vencida que já tem o valor dela, como o banco confere (RF50)", () => {
    const troca = { troca_valor_centavos: 22_905, troca_plano_nome: "Principal" };
    const vencida = { id: "v", tipo: "mensalidade" as const, status: "vencida" as const, valor_centavos: 22_905, plano_nome: "Principal" };
    expect(vencidaNaTroca(troca, [vencida])?.id).toBe("v");
    expect(vencidaNaTroca({ troca_valor_centavos: null, troca_plano_nome: null }, [vencida])).toBeNull();
    // No valor de hoje, paga ou pendente, não trava
    expect(vencidaNaTroca(troca, [{ ...vencida, valor_centavos: 18_905, plano_nome: "Essencial" }])).toBeNull();
    expect(vencidaNaTroca(troca, [{ ...vencida, status: "paga" as const }, { ...vencida, status: "pendente" as const }])).toBeNull();
    // Mesmo valor de outro plano não é a troca pedida
    expect(vencidaNaTroca(troca, [{ ...vencida, plano_nome: "Completo" }])).toBeNull();
    expect(vencidaNaTroca(troca, [{ ...vencida, tipo: "primeira" as const }])).toBeNull();
  });

  it("com uma mensalidade vencida, a troca nova espera: vale a mais antiga, e só mensalidade vencida conta (RF50)", () => {
    const vencida = (vencimento: string, extra: Partial<{ tipo: "primeira" | "mensalidade"; status: "vencida" | "paga" | "pendente" }> = {}) => ({
      tipo: "mensalidade" as const,
      status: "vencida" as const,
      vencimento,
      ...extra,
    });
    expect(mensalidadeVencida([vencida("2027-02-25"), vencida("2027-01-25")])?.vencimento).toBe("2027-01-25");
    expect(mensalidadeVencida([vencida("2027-01-25", { status: "paga" }), vencida("2027-02-25", { status: "pendente" })])).toBeNull();
    expect(mensalidadeVencida([vencida("2026-12-27", { tipo: "primeira" })])).toBeNull();
    expect(mensalidadeVencida([])).toBeNull();
  });

  it("o prazo de 7 dias conta no calendário de São Paulo, com o 7º dia dentro", () => {
    // 01h30 de 26/12 em UTC ainda é 25/12 em São Paulo: o prazo vai até 01/01
    expect(ultimoDiaDoArrependimento("2026-12-26T01:30:00Z")).toBe("2027-01-01");
    const pago = { valor_centavos: 54_805, paga_em: "2026-12-26T01:30:00Z", status: "paga", contestada_em: null } as const;
    expect(reembolsoSeCancelar(pago, "2026-12-26")).toEqual({ valor_centavos: 54_805, ja_devolvido: false });
    expect(reembolsoSeCancelar(pago, "2027-01-01")).toEqual({ valor_centavos: 54_805, ja_devolvido: false });
    expect(reembolsoSeCancelar(pago, "2027-01-02")).toBeNull();
    expect(reembolsoSeCancelar(null, "2026-12-26")).toBeNull();
    expect(reembolsoSeCancelar({ ...pago, paga_em: null }, "2026-12-26")).toBeNull();
  });

  it("contestado no cartão, nada volta pelo cancelamento; já devolvido, não volta de novo, mesmo depois do prazo", () => {
    const pago = { valor_centavos: 54_805, paga_em: "2026-12-26T01:30:00Z", status: "paga", contestada_em: null } as const;
    expect(reembolsoSeCancelar({ ...pago, contestada_em: "2026-12-27T10:00:00Z" }, "2026-12-28")).toBeNull();
    expect(reembolsoSeCancelar({ ...pago, status: "estornada" }, "2027-03-01")).toEqual({ valor_centavos: 54_805, ja_devolvido: true });
    expect(reembolsoSeCancelar({ ...pago, status: "cancelada" }, "2026-12-28")).toBeNull();
  });

  it("o pagamento que conta é o que fechou a venda, como no servidor: a 1ª cobrança paga mais antiga, sem nada a conferir", () => {
    type Pago = Parameters<typeof reembolsoDaVenda>[0][number];
    const c = (parte: Partial<Pago> = {}): Pago => ({
      tipo: "primeira",
      status: "paga",
      conferir: null,
      paga_em: "2026-12-26T01:30:00Z",
      valor_centavos: 54_805,
      forma: "pix",
      contestada_em: null,
      ...parte,
    });
    expect(reembolsoDaVenda([c({ paga_em: "2026-12-27T10:00:00Z", valor_centavos: 61_990, conferir: "dobro" }), c()], "2026-12-28")).toEqual({
      valor_centavos: 54_805,
      forma: "pix",
      ja_devolvido: false,
    });
    expect(reembolsoDaVenda([c({ paga_em: "2026-12-27T10:00:00Z", valor_centavos: 61_990 }), c()], "2026-12-28")?.valor_centavos).toBe(54_805);
    expect(reembolsoDaVenda([c({ forma: "cartao" })], "2026-12-28")).toMatchObject({ forma: "cartao" });
    expect(reembolsoDaVenda([c({ status: "estornada" })], "2027-03-01")).toMatchObject({ ja_devolvido: true });
    // A mensalidade paga não é o pagamento da venda, e sem pagamento nada volta
    expect(reembolsoDaVenda([c({ tipo: "mensalidade" })], "2026-12-28")).toBeNull();
    expect(reembolsoDaVenda([], "2026-12-28")).toBeNull();
  });

  it("uma devolução antiga não esconde o pagamento que vale hoje (o servidor usa a mesma regra)", () => {
    type Pago = Parameters<typeof pagamentoQueFechou>[0][number];
    const c = (parte: Partial<Pago> & { valor_centavos?: number } = {}) => ({
      tipo: "primeira" as const,
      status: "paga" as const,
      conferir: null,
      paga_em: "2026-12-20T13:00:00Z",
      valor_centavos: 54_805,
      forma: "pix" as const,
      contestada_em: null,
      ...parte,
    });
    const devolvida = c({ status: "estornada", paga_em: "2026-12-10T13:00:00Z", valor_centavos: 61_990 });
    const paga = c({ paga_em: "2026-12-22T13:00:00Z" });
    // Devolvida primeiro, paga de novo depois: vale a paga, e ela ainda está no prazo
    expect(pagamentoQueFechou([devolvida, paga])).toBe(paga);
    expect(reembolsoDaVenda([devolvida, paga], "2026-12-28")).toEqual({ valor_centavos: 54_805, forma: "pix", ja_devolvido: false });
    // Só devolvidas: a última
    const outra = c({ status: "estornada", paga_em: "2026-12-15T13:00:00Z", valor_centavos: 50_000 });
    expect(pagamentoQueFechou([outra, devolvida])).toBe(outra);
    expect(reembolsoDaVenda([outra, devolvida], "2027-03-01")).toEqual({ valor_centavos: 50_000, forma: "pix", ja_devolvido: true });
    // Duas pagas valendo: a mais antiga, que fechou a venda
    const depois = c({ paga_em: "2026-12-23T13:00:00Z", valor_centavos: 70_000 });
    expect(pagamentoQueFechou([depois, paga])).toBe(paga);
    // A conferir e a cancelada não fecham a venda
    expect(pagamentoQueFechou([c({ conferir: "antigo" }), c({ status: "cancelada" })])).toBeNull();
  });

  it("o cliente não escolhe mensalidade em aberto como motivo; a equipe escolhe", () => {
    expect(motivosDoCancelamento("cliente")).not.toContain("inadimplencia");
    expect(motivosDoCancelamento("equipe")).toContain("inadimplencia");
    expect(motivosDoCancelamento("cliente")).toContain("outro");
    expect(ehMotivoDoCancelamento("preco")).toBe(true);
    expect(ehMotivoDoCancelamento("toString")).toBe(false);
    expect(ehMotivoDoCancelamento(42)).toBe(false);
  });
});
