import { describe, expect, it } from "vitest";
import { cancelarProtecao, trocarPlano, type BancoDaProtecao } from "@/application/protecao";
import type { Assinatura } from "@/domain/cobranca";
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
  criada_em: "2026-12-26T13:00:00Z",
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
      planos: [plano("essencial", "Essencial", 24_805), plano("completo", "Completo", 31_990)],
      valida_ate,
    } as ResultadoOk,
  } as Cotacao["retrato"],
});

/** Um Asaas e um banco de mentira, que anotam cada chamada na ordem */
function montar(
  opcoes: {
    assinatura?: Assinatura | null;
    cancelar?: Awaited<ReturnType<BancoDaProtecao["cancelarProtecao"]>>;
    trocar?: Awaited<ReturnType<BancoDaProtecao["trocarPlano"]>> | "falha";
    asaasFalha?: boolean;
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
  };
  const banco: BancoDaProtecao = {
    assinaturaDaVenda: async () => (opcoes.assinatura === undefined ? ASSINATURA : opcoes.assinatura),
    cancelarProtecao: async (p) => {
      chamadas.push(`cancelar no banco ${p.negociacao_id} ${p.quem} ${p.motivo}`);
      gravados.push(p);
      return opcoes.cancelar ?? { vale_ate: "2027-01-25" };
    },
    trocarPlano: async (p) => {
      chamadas.push(`trocar no banco ${p.negociacao_id} ${p.cotacao_id} ${p.plano} ${p.valor_centavos} ${p.quem}`);
      gravados.push(p);
      if (opcoes.trocar === "falha") throw new Error("o banco não respondeu");
      return opcoes.trocar ?? "trocado";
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
  ...parte,
});

describe("cancelar a proteção (RF49)", () => {
  it("tira a assinatura do Asaas antes de gravar: o cliente não segue pagando por uma proteção cancelada", async () => {
    const { deps, chamadas } = montar();
    expect(await cancelarProtecao(deps, cancelamento())).toEqual({ situacao: "cancelada", vale_ate: "2027-01-25" });
    expect(chamadas).toEqual(["apagar assinatura sub_1", "cancelar no banco neg-1 cliente preco"]);
  });

  it("se o Asaas falha, nada é gravado, e repetir é seguro", async () => {
    const { deps, chamadas } = montar({ asaasFalha: true });
    await expect(cancelarProtecao(deps, cancelamento())).rejects.toThrow("não respondeu");
    expect(chamadas).toEqual(["apagar assinatura sub_1"]);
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
    expect([...sem.chamadas, ...ja.chamadas]).toEqual([]);
  });

  it("dois pedidos ao mesmo tempo: o banco conta que o outro cancelou primeiro", async () => {
    const { deps } = montar({ cancelar: "ja_cancelada" });
    expect(await cancelarProtecao(deps, cancelamento())).toEqual({ situacao: "erro", motivo: "ja_cancelada" });
  });
});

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

describe("trocar de plano (RF50)", () => {
  it("muda o valor no Asaas e depois no banco, com o valor do retrato da cotação", async () => {
    const { deps, chamadas } = montar();
    expect(await trocarPlano(deps, troca())).toEqual({ situacao: "trocado", plano_nome: "Completo", valor_centavos: 31_990 });
    expect(chamadas).toEqual([
      "mudar valor sub_1 31990 Pantrex, mensalidade do plano Completo (pedido 42)",
      "trocar no banco neg-1 cot-2 completo 31990 cliente",
    ]);
  });

  it("o mesmo plano com o mesmo valor não é troca: ninguém é chamado", async () => {
    const { deps, chamadas } = montar();
    expect(await trocarPlano(deps, troca({ plano: "essencial" }))).toEqual({ situacao: "igual" });
    expect(chamadas).toEqual([]);
  });

  it("não troca com proposta vencida, antiga, plano fora dela, proteção cancelada ou sem mensalidade", async () => {
    const { deps, chamadas } = montar();
    expect(await trocarPlano(deps, troca({ cotacao: cotacao("2027-02-09") }))).toEqual({ situacao: "erro", motivo: "vencida" });
    expect(await trocarPlano(deps, troca({ ultima: false }))).toEqual({ situacao: "erro", motivo: "antiga" });
    expect(await trocarPlano(deps, troca({ plano: "premium" }))).toEqual({ situacao: "erro", motivo: "sem_plano" });
    const cancelada = montar({ assinatura: { ...ASSINATURA, cancelada_em: "2027-02-01T10:00:00Z" } });
    expect(await trocarPlano(cancelada.deps, troca())).toEqual({ situacao: "erro", motivo: "cancelada" });
    const sem = montar({ assinatura: null });
    expect(await trocarPlano(sem.deps, troca())).toEqual({ situacao: "erro", motivo: "sem_assinatura" });
    expect([...chamadas, ...cancelada.chamadas, ...sem.chamadas]).toEqual([]);
  });

  it("o banco recusa (cotação mais nova ou cancelada no meio): o valor de antes volta no Asaas", async () => {
    for (const recusa of ["antiga", "cancelada"] as const) {
      const { deps, chamadas } = montar({ trocar: recusa });
      expect(await trocarPlano(deps, troca())).toEqual({ situacao: "erro", motivo: recusa });
      expect(chamadas.at(-1)).toBe("mudar valor sub_1 24805 Pantrex, mensalidade do plano Essencial (pedido 42)");
    }
  });

  it("o banco falha: o valor de antes volta no Asaas, e o erro sobe", async () => {
    const { deps, chamadas } = montar({ trocar: "falha" });
    await expect(trocarPlano(deps, troca())).rejects.toThrow("não respondeu");
    expect(chamadas.at(-1)).toBe("mudar valor sub_1 24805 Pantrex, mensalidade do plano Essencial (pedido 42)");
  });

  it("pelo cliente, o autor nunca vai ao banco", async () => {
    const { deps, gravados } = montar();
    await trocarPlano(deps, troca({ autor: "alguem" }));
    expect(gravados[0]).toMatchObject({ quem: "cliente", autor: null });
  });
});
