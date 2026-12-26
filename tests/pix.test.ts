import { describe, expect, it } from "vitest";
import {
  cancelarPixDeOutraCotacao,
  gerarCobranca,
  programarMensalidade,
  type Asaas,
  type BancoDeCobrancas,
  type CartaoDoPagamento,
  type CobrancaParaGravar,
  type CobrancaRecusada,
  type VendaParaProgramar,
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
    forma: "pix",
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
    cartao_bandeira: null,
    cartao_final: null,
    comprovante: null,
    contestada_em: null,
    valor_esperado_centavos: null,
    diferenca_acertada_em: null,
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
    /** O Asaas não devolve a página de pagamento do cartão */
    semLink?: boolean;
    /** O cartão com que a primeira cobrança foi paga, ou um erro do Asaas ao ler */
    cartao?: CartaoDoPagamento | "falha";
    /** O que o banco responde ao gravar, conferido com a negociação travada */
    recusa?: CobrancaRecusada;
    /** A cotação mais recente da negociação no banco */
    ultima?: string;
    /** Assinaturas que o Asaas ainda tem com a referência da venda */
    sobras?: string[];
    /** O Asaas não apaga a assinatura */
    apagarFalha?: boolean;
    /** Outra operação da venda está no Asaas */
    ocupada?: boolean;
  } = {},
) {
  const chamadas: string[] = [];
  const gravados: CobrancaParaGravar[] = [];
  const clientes: Parameters<Asaas["criarCliente"]>[0][] = [];
  let existentes = opcoes.existentes ?? [];
  const asaas: Asaas = {
    acharCliente: async (referencia) => (chamadas.push(`achar cliente ${referencia}`), opcoes.clienteDaNegociacao ?? null),
    criarCliente: async (c) => (clientes.push(c), chamadas.push(`criar cliente ${c.nome} ${c.cpf} ${c.referencia}`), "cus_novo"),
    trocarCpf: async (id, cpf) => void chamadas.push(`trocar cpf ${id} ${cpf}`),
    atualizarCliente: async (id) => void chamadas.push(`atualizar cliente ${id}`),
    criarCobranca: async (p) => (
      chamadas.push(`criar ${p.forma} ${p.cliente} ${p.valor_centavos} ${p.vencimento}`),
      { id: "pay_novo", link: opcoes.semLink ? null : "https://sandbox.asaas.com/i/novo" }
    ),
    // RF57: o pagamento no cartão tem os testes dele (cartao.test.ts)
    situacaoNoAsaas: async () => "PENDING",
    pagarComCartao: async () => ({ status: "CONFIRMED" }),
    lerQrCode: async (id) => {
      chamadas.push(`ler qr ${id}`);
      if (opcoes.qrFalha) throw new Error("sem chave Pix");
      return { copia_e_cola: "000201novo", imagem: "iVBORnovo" };
    },
    lerCartao: async (id) => {
      chamadas.push(`ler cartao ${id}`);
      if (opcoes.cartao === "falha") throw new Error("o Asaas não respondeu");
      return opcoes.cartao ?? { token: null, bandeira: null, final: null };
    },
    cancelar: async (id) => void chamadas.push(`cancelar ${id}`),
    criarAssinatura: async (a) => (
      chamadas.push(`criar assinatura ${a.forma} ${a.cliente} ${a.valor_centavos} ${a.primeiro_vencimento}${a.cartao ? ` com ${a.cartao.token} ${a.cartao.ip}` : ""}`),
      { id: "sub_nova", automatica: a.cartao !== null }
    ),
    pagamentosDaAssinatura: async () => [{ id: "pay_mes1", value: 248.05, dueDate: "2027-01-25", status: "PENDING", invoiceUrl: null }],
    mudarValorDaAssinatura: async (id, valor) => void chamadas.push(`mudar valor ${id} ${valor}`),
    apagarAssinatura: async (id) => {
      chamadas.push(`apagar assinatura ${id}`);
      if (opcoes.apagarFalha) throw new Error("o Asaas não respondeu");
    },
    assinaturasDaVenda: async (referencia) => (chamadas.push(`procurar assinaturas ${referencia}`), opcoes.sobras ?? []),
    devolverPagamento: async (id) => (chamadas.push(`devolver ${id}`), "devolvido" as const),
  };
  const banco: BancoDeCobrancas = {
    pixDaNegociacao: async () => existentes,
    ultimaCotacao: async () => opcoes.ultima ?? "cot-1",
    registrarCobranca: async (p) => {
      if (opcoes.recusa === "repetido") existentes = [cobranca({ id: "cob-outro", asaas_id: "pay_outro" })];
      if (opcoes.recusa) return { recusa: opcoes.recusa };
      gravados.push(p);
      return { id: "cob-nova" };
    },
    cancelarNoBanco: async (id, autor) => void chamadas.push(`cancelar no banco ${id} por ${autor ?? "cliente"}`),
    vendaParaProgramar: async () => null,
    registrarAssinatura: async () => true,
    reservar: async (negociacao, operacao) => (chamadas.push(`reservar ${negociacao} ${operacao}`), opcoes.ocupada ? null : "res-1"),
    liberar: async (negociacao, reserva) => void chamadas.push(`liberar ${negociacao} ${reserva}`),
  };
  return { asaas, banco, chamadas, gravados, clientes };
}

const pedido = (parte: Partial<Parameters<typeof gerarCobranca>[1]> = {}): Parameters<typeof gerarCobranca>[1] => ({
  negociacao: NEGOCIACAO,
  cotacao: cotacao(),
  ultima: true,
  plano: "essencial",
  forma: "pix",
  cpf: "52998224725",
  hoje: HOJE,
  autor: null,
  avancar: true,
  ip: null,
  ...parte,
});

const NO_CARTAO = { forma: "cartao", ip: "200.10.20.30" } as const;

describe("gerar a cobrança no Pix (RF44)", () => {
  it("cobra a adesão e a 1ª mensalidade do retrato, vence em 2 dias e cria o cliente com o CPF", async () => {
    const { asaas, banco, chamadas, gravados } = montar();
    const r = await gerarCobranca({ asaas, banco }, pedido());
    expect(r).toMatchObject({ situacao: "gerada", nova: true, cobranca: { valor_centavos: 54_805, vencimento: "2026-12-27", pix_copia_e_cola: "000201novo" } });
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
    await gerarCobranca({ asaas, banco }, pedido({ cotacao: cotacao("2026-12-26") }));
    expect(gravados[0]?.vencimento).toBe("2026-12-26");
  });

  it("acha o cliente do Asaas pela negociação, nunca pelo CPF: o CPF de outra pessoa não leva o Pix para o cadastro dela", async () => {
    const { asaas, banco, chamadas } = montar({ clienteDaNegociacao: { id: "cus_antigo", cpf: "52998224725" } });
    await gerarCobranca({ asaas, banco }, pedido());
    expect(chamadas).toEqual(["achar cliente neg-1", "criar pix cus_antigo 54805 2026-12-27", "ler qr pay_novo"]);
  });

  it("o CPF corrigido numa nova tentativa troca o CPF do cliente que a anterior criou", async () => {
    const { asaas, banco, chamadas } = montar({ clienteDaNegociacao: { id: "cus_antigo", cpf: "11144477735" } });
    await gerarCobranca({ asaas, banco }, pedido());
    expect(chamadas.slice(0, 3)).toEqual(["achar cliente neg-1", "trocar cpf cus_antigo 52998224725", "criar pix cus_antigo 54805 2026-12-27"]);
  });

  it("negociação que já tem cliente no Asaas não pede o CPF de novo", async () => {
    const { asaas, banco, chamadas } = montar();
    const r = await gerarCobranca({ asaas, banco }, pedido({ negociacao: { ...NEGOCIACAO, asaas_cliente: "cus_da_negociacao" }, cpf: null }));
    expect(r.situacao).toBe("gerada");
    expect(chamadas[0]).toBe("criar pix cus_da_negociacao 54805 2026-12-27");
  });

  it("sem cliente no Asaas e sem CPF, pede o CPF antes de falar com o Asaas", async () => {
    const { asaas, banco, chamadas } = montar();
    expect(await gerarCobranca({ asaas, banco }, pedido({ cpf: null }))).toEqual({ situacao: "erro", motivo: "precisa_cpf" });
    expect(chamadas).toEqual([]);
  });

  it("reaproveita o Pix pendente do mesmo plano e da mesma cotação", async () => {
    const { asaas, banco, chamadas } = montar({ existentes: [cobranca({})] });
    const r = await gerarCobranca({ asaas, banco }, pedido());
    expect(r).toMatchObject({ situacao: "gerada", nova: false, cobranca: { asaas_id: "pay_velho" } });
    expect(chamadas).toEqual([]);
  });

  it("trocar de plano cancela o Pix pendente, no Asaas e no banco, antes de gerar o novo", async () => {
    const { asaas, banco, chamadas, gravados } = montar({ existentes: [cobranca({})] });
    const r = await gerarCobranca({ asaas, banco }, pedido({ plano: "completo", autor: "vendedora-1" }));
    expect(r).toMatchObject({ situacao: "gerada", nova: true, cobranca: { valor_centavos: 61_990 } });
    expect(chamadas.slice(0, 2)).toEqual(["cancelar pay_velho", "cancelar no banco pay_velho por vendedora-1"]);
    expect(gravados[0]?.autor).toBe("vendedora-1");
  });

  it("o Pix vencido sai do Asaas antes do novo nascer: o cliente não paga os dois", async () => {
    const { asaas, banco, chamadas } = montar({ existentes: [cobranca({ status: "vencida", vencimento: "2026-12-24" })] });
    const r = await gerarCobranca({ asaas, banco }, pedido());
    expect(r).toMatchObject({ situacao: "gerada", nova: true });
    expect(chamadas.slice(0, 2)).toEqual(["cancelar pay_velho", "cancelar no banco pay_velho por cliente"]);
  });

  it("reaproveitar o Pix pendente também tira do Asaas um vencido que tenha ficado", async () => {
    const vencido = cobranca({ id: "cob-vencida", asaas_id: "pay_vencido", status: "vencida", vencimento: "2026-12-20" });
    const { asaas, banco, chamadas } = montar({ existentes: [cobranca({}), vencido] });
    const r = await gerarCobranca({ asaas, banco }, pedido());
    expect(r).toMatchObject({ situacao: "gerada", nova: false, cobranca: { asaas_id: "pay_velho" } });
    expect(chamadas).toEqual(["cancelar pay_vencido", "cancelar no banco pay_vencido por cliente"]);
  });

  it("se o Asaas não tira o Pix antigo, o novo não nasce", async () => {
    const m = montar({ existentes: [cobranca({ status: "vencida" })] });
    m.asaas.cancelar = async () => {
      throw new Error("o Asaas não respondeu");
    };
    await expect(gerarCobranca({ asaas: m.asaas, banco: m.banco }, pedido({ plano: "completo" }))).rejects.toThrow("não respondeu");
    expect(m.chamadas.some((c) => c.startsWith("criar "))).toBe(false);
    expect(m.gravados).toEqual([]);
  });

  it("um Pix pendente que já passou do prazo também é trocado por um novo", async () => {
    const { asaas, banco, chamadas } = montar({ existentes: [cobranca({ vencimento: "2026-12-24" })] });
    await gerarCobranca({ asaas, banco }, pedido());
    expect(chamadas[0]).toBe("cancelar pay_velho");
  });

  it("não gera quando a proposta venceu, quando não é a mais recente, com plano fora dela ou já paga", async () => {
    const { asaas, banco, chamadas } = montar();
    expect(await gerarCobranca({ asaas, banco }, pedido({ cotacao: cotacao("2026-12-24") }))).toEqual({ situacao: "erro", motivo: "vencida" });
    expect(await gerarCobranca({ asaas, banco }, pedido({ ultima: false }))).toEqual({ situacao: "erro", motivo: "antiga" });
    expect(await gerarCobranca({ asaas, banco }, pedido({ plano: "premium" }))).toEqual({ situacao: "erro", motivo: "sem_plano" });
    const paga = montar({ existentes: [cobranca({ status: "paga", paga_em: "2026-12-25T14:00:00Z" })] });
    expect(await gerarCobranca({ asaas: paga.asaas, banco: paga.banco }, pedido())).toEqual({ situacao: "erro", motivo: "ja_pago" });
    expect([...chamadas, ...paga.chamadas]).toEqual([]);
  });

  it("sem o QR Code, a cobrança criada no Asaas é cancelada e nada é gravado", async () => {
    const { asaas, banco, chamadas, gravados } = montar({ qrFalha: true });
    expect(await gerarCobranca({ asaas, banco }, pedido())).toEqual({ situacao: "erro", motivo: "sem_qr" });
    expect(chamadas.at(-1)).toBe("cancelar pay_novo");
    expect(gravados).toEqual([]);
  });

  it("dois pedidos ao mesmo tempo: fica o Pix que gravou primeiro, e o outro sai do Asaas", async () => {
    const { asaas, banco, chamadas } = montar({ recusa: "repetido" });
    const r = await gerarCobranca({ asaas, banco }, pedido());
    expect(r).toMatchObject({ situacao: "gerada", nova: false, cobranca: { asaas_id: "pay_outro" } });
    expect(chamadas.at(-1)).toBe("cancelar pay_novo");
  });

  it("a venda paga ou uma cotação nova entre a leitura e a gravação: o banco recusa, e o Pix criado sai do Asaas", async () => {
    for (const recusa of ["ja_pago", "antiga"] as const) {
      const { asaas, banco, chamadas, gravados } = montar({ recusa });
      expect(await gerarCobranca({ asaas, banco }, pedido())).toEqual({ situacao: "erro", motivo: recusa });
      expect(chamadas.at(-1)).toBe("cancelar pay_novo");
      expect(gravados).toEqual([]);
    }
  });
});

describe("a cobrança no cartão (RF48)", () => {
  it("sai sem os dados do cartão, que o cliente digita depois na Pantrex: não lê QR Code e guarda o IP de quem pediu", async () => {
    const { asaas, banco, chamadas, gravados } = montar();
    const r = await gerarCobranca({ asaas, banco }, pedido(NO_CARTAO));
    expect(r).toMatchObject({ situacao: "gerada", nova: true, cobranca: { forma: "cartao", valor_centavos: 54_805 } });
    expect(chamadas).toEqual(["achar cliente neg-1", "criar cliente Carlos Mendes 52998224725 neg-1", "criar cartao cus_novo 54805 2026-12-27"]);
    expect(gravados[0]).toMatchObject({ forma: "cartao", ip: "200.10.20.30", pix_copia_e_cola: null, pix_imagem: null });
    // O IP fica no banco, longe da tela
    expect(r.situacao === "gerada" && "ip" in r.cobranca).toBe(false);
  });

  it("no Pix, o IP não segue, mesmo se vier", async () => {
    const { asaas, banco, chamadas, gravados } = montar();
    await gerarCobranca({ asaas, banco }, pedido({ ip: "200.10.20.30" }));
    expect(chamadas).toContain("criar pix cus_novo 54805 2026-12-27");
    expect(gravados[0]?.ip).toBeNull();
  });

  it("não depende da página do Asaas: sem ela, a cobrança no cartão sai do mesmo jeito (RF57)", async () => {
    const { asaas, banco, chamadas, gravados } = montar({ semLink: true });
    expect(await gerarCobranca({ asaas, banco }, pedido(NO_CARTAO))).toMatchObject({ situacao: "gerada", nova: true, cobranca: { forma: "cartao", link: null } });
    expect(chamadas).not.toContain("cancelar pay_novo");
    expect(gravados).toHaveLength(1);
  });

  it("o cliente nasce no Asaas com o e-mail e o celular do pedido, quando vêm (RF57)", async () => {
    const { asaas, banco, clientes } = montar();
    await gerarCobranca(
      { asaas, banco },
      pedido({ ...NO_CARTAO, negociacao: { ...NEGOCIACAO, cliente_email: "carlos@example.com", cliente_celular: "11987654321" } }),
    );
    expect(clientes).toEqual([{ nome: "Carlos Mendes", cpf: "52998224725", referencia: "neg-1", email: "carlos@example.com", celular: "11987654321" }]);
    // Sem eles, o cadastro sai do mesmo jeito
    const sem = montar();
    await gerarCobranca({ asaas: sem.asaas, banco: sem.banco }, pedido());
    expect(sem.clientes[0]).toMatchObject({ email: null, celular: null });
  });

  it("trocar do Pix para o cartão, no mesmo plano, tira o Pix do Asaas antes: o cliente não paga os dois", async () => {
    const { asaas, banco, chamadas } = montar({ existentes: [cobranca({})] });
    const r = await gerarCobranca({ asaas, banco }, pedido(NO_CARTAO));
    expect(r).toMatchObject({ situacao: "gerada", nova: true, cobranca: { forma: "cartao" } });
    expect(chamadas.slice(0, 2)).toEqual(["cancelar pay_velho", "cancelar no banco pay_velho por cliente"]);
  });

  it("reaproveita a cobrança no cartão pendente do mesmo plano", async () => {
    const noCartao = cobranca({ forma: "cartao", pix_copia_e_cola: null, pix_imagem: null, link: "https://sandbox.asaas.com/i/velho" });
    const { asaas, banco, chamadas } = montar({ existentes: [noCartao] });
    const r = await gerarCobranca({ asaas, banco }, pedido(NO_CARTAO));
    expect(r).toMatchObject({ situacao: "gerada", nova: false, cobranca: { asaas_id: "pay_velho", link: "https://sandbox.asaas.com/i/velho" } });
    expect(chamadas).toEqual([]);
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

const RESERVAR = "reservar neg-1 programar";
const LIBERAR = "liberar neg-1 res-1";

describe("programar a mensalidade (RF44)", () => {
  const venda: VendaParaProgramar = {
    numero: 42,
    asaas_cliente: "cus_1",
    programada: false,
    pago: {
      asaas_id: "pay_pago",
      forma: "pix",
      plano: "essencial",
      plano_nome: "Essencial",
      cotacao_id: "cot-1",
      mensalidade_centavos: 24_805,
      paga_em: "2026-12-26T01:30:00Z",
    },
    ip: null,
  };
  const noCartao = (ip: string | null): VendaParaProgramar => ({ ...venda, pago: { ...venda.pago!, forma: "cartao" }, ip });

  it("cria a assinatura com a mensalidade do plano, no mesmo dia do pagamento no calendário de São Paulo", async () => {
    const { asaas, banco, chamadas } = montar();
    const registradas: unknown[] = [];
    const r = await programarMensalidade(
      { asaas, banco: { ...banco, vendaParaProgramar: async () => venda, registrarAssinatura: async (p) => (registradas.push(p), true) } },
      "neg-1",
    );
    expect(r).toBe("programada");
    // 01h30 de 26/12 em UTC ainda é 25/12 em São Paulo
    expect(chamadas).toEqual([RESERVAR, "procurar assinaturas neg-1", "criar assinatura pix cus_1 24805 2027-01-25", LIBERAR]);
    expect(registradas[0]).toMatchObject({
      reserva: "res-1",
      asaas_id: "sub_nova",
      forma: "pix",
      plano: "essencial",
      cotacao_id: "cot-1",
      valor_centavos: 24_805,
      primeiro_vencimento: "2027-01-25",
      automatica: false,
      cartao_bandeira: null,
      pagamentos: [{ id: "pay_mes1" }],
    });
  });

  it("no cartão, o Asaas cobra sozinho o mesmo cartão: o token e o IP vão para a assinatura, e só a bandeira e o final ficam gravados", async () => {
    const { asaas, banco, chamadas } = montar({ cartao: { token: "tok_abc12345", bandeira: "VISA", final: "2220" } });
    const registradas: Record<string, unknown>[] = [];
    const r = await programarMensalidade(
      { asaas, banco: { ...banco, vendaParaProgramar: async () => noCartao("200.10.20.30"), registrarAssinatura: async (p) => (registradas.push(p), true) } },
      "neg-1",
    );
    expect(r).toBe("programada");
    expect(chamadas).toEqual([
      RESERVAR,
      "procurar assinaturas neg-1",
      "ler cartao pay_pago",
      "criar assinatura cartao cus_1 24805 2027-01-25 com tok_abc12345 200.10.20.30",
      LIBERAR,
    ]);
    expect(registradas[0]).toMatchObject({ forma: "cartao", cartao_bandeira: "VISA", cartao_final: "2220", automatica: true });
    // O token nunca chega ao banco
    expect(JSON.stringify(registradas[0])).not.toContain("tok_abc12345");
  });

  it("no cartão sem o IP ou sem o token, a assinatura sai sem o cartão: cada mês chega com o link", async () => {
    for (const [ip, cartao] of [
      [null, { token: "tok_abc12345", bandeira: "VISA", final: "2220" }],
      ["200.10.20.30", { token: null, bandeira: "MASTERCARD", final: "8275" }],
      ["200.10.20.30", "falha"],
    ] as const) {
      const { asaas, banco, chamadas } = montar({ cartao });
      const registradas: Record<string, unknown>[] = [];
      await programarMensalidade(
        { asaas, banco: { ...banco, vendaParaProgramar: async () => noCartao(ip), registrarAssinatura: async (p) => (registradas.push(p), true) } },
        "neg-1",
      );
      expect(chamadas.at(-2)).toBe("criar assinatura cartao cus_1 24805 2027-01-25");
      expect(registradas[0]).toMatchObject({ forma: "cartao", automatica: false });
    }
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
    expect(chamadas.slice(-2)).toEqual(["apagar assinatura sub_nova", LIBERAR]);
  });

  it("uma tentativa que caiu no meio deixou uma assinatura no Asaas: ela sai antes da nova nascer", async () => {
    const { asaas, banco, chamadas } = montar({ sobras: ["sub_orfa"] });
    expect(await programarMensalidade({ asaas, banco: { ...banco, vendaParaProgramar: async () => venda } }, "neg-1")).toBe("programada");
    expect(chamadas).toEqual([
      RESERVAR,
      "procurar assinaturas neg-1",
      "apagar assinatura sub_orfa",
      "criar assinatura pix cus_1 24805 2027-01-25",
      LIBERAR,
    ]);
  });

  it("se a assinatura que sobrou não sai do Asaas, a nova não nasce: o cliente nunca paga duas", async () => {
    const { asaas, banco, chamadas } = montar({ sobras: ["sub_orfa"], apagarFalha: true });
    await expect(programarMensalidade({ asaas, banco: { ...banco, vendaParaProgramar: async () => venda } }, "neg-1")).rejects.toThrow("não respondeu");
    expect(chamadas).toEqual([RESERVAR, "procurar assinaturas neg-1", "apagar assinatura sub_orfa", LIBERAR]);
  });

  it("com outra programação da venda em andamento, espera: nada é criado", async () => {
    const { asaas, banco, chamadas } = montar({ ocupada: true });
    expect(await programarMensalidade({ asaas, banco: { ...banco, vendaParaProgramar: async () => venda } }, "neg-1")).toBe("em_andamento");
    expect(chamadas).toEqual([RESERVAR]);
  });

  it("outra chamada programou entre a primeira leitura e a reserva: confere de novo e não cria outra", async () => {
    const { asaas, banco, chamadas } = montar();
    let leituras = 0;
    const vendaParaProgramar = async () => (leituras++ === 0 ? venda : { ...venda, programada: true });
    expect(await programarMensalidade({ asaas, banco: { ...banco, vendaParaProgramar } }, "neg-1")).toBe("ja_estava");
    expect(chamadas).toEqual([RESERVAR, LIBERAR]);
  });

  it("o banco falha ao gravar: a assinatura nova sai do Asaas, e o erro sobe", async () => {
    const { asaas, banco, chamadas } = montar();
    const registrarAssinatura = async (): Promise<boolean> => {
      throw new Error("o banco não respondeu");
    };
    await expect(programarMensalidade({ asaas, banco: { ...banco, vendaParaProgramar: async () => venda, registrarAssinatura } }, "neg-1")).rejects.toThrow(
      "não respondeu",
    );
    expect(chamadas.slice(-2)).toEqual(["apagar assinatura sub_nova", LIBERAR]);
  });
});
