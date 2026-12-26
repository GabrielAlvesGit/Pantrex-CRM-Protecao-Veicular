import { describe, expect, it } from "vitest";
import { cancelarProtecao, desfazerTroca, trocarPlano, type BancoDaProtecao } from "@/application/protecao";
import type { Assinatura, Cobranca, PagamentoDaVenda } from "@/domain/cobranca";
import type { Cotacao } from "@/domain/negociacao";
import type { PlanoCotado, ResultadoOk } from "@/domain/tipos";

const HOJE = "2027-02-10";

const ASSINATURA: Assinatura = {
  negociacao_id: "neg-1",
  asaas_id: "sub_1",
  plano: "essencial",
  cotacao_id: "cot-1",
  plano_nome: "Essencial",
  valor_centavos: 24_805,
  primeiro_vencimento: "2027-01-26",
  forma: "pix",
  cartao_bandeira: null,
  cartao_final: null,
  automatica: false,
  cancelada_em: null,
  quem_cancelou: null,
  cancelada_por: null,
  motivo_do_cancelamento: null,
  detalhe_do_cancelamento: null,
  vale_ate: null,
  reembolso_centavos: null,
  troca_plano: null,
  troca_plano_nome: null,
  troca_valor_centavos: null,
  troca_cotacao_id: null,
  troca_pedida_em: null,
  troca_quem: null,
  troca_autor: null,
  criada_em: "2026-12-26T13:00:00Z",
};

/** A troca para o Completo, pedida pelo cliente e ainda sem valer */
const COM_TROCA: Assinatura = {
  ...ASSINATURA,
  troca_plano: "completo",
  troca_plano_nome: "Completo",
  troca_valor_centavos: 31_990,
  troca_cotacao_id: "cot-2",
  troca_pedida_em: "2027-02-08T12:00:00Z",
  troca_quem: "cliente",
};

/** O pagamento que fechou a venda: pago em 05/02, no calendário de São Paulo. O prazo vai até 12/02 */
const PAGO: PagamentoDaVenda = {
  asaas_id: "pay_1",
  forma: "pix",
  valor_centavos: 54_805,
  paga_em: "2027-02-05T15:00:00Z",
  status: "paga",
  contestada_em: null,
};

const plano = (codigo: string, nome: string, mensalidade: number): PlanoCotado => ({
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
  adesao_original_centavos: 30_000,
  adesao_final_centavos: 30_000,
});

const cotacao = (valida_ate = "2027-02-15"): Pick<Cotacao, "id" | "status" | "retrato"> => ({
  id: "cot-2",
  status: "ok",
  retrato: {
    resultado: {
      status: "ok",
      planos: [plano("essencial", "Essencial", 24_805), plano("completo", "Completo", 31_990), plano("premium", "Premium", 39_990)],
      valida_ate,
    } as ResultadoOk,
  } as Cotacao["retrato"],
});

const DEVOLUCAO = "Pantrex: proteção cancelada em até 7 dias do pagamento";
const RESERVAR = (operacao: string) => `reservar neg-1 ${operacao}`;
const LIBERAR = "liberar neg-1 res-1";
const valor = (centavos: number, nome: string) => `mudar valor sub_1 ${centavos} Pantrex, mensalidade do plano ${nome} (pedido 42)`;

/** Um Asaas e um banco de mentira, que anotam cada chamada na ordem */
function montar(
  opcoes: {
    assinatura?: Assinatura | null;
    pagamento?: PagamentoDaVenda | null;
    /** Outra operação da venda está no Asaas */
    ocupada?: boolean;
    cancelar?: Awaited<ReturnType<BancoDaProtecao["cancelarProtecao"]>> | "falha";
    trocar?: Awaited<ReturnType<BancoDaProtecao["trocarPlano"]>> | "falha";
    desfazer?: Awaited<ReturnType<BancoDaProtecao["desfazerTroca"]>> | "falha";
    /** As mensalidades vencidas da venda, como o banco conta */
    vencidas?: Pick<Cobranca, "tipo" | "status" | "valor_centavos" | "plano_nome" | "vencimento">[];
    /** O Asaas não responde a apagar nem a mudar o valor */
    asaasFalha?: boolean;
    devolverFalha?: boolean;
    /** O Asaas não respondeu à devolução, e não deu para ver se ela saiu */
    devolverSemConfirmacao?: boolean;
    sobrasFalha?: boolean;
    /** O que o Asaas acha de assinaturas ainda ativas com a referência da venda */
    sobras?: string[];
  } = {},
) {
  const chamadas: string[] = [];
  const gravados: Record<string, unknown>[] = [];
  const asaas = {
    apagarAssinatura: async (id: string) => {
      chamadas.push(`apagar assinatura ${id}`);
      if (opcoes.asaasFalha) throw new Error("o Asaas não respondeu");
    },
    mudarValorDaAssinatura: async (id: string, valor: number, descricao: string) => {
      chamadas.push(`mudar valor ${id} ${valor} ${descricao}`);
      if (opcoes.asaasFalha) throw new Error("o Asaas não respondeu");
    },
    assinaturasDaVenda: async (referencia: string) => {
      chamadas.push(`procurar assinaturas ${referencia}`);
      if (opcoes.sobrasFalha) throw new Error("o Asaas não respondeu");
      return opcoes.sobras ?? ["sub_1"];
    },
    devolverPagamento: async (pagamento: string, descricao: string) => {
      chamadas.push(`devolver ${pagamento} ${descricao}`);
      if (opcoes.devolverFalha) throw new Error("saldo insuficiente para devolver");
      return opcoes.devolverSemConfirmacao ? ("sem_confirmacao" as const) : ("devolvido" as const);
    },
  };
  const banco: BancoDaProtecao = {
    reservar: async (negociacao, operacao) => {
      chamadas.push(`reservar ${negociacao} ${operacao}`);
      return opcoes.ocupada ? null : "res-1";
    },
    liberar: async (negociacao, reserva) => {
      chamadas.push(`liberar ${negociacao} ${reserva}`);
    },
    assinaturaDaVenda: async () => (opcoes.assinatura === undefined ? ASSINATURA : opcoes.assinatura),
    pagamentoDaVenda: async () => opcoes.pagamento ?? null,
    mensalidadesVencidas: async () => opcoes.vencidas ?? [],
    cancelarProtecao: async (p) => {
      chamadas.push(`cancelar no banco ${p.negociacao_id} ${p.quem} ${p.motivo} ${p.reserva}`);
      gravados.push(p);
      if (opcoes.cancelar === "falha") throw new Error("o banco não respondeu");
      return opcoes.cancelar ?? { vale_ate: p.reembolso_centavos ? HOJE : "2027-02-25" };
    },
    trocarPlano: async (p) => {
      chamadas.push(`trocar no banco ${p.negociacao_id} ${p.cotacao_id} ${p.plano} ${p.valor_centavos} ${p.quem} ${p.reserva}`);
      gravados.push(p);
      if (opcoes.trocar === "falha") throw new Error("o banco não respondeu");
      return opcoes.trocar ?? "pedida";
    },
    desfazerTroca: async (p) => {
      chamadas.push(`desfazer no banco ${p.negociacao_id} ${p.quem} ${p.reserva}`);
      gravados.push(p);
      if (opcoes.desfazer === "falha") throw new Error("o banco não respondeu");
      return opcoes.desfazer ?? "desfeita";
    },
  };
  return { deps: { asaas, banco }, chamadas, gravados };
}

const cancelamento = (parte: Partial<Parameters<typeof cancelarProtecao>[1]> = {}): Parameters<typeof cancelarProtecao>[1] => ({
  negociacao: "neg-1",
  quem: "cliente",
  autor: null,
  motivo: "preco",
  detalhe: "",
  hoje: HOJE,
  ...parte,
});

describe("cancelar a proteção (RF49)", () => {
  it("tira a assinatura do Asaas antes de gravar, com a venda reservada do começo ao fim", async () => {
    const { deps, chamadas, gravados } = montar();
    expect(await cancelarProtecao(deps, cancelamento())).toEqual({ situacao: "cancelada", vale_ate: "2027-02-25", reembolso: null });
    expect(chamadas).toEqual([
      RESERVAR("cancelar"),
      "apagar assinatura sub_1",
      "procurar assinaturas neg-1",
      "cancelar no banco neg-1 cliente preco res-1",
      LIBERAR,
    ]);
    expect(gravados[0]).toMatchObject({ reembolso_centavos: null });
  });

  it("apaga também a assinatura que uma tentativa antiga deixou no Asaas: o cliente não paga duas vezes", async () => {
    const { deps, chamadas } = montar({ sobras: ["sub_1", "sub_velha"] });
    await cancelarProtecao(deps, cancelamento());
    expect(chamadas.filter((c) => c.startsWith("apagar"))).toEqual(["apagar assinatura sub_1", "apagar assinatura sub_velha"]);
  });

  it("se não der para procurar as sobras, o cancelamento segue: a assinatura principal já saiu", async () => {
    const { deps, chamadas } = montar({ sobrasFalha: true });
    expect(await cancelarProtecao(deps, cancelamento())).toMatchObject({ situacao: "cancelada" });
    expect(chamadas.filter((c) => c.startsWith("procurar"))).toHaveLength(3);
  });

  it("se o Asaas falha, nada é gravado, a reserva é liberada e repetir é seguro", async () => {
    const { deps, chamadas } = montar({ asaasFalha: true });
    await expect(cancelarProtecao(deps, cancelamento())).rejects.toThrow("não respondeu");
    expect(chamadas).toEqual([RESERVAR("cancelar"), "apagar assinatura sub_1", LIBERAR]);
  });

  it("com outra mudança da venda em andamento no Asaas, espera: nada é feito", async () => {
    const { deps, chamadas } = montar({ ocupada: true });
    expect(await cancelarProtecao(deps, cancelamento())).toEqual({ situacao: "erro", motivo: "ocupada" });
    expect(chamadas).toEqual([RESERVAR("cancelar")]);
  });

  it("o cliente não escolhe mensalidade em aberto como motivo, e um motivo inventado não passa", async () => {
    const { deps, chamadas } = montar();
    expect(await cancelarProtecao(deps, cancelamento({ motivo: "inadimplencia" }))).toEqual({ situacao: "erro", motivo: "motivo" });
    expect(await cancelarProtecao(deps, cancelamento({ motivo: "toString" as never }))).toEqual({ situacao: "erro", motivo: "motivo" });
    expect(chamadas).toEqual([]);
  });

  it("a equipe cancela por mensalidade em aberto, sempre com quem cancelou", async () => {
    const { deps, gravados } = montar();
    await cancelarProtecao(deps, cancelamento({ quem: "equipe", autor: "vendedora-1", motivo: "inadimplencia" }));
    expect(gravados[0]).toMatchObject({ quem: "equipe", autor: "vendedora-1", motivo: "inadimplencia" });
    await expect(cancelarProtecao(deps, cancelamento({ quem: "equipe", autor: null }))).rejects.toThrow("falta quem cancelou");
  });

  it("pelo cliente, o autor nunca vai, e o detalhe vai sem espaços nas pontas e com até 500 caracteres", async () => {
    const { deps, gravados } = montar();
    await cancelarProtecao(deps, cancelamento({ autor: "alguem", detalhe: `  ${"a".repeat(600)}  ` }));
    expect(gravados[0]).toMatchObject({ autor: null, detalhe: "a".repeat(500) });
  });

  it("sem mensalidade programada, ou já cancelada, não fala com o Asaas", async () => {
    const sem = montar({ assinatura: null });
    expect(await cancelarProtecao(sem.deps, cancelamento())).toEqual({ situacao: "erro", motivo: "sem_assinatura" });
    const ja = montar({ assinatura: { ...ASSINATURA, cancelada_em: "2027-02-01T10:00:00Z" } });
    expect(await cancelarProtecao(ja.deps, cancelamento())).toEqual({ situacao: "erro", motivo: "ja_cancelada" });
    expect(sem.chamadas).toEqual([RESERVAR("cancelar"), LIBERAR]);
    expect(ja.chamadas).toEqual([RESERVAR("cancelar"), LIBERAR]);
  });

  it("dois pedidos ao mesmo tempo: o banco conta que o outro cancelou primeiro", async () => {
    const { deps } = montar({ cancelar: "ja_cancelada" });
    expect(await cancelarProtecao(deps, cancelamento())).toEqual({ situacao: "erro", motivo: "ja_cancelada" });
  });
});

describe("cancelar em até 7 dias do pagamento (RF49)", () => {
  it("devolve o pagamento inteiro antes de tudo, e a proteção acaba hoje", async () => {
    const { deps, chamadas, gravados } = montar({ pagamento: PAGO });
    expect(await cancelarProtecao(deps, cancelamento())).toEqual({
      situacao: "cancelada",
      vale_ate: HOJE,
      reembolso: { valor_centavos: 54_805, ja_devolvido: false },
    });
    expect(chamadas).toEqual([
      RESERVAR("cancelar"),
      `devolver pay_1 ${DEVOLUCAO}`,
      "apagar assinatura sub_1",
      "procurar assinaturas neg-1",
      "cancelar no banco neg-1 cliente preco res-1",
      LIBERAR,
    ]);
    expect(gravados[0]).toMatchObject({ reembolso_centavos: 54_805 });
  });

  it("o 7º dia ainda devolve; o 8º já não, e a proteção vale até o último dia pago", async () => {
    const dia7 = montar({ pagamento: { ...PAGO, paga_em: "2027-02-03T15:00:00Z" } });
    expect(await cancelarProtecao(dia7.deps, cancelamento())).toMatchObject({ reembolso: { valor_centavos: 54_805 } });
    const dia8 = montar({ pagamento: { ...PAGO, paga_em: "2027-02-02T15:00:00Z" } });
    expect(await cancelarProtecao(dia8.deps, cancelamento())).toMatchObject({ vale_ate: "2027-02-25", reembolso: null });
    expect(dia8.chamadas.some((c) => c.startsWith("devolver"))).toBe(false);
  });

  it("o prazo conta no calendário de São Paulo: pago às 23h30 de 02/02, o 8º dia é 10/02", async () => {
    const { deps, chamadas } = montar({ pagamento: { ...PAGO, paga_em: "2027-02-03T02:30:00Z" } });
    expect(await cancelarProtecao(deps, cancelamento())).toMatchObject({ reembolso: null });
    expect(chamadas.some((c) => c.startsWith("devolver"))).toBe(false);
  });

  it("o Asaas recusa a devolução (sem saldo, por exemplo): nada é cancelado, e a proteção segue", async () => {
    const { deps, chamadas } = montar({ pagamento: PAGO, devolverFalha: true });
    await expect(cancelarProtecao(deps, cancelamento())).rejects.toThrow("saldo insuficiente");
    expect(chamadas).toEqual([RESERVAR("cancelar"), `devolver pay_1 ${DEVOLUCAO}`, LIBERAR]);
  });

  it("o Asaas não confirma a devolução: nada é cancelado, e a tela pede para tentar de novo", async () => {
    const { deps, chamadas, gravados } = montar({ pagamento: PAGO, devolverSemConfirmacao: true });
    expect(await cancelarProtecao(deps, cancelamento())).toEqual({ situacao: "erro", motivo: "devolucao_sem_confirmacao" });
    expect(chamadas).toEqual([RESERVAR("cancelar"), `devolver pay_1 ${DEVOLUCAO}`, LIBERAR]);
    expect(gravados).toEqual([]);
  });

  it("devolveu e o passo seguinte falhou: conta que o dinheiro voltou, em vez de dizer que nada mudou", async () => {
    const asaas = montar({ pagamento: PAGO, asaasFalha: true });
    expect(await cancelarProtecao(asaas.deps, cancelamento())).toEqual({ situacao: "erro", motivo: "devolvido_sem_cancelar" });
    expect(asaas.chamadas).toEqual([RESERVAR("cancelar"), `devolver pay_1 ${DEVOLUCAO}`, "apagar assinatura sub_1", LIBERAR]);
    const banco = montar({ pagamento: PAGO, cancelar: "falha" });
    expect(await cancelarProtecao(banco.deps, cancelamento())).toEqual({ situacao: "erro", motivo: "devolvido_sem_cancelar" });
  });

  it("repetir depois da devolução termina o cancelamento sem devolver de novo", async () => {
    const { deps, chamadas, gravados } = montar({ pagamento: { ...PAGO, status: "estornada" } });
    expect(await cancelarProtecao(deps, cancelamento())).toEqual({
      situacao: "cancelada",
      vale_ate: HOJE,
      reembolso: { valor_centavos: 54_805, ja_devolvido: true },
    });
    expect(chamadas.some((c) => c.startsWith("devolver"))).toBe(false);
    expect(gravados[0]).toMatchObject({ reembolso_centavos: 54_805 });
  });

  it("sem a devolução no meio, um erro depois de apagar a assinatura sobe como está", async () => {
    const { deps } = montar({ cancelar: "falha" });
    await expect(cancelarProtecao(deps, cancelamento())).rejects.toThrow("não respondeu");
  });

  it("contestado no banco do cartão: quem devolve é o banco, e o cancelamento segue a regra de sempre", async () => {
    const { deps, chamadas, gravados } = montar({ pagamento: { ...PAGO, forma: "cartao", contestada_em: "2027-02-07T10:00:00Z" } });
    expect(await cancelarProtecao(deps, cancelamento())).toMatchObject({ vale_ate: "2027-02-25", reembolso: null });
    expect(chamadas.some((c) => c.startsWith("devolver"))).toBe(false);
    expect(gravados[0]).toMatchObject({ reembolso_centavos: null });
  });
});

/** Uma mensalidade vencida no valor de hoje, e outra no valor da troca pedida (COM_TROCA) */
const VENCIDA = { tipo: "mensalidade", status: "vencida", valor_centavos: 24_805, plano_nome: "Essencial", vencimento: "2027-01-25" } as const;
const VENCIDA_NA_TROCA = { ...VENCIDA, valor_centavos: 31_990, plano_nome: "Completo" } as const;

const troca = (parte: Partial<Parameters<typeof trocarPlano>[1]> = {}): Parameters<typeof trocarPlano>[1] => ({
  negociacao: { id: "neg-1", numero: 42 },
  cotacao: cotacao(),
  ultima: true,
  plano: "completo",
  hoje: HOJE,
  quem: "cliente",
  autor: null,
  ...parte,
});

describe("pedir a troca de plano (RF50)", () => {
  it("muda o valor no Asaas e depois pede no banco, com o valor do retrato da cotação", async () => {
    const { deps, chamadas } = montar();
    expect(await trocarPlano(deps, troca())).toEqual({ situacao: "pedida", plano_nome: "Completo", valor_centavos: 31_990 });
    expect(chamadas).toEqual([
      RESERVAR("trocar"),
      valor(31_990, "Completo"),
      "trocar no banco neg-1 cot-2 completo 31990 cliente res-1",
      LIBERAR,
    ]);
  });

  it("o plano de hoje, sem troca pedida, não é troca: o Asaas não é chamado", async () => {
    const { deps, chamadas } = montar();
    expect(await trocarPlano(deps, troca({ plano: "essencial" }))).toEqual({ situacao: "igual" });
    expect(chamadas).toEqual([RESERVAR("trocar"), LIBERAR]);
  });

  it("pedir de novo a troca já pedida não muda nada", async () => {
    const { deps, chamadas } = montar({ assinatura: COM_TROCA });
    expect(await trocarPlano(deps, troca())).toEqual({ situacao: "igual" });
    expect(chamadas).toEqual([RESERVAR("trocar"), LIBERAR]);
  });

  it("um pedido novo substitui o anterior; se o banco falha, o Asaas volta ao valor pedido antes", async () => {
    const { deps, chamadas } = montar({ assinatura: COM_TROCA, trocar: "falha" });
    await expect(trocarPlano(deps, troca({ plano: "premium" }))).rejects.toThrow("não respondeu");
    expect(chamadas).toEqual([
      RESERVAR("trocar"),
      valor(39_990, "Premium"),
      "trocar no banco neg-1 cot-2 premium 39990 cliente res-1",
      valor(31_990, "Completo"),
      LIBERAR,
    ]);
  });

  it("escolher o plano de hoje com uma troca pedida desfaz a troca", async () => {
    const { deps, chamadas } = montar({ assinatura: COM_TROCA, trocar: "desfeita" });
    expect(await trocarPlano(deps, troca({ plano: "essencial" }))).toEqual({ situacao: "desfeita", plano_nome: "Essencial", valor_centavos: 24_805 });
    expect(chamadas).toEqual([RESERVAR("trocar"), valor(24_805, "Essencial"), "trocar no banco neg-1 cot-2 essencial 24805 cliente res-1", LIBERAR]);
  });

  it("não troca com proposta vencida, antiga ou plano fora dela, e nem reserva a venda", async () => {
    const { deps, chamadas } = montar();
    expect(await trocarPlano(deps, troca({ cotacao: cotacao("2027-02-09") }))).toEqual({ situacao: "erro", motivo: "vencida" });
    expect(await trocarPlano(deps, troca({ ultima: false }))).toEqual({ situacao: "erro", motivo: "antiga" });
    expect(await trocarPlano(deps, troca({ plano: "ouro" }))).toEqual({ situacao: "erro", motivo: "sem_plano" });
    expect(chamadas).toEqual([]);
  });

  it("não troca com a proteção cancelada ou sem mensalidade: o Asaas não é chamado", async () => {
    const cancelada = montar({ assinatura: { ...ASSINATURA, cancelada_em: "2027-02-01T10:00:00Z" } });
    expect(await trocarPlano(cancelada.deps, troca())).toEqual({ situacao: "erro", motivo: "cancelada" });
    const sem = montar({ assinatura: null });
    expect(await trocarPlano(sem.deps, troca())).toEqual({ situacao: "erro", motivo: "sem_assinatura" });
    expect([...cancelada.chamadas, ...sem.chamadas]).toEqual([RESERVAR("trocar"), LIBERAR, RESERVAR("trocar"), LIBERAR]);
  });

  it("com outra mudança da venda em andamento no Asaas, espera", async () => {
    const { deps, chamadas } = montar({ ocupada: true });
    expect(await trocarPlano(deps, troca())).toEqual({ situacao: "erro", motivo: "ocupada" });
    expect(chamadas).toEqual([RESERVAR("trocar")]);
  });

  it("com uma mensalidade vencida, a troca nova espera o pagamento dela, e o Asaas nem é chamado", async () => {
    const nova = montar({ vencidas: [VENCIDA] });
    expect(await trocarPlano(nova.deps, troca())).toEqual({ situacao: "erro", motivo: "em_atraso" });
    // Trocar a troca pedida por outra também espera
    const outra = montar({ assinatura: COM_TROCA, vencidas: [VENCIDA] });
    expect(await trocarPlano(outra.deps, troca({ plano: "premium" }))).toEqual({ situacao: "erro", motivo: "em_atraso" });
    expect([...nova.chamadas, ...outra.chamadas]).toEqual([RESERVAR("trocar"), LIBERAR, RESERVAR("trocar"), LIBERAR]);
  });

  it("com a vencida no valor da troca pedida, a troca não muda nem sai, e o Asaas nem é chamado", async () => {
    for (const plano of ["premium", "essencial"]) {
      const { deps, chamadas } = montar({ assinatura: COM_TROCA, vencidas: [VENCIDA, VENCIDA_NA_TROCA] });
      expect(await trocarPlano(deps, troca({ plano }))).toEqual({ situacao: "erro", motivo: "vencida_na_troca" });
      expect(chamadas).toEqual([RESERVAR("trocar"), LIBERAR]);
    }
  });

  it("com a vencida no valor de hoje, escolher o plano de hoje ainda desfaz a troca pedida", async () => {
    const { deps, chamadas } = montar({ assinatura: COM_TROCA, trocar: "desfeita", vencidas: [VENCIDA] });
    expect(await trocarPlano(deps, troca({ plano: "essencial" }))).toEqual({ situacao: "desfeita", plano_nome: "Essencial", valor_centavos: 24_805 });
    expect(chamadas).toEqual([RESERVAR("trocar"), valor(24_805, "Essencial"), "trocar no banco neg-1 cot-2 essencial 24805 cliente res-1", LIBERAR]);
  });

  it("o banco recusa (cotação mais nova, cancelada ou mensalidade vencida no meio): o valor de antes volta no Asaas", async () => {
    for (const recusa of ["antiga", "cancelada", "vencida_na_troca", "em_atraso"] as const) {
      const { deps, chamadas } = montar({ trocar: recusa });
      expect(await trocarPlano(deps, troca())).toEqual({ situacao: "erro", motivo: recusa });
      expect(chamadas.slice(-2)).toEqual([valor(24_805, "Essencial"), LIBERAR]);
    }
  });

  it("o banco conta que a mesma troca foi pedida no meio: o valor do Asaas já é o certo", async () => {
    const { deps, chamadas } = montar({ trocar: "igual" });
    expect(await trocarPlano(deps, troca())).toEqual({ situacao: "igual" });
    expect(chamadas.filter((c) => c.startsWith("mudar"))).toEqual([valor(31_990, "Completo")]);
  });

  it("o banco falha: o valor de antes volta no Asaas, e o erro sobe", async () => {
    const { deps, chamadas } = montar({ trocar: "falha" });
    await expect(trocarPlano(deps, troca())).rejects.toThrow("não respondeu");
    expect(chamadas.slice(-2)).toEqual([valor(24_805, "Essencial"), LIBERAR]);
  });

  it("o Asaas falha: nada é pedido no banco, e o erro sobe", async () => {
    const { deps, chamadas } = montar({ asaasFalha: true });
    await expect(trocarPlano(deps, troca())).rejects.toThrow("não respondeu");
    expect(chamadas).toEqual([RESERVAR("trocar"), valor(31_990, "Completo"), LIBERAR]);
  });

  it("pelo cliente, o autor nunca vai ao banco; pela equipe, vai quem pediu", async () => {
    const cliente = montar();
    await trocarPlano(cliente.deps, troca({ autor: "alguem" }));
    expect(cliente.gravados[0]).toMatchObject({ quem: "cliente", autor: null });
    const equipe = montar();
    await trocarPlano(equipe.deps, troca({ quem: "equipe", autor: "vendedora-1" }));
    expect(equipe.gravados[0]).toMatchObject({ quem: "equipe", autor: "vendedora-1" });
  });
});

const desistencia = (parte: Partial<Parameters<typeof desfazerTroca>[1]> = {}): Parameters<typeof desfazerTroca>[1] => ({
  negociacao: { id: "neg-1", numero: 42 },
  quem: "cliente",
  autor: null,
  ...parte,
});

describe("desfazer a troca pedida (RF50)", () => {
  it("o Asaas volta ao valor de hoje e depois o banco tira a troca", async () => {
    const { deps, chamadas } = montar({ assinatura: COM_TROCA });
    expect(await desfazerTroca(deps, desistencia())).toEqual({ situacao: "desfeita", plano_nome: "Essencial", valor_centavos: 24_805 });
    expect(chamadas).toEqual([RESERVAR("desfazer"), valor(24_805, "Essencial"), "desfazer no banco neg-1 cliente res-1", LIBERAR]);
  });

  it("sem troca pedida, não há o que desfazer, e o Asaas não é chamado", async () => {
    const { deps, chamadas } = montar();
    expect(await desfazerTroca(deps, desistencia())).toEqual({ situacao: "erro", motivo: "sem_troca" });
    expect(chamadas).toEqual([RESERVAR("desfazer"), LIBERAR]);
  });

  it("a mensalidade no valor novo foi paga no meio (a troca já vale): o valor dela volta no Asaas", async () => {
    const { deps, chamadas } = montar({ assinatura: COM_TROCA, desfazer: "sem_troca" });
    expect(await desfazerTroca(deps, desistencia())).toEqual({ situacao: "erro", motivo: "sem_troca" });
    expect(chamadas.slice(-2)).toEqual([valor(31_990, "Completo"), LIBERAR]);
  });

  it("há mensalidade vencida no valor da troca: a troca não sai, e o valor dela volta no Asaas", async () => {
    const { deps, chamadas } = montar({ assinatura: COM_TROCA, desfazer: "vencida_na_troca" });
    expect(await desfazerTroca(deps, desistencia())).toEqual({ situacao: "erro", motivo: "vencida_na_troca" });
    expect(chamadas.slice(-2)).toEqual([valor(31_990, "Completo"), LIBERAR]);
  });

  it("com a vencida no valor da troca, a troca não sai, e o Asaas nem é chamado", async () => {
    const { deps, chamadas } = montar({ assinatura: COM_TROCA, vencidas: [VENCIDA_NA_TROCA] });
    expect(await desfazerTroca(deps, desistencia())).toEqual({ situacao: "erro", motivo: "vencida_na_troca" });
    expect(chamadas).toEqual([RESERVAR("desfazer"), LIBERAR]);
  });

  it("com a vencida no valor de hoje, desistir da troca continua valendo", async () => {
    const { deps, chamadas } = montar({ assinatura: COM_TROCA, vencidas: [VENCIDA] });
    expect(await desfazerTroca(deps, desistencia())).toEqual({ situacao: "desfeita", plano_nome: "Essencial", valor_centavos: 24_805 });
    expect(chamadas).toEqual([RESERVAR("desfazer"), valor(24_805, "Essencial"), "desfazer no banco neg-1 cliente res-1", LIBERAR]);
  });

  it("o banco falha: o valor da troca volta no Asaas, e o erro sobe", async () => {
    const { deps, chamadas } = montar({ assinatura: COM_TROCA, desfazer: "falha" });
    await expect(desfazerTroca(deps, desistencia())).rejects.toThrow("não respondeu");
    expect(chamadas.slice(-2)).toEqual([valor(31_990, "Completo"), LIBERAR]);
  });

  it("com a proteção cancelada, sem mensalidade ou com outra mudança em andamento, nada muda no Asaas", async () => {
    const cancelada = montar({ assinatura: { ...COM_TROCA, cancelada_em: "2027-02-09T10:00:00Z" } });
    expect(await desfazerTroca(cancelada.deps, desistencia())).toEqual({ situacao: "erro", motivo: "cancelada" });
    const sem = montar({ assinatura: null });
    expect(await desfazerTroca(sem.deps, desistencia())).toEqual({ situacao: "erro", motivo: "sem_assinatura" });
    const ocupada = montar({ assinatura: COM_TROCA, ocupada: true });
    expect(await desfazerTroca(ocupada.deps, desistencia())).toEqual({ situacao: "erro", motivo: "ocupada" });
    expect([...cancelada.chamadas, ...sem.chamadas, ...ocupada.chamadas].some((c) => c.startsWith("mudar"))).toBe(false);
  });

  it("pela equipe, vai quem pediu; pelo cliente, nunca", async () => {
    const equipe = montar({ assinatura: COM_TROCA });
    await desfazerTroca(equipe.deps, desistencia({ quem: "equipe", autor: "vendedora-1" }));
    expect(equipe.gravados[0]).toMatchObject({ quem: "equipe", autor: "vendedora-1" });
    const cliente = montar({ assinatura: COM_TROCA });
    await desfazerTroca(cliente.deps, desistencia({ autor: "alguem" }));
    expect(cliente.gravados[0]).toMatchObject({ quem: "cliente", autor: null });
  });
});
