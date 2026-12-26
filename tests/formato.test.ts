import { describe, expect, it } from "vitest";
import { celularBr, criarId, dataBr, hojeEmSaoPaulo, lerReais, limparCelular, quandoBr, quandoNaFrase, reais, valorParaCampo } from "@/lib/formato";

describe("formato", () => {
  it.each([
    ["R$ 77.829,00", 7782900], ["77829", 7782900], ["77.829", 7782900], ["77829,5", 7782950], ["77829.50", 7782950],
    ["1.234.567,89", 123456789], ["0", 0], ["1.500", 150000], ["19,99", 1999], ["R$\u00a084.320,00", 8432000],
    ["", null], ["abc", null], ["1,234.56", null], ["-10", null], ["12,345", null], ["1.2.3", null], ["12.", null],
  ])("lê %j como %s", (texto, centavos) => expect(lerReais(texto)).toBe(centavos));

  it("o que sai no campo volta igual", () => {
    for (const c of [0, 1, 99, 100, 24999, 7782900, 123456789]) {
      expect(lerReais(valorParaCampo(c))).toBe(c);
      expect(lerReais(reais(c))).toBe(c);
    }
  });

  it("hoje é o dia de São Paulo, mesmo com o servidor em outro fuso", () => {
    expect(hojeEmSaoPaulo(new Date("2026-12-16T02:30:00Z"))).toBe("2026-12-15");
    expect(hojeEmSaoPaulo(new Date("2026-12-16T03:00:00Z"))).toBe("2026-12-16");
  });

  it("quando foi, no calendário de São Paulo: hoje, outro dia do ano ou outro ano", () => {
    expect(quandoBr("2026-12-26T13:05:00Z", "2026-12-26")).toBe("hoje às 10:05");
    // 01:30 em UTC ainda é o dia 25 em São Paulo
    expect(quandoBr("2026-12-26T01:30:00Z", "2026-12-26")).toBe("25/12 às 22:30");
    expect(quandoBr("2025-12-30T21:00:00Z", "2026-01-02")).toBe("30/12/2025 às 18:00");
    expect(quandoNaFrase("2026-12-26T13:05:00Z", "2026-12-26")).toBe("hoje às 10:05");
    expect(quandoNaFrase("2026-12-24T12:30:00Z", "2026-12-26")).toBe("em 24/12 às 09:30");
  });

  it("celular, data e id", () => {
    expect(limparCelular("+55 (11) 91234-5678")).toBe("11912345678");
    expect(limparCelular("(55) 99999-1234")).toBe("55999991234");
    expect(celularBr("1134567890")).toBe("(11) 3456-7890");
    expect(dataBr("2026-12-21")).toBe("21/12/2026");
    expect(criarId(" Proteção + Vidros 75% ")).toBe("protecao_vidros_75");
  });
});
