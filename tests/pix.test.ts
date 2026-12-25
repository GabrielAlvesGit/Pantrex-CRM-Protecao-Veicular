import { describe, expect, it } from "vitest";
import {
  cancelarPixDeOutraCotacao,
  gerarPix,
  programarMensalidade,
  type Asaas,
  type BancoDeCobrancas,
  type PixParaGravar,
  type PixRecusado,
} from "@/application/cobranca";
import type { Cobranca } from "@/domain/cobranca";
import type { Cotacao } from "@/domain/negociacao";
import type { PlanoCotado, ResultadoOk } from "@/domain/tipos";

const HOJE = "2026-12-25";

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

const resultado = (valida_ate = "2027-01-10"): ResultadoOk => ({
  status: "ok",
  regional: "sp",
  tabela: "t1",
  categoria: "leves",
  faixa: [0, 100_000_00],
  participacao: { tipo: "fixa", bps: null, valor_centavos: 150_000 },
  cobra_rastreador: false,
  adesao_final_centavos: 30_000,
  planos: [plano("essencial", "Essencial", 30_000, 24_805), plano("completo", "Completo", 30_000, 31_990)],
  valida_ate,
});

const cotacao = (valida_ate?: string, id = "cot-1"): Pick<Cotacao, "id" | "status" | "retrato"> => ({
  id,
  status: "ok",
  retrato: { resultado: resultado(valida_ate) } as Cotacao["retrato"],
});

const NEGOCIACAO = { id: "neg-1", numero: 42, cliente_nome: "Carlos Mendes", asaas_cliente: null };

function cobranca(parte: Partial<Cobranca>): Cobranca {
  return {
    id: "cob-velha",
    negociacao_id: "neg-1",
    caso_id: null,
    tipo: "primeira",
    cotacao_id: "cot-1",
    plano: "essencial",
    plano_nome: "Essencial",
    mensalidade_centavos: 24_805,
    asaas_id: "pay_velho",
    valor_centavos: 54_805,
    vencimento: "2026-12-27",
    status: "pendente",
    conferir: null,
    pix_copia_e_cola: "000201velho",
    pix_imagem: "iVBORvelho",
    link: null,
    paga_em: null,
    criada_em: "2026-12-25T10:00:00Z",
    ...parte,
  };
}

/** Um Asaas e um banco de mentira, que anotam cada chamada na ordem */
function montar(
  opcoes: {
    existentes?: Cobranca[];
    clienteDaNegociacao?: { id: string; cpf: string | null } | null;
    qrFalha?: boolean;
    /** O que o banco responde ao gravar, conferido com a negociação travada */
    recusa?: PixRecusado;
    /** A cotação mais recente da negociação no banco */
    ultima?: string;
  } = {},
) {
  const chamadas: string[] = [];
  const gravados: PixParaGravar[] = [];
  let existentes = opcoes.existentes ?? [];
  const asaas: Asaas = {
    acharCliente: async (referencia) => (chamadas.push(`achar cliente ${referencia}`), opcoes.clienteDaNegociacao ?? null),
    criarCliente: async (c) => (chamadas.push(`criar cliente ${c.nome} ${c.cpf} ${c.referencia}`), "cus_novo"),
    trocarCpf: async (id, cpf) => void chamadas.push(`trocar cpf ${id} ${cpf}`),
    criarPix: async (p) => (chamadas.push(`criar pix ${p.cliente} ${p.valor_centavos} ${p.vencimento}`), { id: "pay_novo", link: "https://sandbox.asaas.com/i/novo" }),
    lerQrCode: async (id) => {
      chamadas.push(`ler qr ${id}`);
      if (opcoes.qrFalha) throw new Error("sem chave Pix");
      return { copia_e_cola: "000201novo", imagem: "iVBORnovo" };
    },
    cancelar: async (id) => void chamadas.push(`cancelar ${id}`),
    criarAssinatura: async (a) => (chamadas.push(`criar assinatura ${a.cliente} ${a.valor_centavos} ${a.primeiro_vencimento}`), "sub_nova"),
    pagamentosDaAssinatura: async () => [{ id: "pay_mes1", value: 248.05, dueDate: "2027-01-25", status: "PENDING", invoiceUrl: null }],
    apagarAssinatura: async (id) => void chamadas.push(`apagar assinatura ${id}`),
  };
  const banco: BancoDeCobrancas = {
    pixDaNegociacao: async () => existentes,
    ultimaCotacao: async () => opcoes.ultima ?? "cot-1",
    registrarPix: async (p) => {
      if (opcoes.recusa === "repetido") existentes = [cobranca({ id: "cob-outro", asaas_id: "pay_outro" })];
      if (opcoes.recusa) return { recusa: opcoes.recusa };
      gravados.push(p);
      return { id: "cob-nova" };
    },
    cancelarNoBanco: async (id, autor) => void chamadas.push(`cancelar no banco ${id} por ${autor ?? "cliente"}`),
    vendaParaProgramar: async () => null,
    registrarAssinatura: async () => true,
  };
  return { asaas, banco, chamadas, gravados };
}

const pedido = (parte: Partial<Parameters<typeof gerarPix>[1]> = {}): Parameters<typeof gerarPix>[1] => ({
  negociacao: NEGOCIACAO,
  cotacao: cotacao(),
  ultima: true,
  plano: "essencial",
  cpf: "52998224725",
  hoje: HOJE,
  autor: null,
  avancar: true,
  ...parte,
});

describe("gerar o Pix (RF44)", () => {
  it("cobra a adesão e a 1ª mensalidade do retrato, vence em 2 dias e cria o cliente com o CPF", async () => {
    const { asaas, banco, chamadas, gravados } = montar();
    const r = await gerarPix({ asaas, banco }, pedido());
    expect(r).toMatchObject({ situacao: "gerado", novo: true, pix: { valor_centavos: 54_805, vencimento: "2026-12-27", pix_copia_e_cola: "000201novo" } });
    expect(chamadas).toEqual([
      "achar cliente neg-1",
      "criar cliente Carlos Mendes 52998224725 neg-1",
      "criar pix cus_novo 54805 2026-12-27",
      "ler qr pay_novo",
    ]);
    expect(gravados[0]).toMatchObject({ plano: "essencial", plano_nome: "Essencial", mensalidade_centavos: 24_805, asaas_cliente: "cus_novo", avancar: true, autor: null });
  });

  it("o vencimento não passa da validade da proposta", async () => {
    const { asaas, banco, gravados } = montar();
    await gerarPix({ asaas, banco }, pedido({ cotacao: cotacao("2026-12-26") }));
    expect(gravados[0]?.vencimento).toBe("2026-12-26");
  });

  it("acha o cliente do Asaas pela negociação, nunca pelo CPF: o CPF de outra pessoa não leva o Pix para o cadastro dela", async () => {
    const { asaas, banco, chamadas } = montar({ clienteDaNegociacao: { id: "cus_antigo", cpf: "52998224725" } });
    await gerarPix({ asaas, banco }, pedido());
    expect(chamadas).toEqual(["achar cliente neg-1", "criar pix cus_antigo 54805 2026-12-27", "ler qr pay_novo"]);
  });

  it("o CPF corrigido numa nova tentativa troca o CPF do cliente que a anterior criou", async () => {
    const { asaas, banco, chamadas } = montar({ clienteDaNegociacao: { id: "cus_antigo", cpf: "11144477735" } });
    await gerarPix({ asaas, banco }, pedido());
    expect(chamadas.slice(0, 3)).toEqual(["achar cliente neg-1", "trocar cpf cus_antigo 52998224725", "criar pix cus_antigo 54805 2026-12-27"]);
  });

  it("negociação que já tem cliente no Asaas não pede o CPF de novo", async () => {
    const { asaas, banco, chamadas } = montar();
    const r = await gerarPix({ asaas, banco }, pedido({ negociacao: { ...NEGOCIACAO, asaas_cliente: "cus_da_negociacao" }, cpf: null }));
    expect(r.situacao).toBe("gerado");
    expect(chamadas[0]).toBe("criar pix cus_da_negociacao 54805 2026-12-27");
  });

  it("sem cliente no Asaas e sem CPF, pede o CPF antes de falar com o Asaas", async () => {
    const { asaas, banco, chamadas } = montar();
    expect(await gerarPix({ asaas, banco }, pedido({ cpf: null }))).toEqual({ situacao: "erro", motivo: "precisa_cpf" });
    expect(chamadas).toEqual([]);
  });

  it("reaproveita o Pix pendente do mesmo plano e da mesma cotação", async () => {
    const { asaas, banco, chamadas } = montar({ existentes: [cobranca({})] });
    const r = await gerarPix({ asaas, banco }, pedido());
    expect(r).toMatchObject({ situacao: "gerado", novo: false, pix: { asaas_id: "pay_velho" } });
    expect(chamadas).toEqual([]);
  });

  it("trocar de plano cancela o Pix pendente, no Asaas e no banco, antes de gerar o novo", async () => {
    const { asaas, banco, chamadas, gravados } = montar({ existentes: [cobranca({})] });
    const r = await gerarPix({ asaas, banco }, pedido({ plano: "completo", autor: "vendedora-1" }));
    expect(r).toMatchObject({ situacao: "gerado", novo: true, pix: { valor_centavos: 61_990 } });
    expect(chamadas.slice(0, 2)).toEqual(["cancelar pay_velho", "cancelar no banco pay_velho por vendedora-1"]);
    expect(gravados[0]?.autor).toBe("vendedora-1");
  });

  it("o Pix vencido sai do Asaas antes do novo nascer: o cliente não paga os dois", async () => {
    const { asaas, banco, chamadas } = montar({ existentes: [cobranca({ status: "vencida", vencimento: "2026-12-24" })] });
    const r = await gerarPix({ asaas, banco }, pedido());
    expect(r).toMatchObject({ situacao: "gerado", novo: true });
    expect(chamadas.slice(0, 2)).toEqual(["cancelar pay_velho", "cancelar no banco pay_velho por cliente"]);
  });

  it("reaproveitar o Pix pendente também tira do Asaas um vencido que tenha ficado", async () => {
    const vencido = cobranca({ id: "cob-vencida", asaas_id: "pay_vencido", status: "vencida", vencimento: "2026-12-20" });
    const { asaas, banco, chamadas } = montar({ existentes: [cobranca({}), vencido] });
    const r = await gerarPix({ asaas, banco }, pedido());
    expect(r).toMatchObject({ situacao: "gerado", novo: false, pix: { asaas_id: "pay_velho" } });
    expect(chamadas).toEqual(["cancelar pay_vencido", "cancelar no banco pay_vencido por cliente"]);
  });

  it("se o Asaas não tira o Pix antigo, o novo não nasce", async () => {
    const m = montar({ existentes: [cobranca({ status: "vencida" })] });
    m.asaas.cancelar = async () => {
      throw new Error("o Asaas não respondeu");
    };
    await expect(gerarPix({ asaas: m.asaas, banco: m.banco }, pedido({ plano: "completo" }))).rejects.toThrow("não respondeu");
    expect(m.chamadas.some((c) => c.startsWith("criar pix"))).toBe(false);
    expect(m.gravados).toEqual([]);
  });

  it("um Pix pendente que já passou do prazo também é trocado por um novo", async () => {
    const { asaas, banco, chamadas } = montar({ existentes: [cobranca({ vencimento: "2026-12-24" })] });
    await gerarPix({ asaas, banco }, pedido());
    expect(chamadas[0]).toBe("cancelar pay_velho");
  });

  it("não gera quando a proposta venceu, quando não é a mais recente, com plano fora dela ou já paga", async () => {
    const { asaas, banco, chamadas } = montar();
    expect(await gerarPix({ asaas, banco }, pedido({ cotacao: cotacao("2026-12-24") }))).toEqual({ situacao: "erro", motivo: "vencida" });
    expect(await gerarPix({ asaas, banco }, pedido({ ultima: false }))).toEqual({ situacao: "erro", motivo: "antiga" });
    expect(await gerarPix({ asaas, banco }, pedido({ plano: "premium" }))).toEqual({ situacao: "erro", motivo: "sem_plano" });
    const paga = montar({ existentes: [cobranca({ status: "paga", paga_em: "2026-12-25T14:00:00Z" })] });
    expect(await gerarPix({ asaas: paga.asaas, banco: paga.banco }, pedido())).toEqual({ situacao: "erro", motivo: "ja_pago" });
    expect([...chamadas, ...paga.chamadas]).toEqual([]);
  });

  it("sem o QR Code, a cobrança criada no Asaas é cancelada e nada é gravado", async () => {
    const { asaas, banco, chamadas, gravados } = montar({ qrFalha: true });
    expect(await gerarPix({ asaas, banco }, pedido())).toEqual({ situacao: "erro", motivo: "sem_qr" });
    expect(chamadas.at(-1)).toBe("cancelar pay_novo");
    expect(gravados).toEqual([]);
  });

  it("dois pedidos ao mesmo tempo: fica o Pix que gravou primeiro, e o outro sai do Asaas", async () => {
    const { asaas, banco, chamadas } = montar({ recusa: "repetido" });
    const r = await gerarPix({ asaas, banco }, pedido());
    expect(r).toMatchObject({ situacao: "gerado", novo: false, pix: { asaas_id: "pay_outro" } });
    expect(chamadas.at(-1)).toBe("cancelar pay_novo");
  });

  it("a venda paga ou uma cotação nova entre a leitura e a gravação: o banco recusa, e o Pix criado sai do Asaas", async () => {
    for (const recusa of ["ja_pago", "antiga"] as const) {
      const { asaas, banco, chamadas, gravados } = montar({ recusa });
      expect(await gerarPix({ asaas, banco }, pedido())).toEqual({ situacao: "erro", motivo: recusa });
      expect(chamadas.at(-1)).toBe("cancelar pay_novo");
      expect(gravados).toEqual([]);
    }
  });
});

describe("cotação nova (RF44)", () => {
  it("tira do Asaas o Pix em aberto das cotações anteriores, o vencido também", async () => {
    const vencido = cobranca({ id: "cob-vencida", asaas_id: "pay_vencido", status: "vencida", vencimento: "2026-12-20" });
    const { asaas, banco, chamadas } = montar({
      existentes: [cobranca({}), vencido, cobranca({ id: "cob-c", asaas_id: "pay_c", status: "cancelada" })],
      ultima: "cot-2",
    });
    expect(await cancelarPixDeOutraCotacao({ asaas, banco }, { negociacao: "neg-1", autor: "vendedora-1" })).toBe(2);
    expect(chamadas).toEqual([
      "cancelar pay_velho",
      "cancelar no banco pay_velho por vendedora-1",
      "cancelar pay_vencido",
      "cancelar no banco pay_vencido por vendedora-1",
    ]);
  });

  it("o Pix da cotação mais recente no banco fica, e sem Pix em aberto ninguém fala com o Asaas", async () => {
    const daNova = cobranca({ id: "cob-nova", asaas_id: "pay_danova", cotacao_id: "cot-2" });
    const { asaas, banco, chamadas } = montar({ existentes: [daNova, cobranca({ status: "cancelada" })], ultima: "cot-2" });
    expect(await cancelarPixDeOutraCotacao({ asaas, banco }, { negociacao: "neg-1", autor: null })).toBe(0);
    expect(chamadas).toEqual([]);
  });
});

describe("programar a mensalidade (RF44)", () => {
  const venda = { numero: 42, asaas_cliente: "cus_1", programada: false, pago: { plano_nome: "Essencial", mensalidade_centavos: 24_805, paga_em: "2026-12-26T01:30:00Z" } };

  it("cria a assinatura com a mensalidade do plano, no mesmo dia do pagamento no calendário de São Paulo", async () => {
    const { asaas, banco, chamadas } = montar();
    const registradas: unknown[] = [];
    const r = await programarMensalidade(
      { asaas, banco: { ...banco, vendaParaProgramar: async () => venda, registrarAssinatura: async (p) => (registradas.push(p), true) } },
      "neg-1",
    );
    expect(r).toBe("programada");
    // 01h30 de 26/12 em UTC ainda é 25/12 em São Paulo
    expect(chamadas).toEqual(["criar assinatura cus_1 24805 2027-01-25"]);
    expect(registradas[0]).toMatchObject({ asaas_id: "sub_nova", valor_centavos: 24_805, primeiro_vencimento: "2027-01-25", pagamentos: [{ id: "pay_mes1" }] });
  });

  it("já programada, ou sem pagamento, não chama o Asaas", async () => {
    const { asaas, banco, chamadas } = montar();
    expect(await programarMensalidade({ asaas, banco: { ...banco, vendaParaProgramar: async () => ({ ...venda, programada: true }) } }, "neg-1")).toBe("ja_estava");
    expect(await programarMensalidade({ asaas, banco: { ...banco, vendaParaProgramar: async () => ({ ...venda, pago: null }) } }, "neg-1")).toBe("sem_pagamento");
    expect(await programarMensalidade({ asaas, banco }, "neg-1")).toBe("sem_pagamento");
    expect(chamadas).toEqual([]);
  });

  it("duas programações ao mesmo tempo deixam uma assinatura só: a segunda é apagada no Asaas", async () => {
    const { asaas, banco, chamadas } = montar();
    const r = await programarMensalidade({ asaas, banco: { ...banco, vendaParaProgramar: async () => venda, registrarAssinatura: async () => false } }, "neg-1");
    expect(r).toBe("ja_estava");
    expect(chamadas.at(-1)).toBe("apagar assinatura sub_nova");
  });
});
