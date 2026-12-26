import { describe, expect, it } from "vitest";
import { ajustesDoCliente, escolhaDaProposta, montarEntrada } from "@/application/cotacao";
import { regraDaEscolha } from "@/application/negociacao";
import { podeMontarPlano, type SituacaoDoPedido } from "@/domain/conta";
import { cotar } from "@/domain/motor/cotar";
import type { Cotacao, EscolhaDoCliente, NegociacaoCotavel } from "@/domain/negociacao";
import type { ResultadoDaCotacao } from "@/domain/tipos";
import { casosOficiais, dados, veiculos } from "./apoio";

/**
 * RF56. O cliente monta o plano pela área dele. A proposta de referência é a P10: o consultor deu 10%
 * de cupom, em 14/12/2026, e ela vale até 21/12/2026.
 */
const caso = casosOficiais.find((c) => c.id === "P10")!;
const negociacao = { ...caso.entrada, id: "n1", cliente_nome: "Cliente", placa: null } as unknown as NegociacaoCotavel;
const proposta = (mudar: Partial<Cotacao["retrato"]["entrada"]> = {}, status: Cotacao["status"] = "ok") =>
  ({
    status,
    valida_ate: status === "ok" ? "2026-12-21" : null,
    retrato: { entrada: { ...caso.entrada, ...mudar } },
  }) as Pick<Cotacao, "status" | "valida_ate" | "retrato">;

const BASE_DO_CONSULTOR = "ligados-internos";
const montar = (ultima: ReturnType<typeof proposta> | null, hoje: string, escolha: EscolhaDoCliente) =>
  cotar(montarEntrada(negociacao, ajustesDoCliente(ultima, hoje, BASE_DO_CONSULTOR, escolha)), dados, veiculos);
const plano = (r: ResultadoDaCotacao, id: string) => {
  if (r.status !== "ok") throw new Error(r.status);
  return r.planos.find((p) => p.plano === id)!;
};

describe("montagem do plano pelo cliente", () => {
  it("com a proposta valendo, o cupom do consultor continua e a validade não cresce", () => {
    const r = montar(proposta(), "2026-12-18", { plano: "essencial", adicionais: {} });
    if (r.status !== "ok") throw new Error(r.status);
    // O mesmo preço do essencial na proposta do consultor, com os 10%
    const doConsultor = caso.esperado.status === "ok" ? caso.esperado.planos.find((p) => p.plano === "essencial")! : null;
    expect(plano(r, "essencial").mensalidade_final_centavos).toBe(doConsultor?.mensalidade_final_centavos);
    expect(plano(r, "essencial").cupom_pct).toBe(10);
    expect(plano(r, "essencial").selecionado).toBe(true);
    expect(r.valida_ate).toBe("2026-12-21");
  });

  it("a adesão combinada na proposta continua enquanto ela vale", () => {
    const r = montar(proposta({ adesoes: { essencial: 15000 } }), "2026-12-21", { plano: "essencial", adicionais: {} });
    expect(plano(r, "essencial").adesao_final_centavos).toBe(15000);
  });

  it("vencida, saem os preços de hoje, sem cupom e com a adesão da tabela", () => {
    const r = montar(proposta({ adesoes: { essencial: 15000 } }), "2026-12-22", { plano: "essencial", adicionais: {} });
    if (r.status !== "ok") throw new Error(r.status);
    const essencial = plano(r, "essencial");
    expect(essencial.cupom_pct).toBeNull();
    expect(essencial.mensalidade_final_centavos).toBe(essencial.mensalidade_original_centavos + essencial.adicionais_centavos);
    expect(essencial.adesao_final_centavos).toBe(essencial.adesao_original_centavos);
    expect(r.valida_ate).toBe("2026-12-29");
  });

  it("sem proposta com planos, vale o dia de hoje na base de quem atende", () => {
    for (const ultima of [null, proposta({}, "fora_da_tabela")]) {
      expect(ajustesDoCliente(ultima, "2026-12-26", BASE_DO_CONSULTOR, { plano: null, adicionais: {} })).toEqual({
        data: "2026-12-26", base: BASE_DO_CONSULTOR, plano: null, adicionais: {}, adesoes: {}, cupom_pct: null,
      });
    }
  });

  it("os adicionais marcados entram no preço do plano", () => {
    const sem = plano(montar(proposta(), "2026-12-18", { plano: "essencial", adicionais: {} }), "essencial");
    const opcional = sem.adicionais.find((a) => a.preco_centavos > 0)!;
    const com = plano(montar(proposta(), "2026-12-18", { plano: "essencial", adicionais: { essencial: [opcional.id] } }), "essencial");
    expect(com.adicionais_centavos).toBe(sem.adicionais_centavos + opcional.preco_centavos);
    expect(com.adicionais.find((a) => a.id === opcional.id)?.marcado).toBe(true);
  });

  it("começa com o plano e os adicionais da proposta mais recente", () => {
    expect(escolhaDaProposta(proposta({ plano: "essencial", adicionais: { essencial: ["vidros_75"] } }))).toEqual({
      plano: "essencial", adicionais: { essencial: ["vidros_75"] },
    });
    expect(escolhaDaProposta(proposta({}, "fora_da_tabela"))).toEqual({ plano: null, adicionais: {} });
    expect(escolhaDaProposta(null)).toEqual({ plano: null, adicionais: {} });
  });

  it("da tela só passam o plano e os adicionais: cupom, adesão, data e base ficam de fora", () => {
    const lido = regraDaEscolha.parse({
      plano: "essencial", adicionais: { essencial: ["vidros_75"] }, cupom_pct: 15, adesoes: { essencial: 0 }, data: "2026-01-01", base: "outra",
    });
    expect(lido).toEqual({ plano: "essencial", adicionais: { essencial: ["vidros_75"] } });
    expect(regraDaEscolha.safeParse({ plano: "x".repeat(81), adicionais: {} }).success).toBe(false);
    expect(regraDaEscolha.safeParse({ plano: null, adicionais: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`p${i}`, []])) }).success).toBe(false);
  });

  it("só monta antes de qualquer dinheiro", () => {
    const pode: SituacaoDoPedido[] = [
      { tipo: "proposta_pronta", ate: "2026-12-21" }, { tipo: "proposta_vencida" }, { tipo: "pix_vencido" },
      { tipo: "aguardando", vencimento: "2026-12-21", link: null },
    ];
    const naoPode: SituacaoDoPedido[] = [
      { tipo: "em_analise" }, { tipo: "fora_da_tabela" }, { tipo: "em_conferencia" }, { tipo: "encerrado" },
      { tipo: "ativa", plano: null, desde: null, proxima: null, forma: null, automatica: false },
      { tipo: "cancelada", plano: "Essencial", vale_ate: "2026-12-21", vigente: true },
    ];
    expect(pode.every(podeMontarPlano)).toBe(true);
    expect(naoPode.some(podeMontarPlano)).toBe(false);
  });
});
