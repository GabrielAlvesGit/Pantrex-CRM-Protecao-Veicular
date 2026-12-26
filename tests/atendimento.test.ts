import { describe, expect, it } from "vitest";
import { regraDaMensagem, regraDaMudanca, regraDeAbrir, regraDoResumo, regraDoTitulo } from "@/application/atendimento";
import {
  abertoComOMotivo,
  acoesDaEquipe,
  ASSUNTOS,
  avisoDoCancelamento,
  contarAtendimento,
  ehAssunto,
  ehMotivo,
  esperaAEquipe,
  lerAtendimentoDoHistorico,
  MOTIVOS,
  novidadesDoPedido,
  ordenarParaAEquipe,
  ordenarParaOCliente,
  podeEscrever,
  SITUACAO_DEPOIS,
  temNovidadeParaOCliente,
  vistoPeloCliente,
  type Atendimento,
} from "@/domain/atendimento";
import { reais } from "@/lib/formato";

const base: Atendimento = {
  id: "a1",
  numero: 1,
  pedido: 21,
  motivo: "pagamento",
  titulo: "Boleto de janeiro",
  situacao: "em_analise",
  resumo: null,
  aberto_por: "cliente",
  criado_em: "2026-12-26T10:00:00.000Z",
  ultima_de: "cliente",
  ultima_mensagem_em: "2026-12-26T10:00:00.000Z",
  novidade_em: null,
  lido_pelo_cliente_em: "2026-12-26T10:00:00.000Z",
  concluido_em: null,
};
const at = (mudancas: Partial<Atendimento>): Atendimento => ({ ...base, ...mudancas });

describe("quem deve a resposta (RF46)", () => {
  it("a equipe deve quando o atendimento está em análise e a última fala é do cliente ou do sistema", () => {
    expect(esperaAEquipe(at({ ultima_de: "cliente" }))).toBe(true);
    expect(esperaAEquipe(at({ ultima_de: "sistema" }))).toBe(true);
    expect(esperaAEquipe(at({ ultima_de: "equipe" }))).toBe(false);
  });

  it("resolvido e concluído não esperam a equipe, mesmo com a última fala do cliente", () => {
    expect(esperaAEquipe(at({ situacao: "resolvido", ultima_de: "cliente" }))).toBe(false);
    expect(esperaAEquipe(at({ situacao: "concluido", ultima_de: "cliente" }))).toBe(false);
  });

  it("o cliente tem novidade quando a equipe mexeu depois da última vez que ele abriu", () => {
    expect(temNovidadeParaOCliente(at({ novidade_em: null }))).toBe(false);
    expect(temNovidadeParaOCliente(at({ novidade_em: "2026-12-26T10:05:00.000Z", lido_pelo_cliente_em: null }))).toBe(true);
    expect(temNovidadeParaOCliente(at({ novidade_em: "2026-12-26T10:05:00.000Z", lido_pelo_cliente_em: "2026-12-26T10:04:59.999Z" }))).toBe(true);
    expect(temNovidadeParaOCliente(at({ novidade_em: "2026-12-26T10:05:00.000Z", lido_pelo_cliente_em: "2026-12-26T10:05:00.000Z" }))).toBe(false);
  });

  it("compara o instante, e não o texto: o banco pode mandar a hora com outro fuso", () => {
    // 07:05 em São Paulo é 10:05 em UTC: leu depois da novidade das 10:04 UTC
    expect(temNovidadeParaOCliente(at({ novidade_em: "2026-12-26T10:04:00+00:00", lido_pelo_cliente_em: "2026-12-26T07:05:00-03:00" }))).toBe(false);
    expect(temNovidadeParaOCliente(at({ novidade_em: "2026-12-26T10:06:00+00:00", lido_pelo_cliente_em: "2026-12-26T07:05:00-03:00" }))).toBe(true);
  });
});

describe("o visto do lado da equipe (RF46)", () => {
  const respondido = { ultima_de: "equipe" as const, novidade_em: "2026-12-26T10:05:00.000Z" };

  it("aparece quando a última fala é da equipe e o cliente abriu depois dela", () => {
    expect(vistoPeloCliente(at({ ...respondido, lido_pelo_cliente_em: "2026-12-26T10:05:00.000Z" }))).toBe(true);
    expect(vistoPeloCliente(at({ ...respondido, lido_pelo_cliente_em: "2026-12-26T10:06:00.000Z" }))).toBe(true);
  });

  it("não aparece antes de o cliente abrir, nem quando a última fala é dele ou do sistema", () => {
    expect(vistoPeloCliente(at({ ...respondido, lido_pelo_cliente_em: "2026-12-26T10:04:59.999Z" }))).toBe(false);
    expect(vistoPeloCliente(at({ ...respondido, lido_pelo_cliente_em: null }))).toBe(false);
    expect(vistoPeloCliente(at({ ultima_de: "cliente", novidade_em: "2026-12-26T10:05:00.000Z", lido_pelo_cliente_em: "2026-12-26T10:06:00.000Z" }))).toBe(false);
    expect(vistoPeloCliente(at({ ultima_de: "equipe", novidade_em: null }))).toBe(false);
  });
});

describe("os assuntos prontos da área do cliente (RF46)", () => {
  it("cada botão abre com um motivo da lista, um título e uma mensagem dentro dos tamanhos", () => {
    for (const a of Object.values(ASSUNTOS)) {
      expect(ehMotivo(a.motivo)).toBe(true);
      expect(regraDeAbrir.safeParse(a).success).toBe(true);
    }
  });

  it("só aceita os assuntos da lista, mesmo os nomes que todo objeto tem", () => {
    expect(ehAssunto("veiculo_fora")).toBe(true);
    expect(ehAssunto("trocar_plano")).toBe(true);
    for (const v of ["constructor", "toString", "__proto__", "", null, 1, ["voltar"]]) expect(ehAssunto(v)).toBe(false);
  });
});

describe("o aviso automático do cancelamento (RF53)", () => {
  it("conta o motivo e até quando a proteção vale", () => {
    expect(avisoDoCancelamento({ motivo: "preco", detalhe: "", vale_ate: "2027-01-31", reembolso: null })).toBe(
      "Proteção cancelada pela área do cliente. Motivo: Ficou caro. A proteção vale até 31/01/2027, e nada mais é cobrado.",
    );
  });

  it("traz o que o cliente escreveu, sem os espaços das pontas", () => {
    expect(avisoDoCancelamento({ motivo: "outro", detalhe: "  Vou viajar  ", vale_ate: "2027-01-31", reembolso: null })).toBe(
      "Proteção cancelada pela área do cliente. Motivo: Outro motivo. Detalhe: “Vou viajar”. A proteção vale até 31/01/2027, e nada mais é cobrado.",
    );
  });

  it("em até 7 dias, diz que o primeiro pagamento volta, ou que já tinha voltado", () => {
    expect(avisoDoCancelamento({ motivo: "vendeu", detalhe: "", vale_ate: "2026-12-26", reembolso: { valor_centavos: 18905, ja_devolvido: false } })).toBe(
      `Proteção cancelada pela área do cliente. Motivo: Vendi o veículo. Cancelada em até 7 dias: os ${reais(18905)} do primeiro pagamento voltam pelo mesmo meio do pagamento.`,
    );
    expect(avisoDoCancelamento({ motivo: "vendeu", detalhe: "", vale_ate: "2026-12-26", reembolso: { valor_centavos: 18905, ja_devolvido: true } })).toBe(
      `Proteção cancelada pela área do cliente. Motivo: Vendi o veículo. Os ${reais(18905)} do primeiro pagamento já tinham sido devolvidos.`,
    );
  });

  it("cabe numa mensagem, mesmo com o detalhe mais longo", () => {
    const texto = avisoDoCancelamento({ motivo: "atendimento", detalhe: "a".repeat(500), vale_ate: "2027-01-31", reembolso: { valor_centavos: 999_999_99, ja_devolvido: false } });
    expect(regraDaMensagem.safeParse(texto).success).toBe(true);
  });
});

describe("a situação do atendimento (RF46)", () => {
  it("concluído é o fim: ninguém escreve mais", () => {
    expect(podeEscrever("em_analise")).toBe(true);
    expect(podeEscrever("resolvido")).toBe(true);
    expect(podeEscrever("concluido")).toBe(false);
  });

  it("a equipe resolve ou conclui o que está em análise, reabre ou conclui o resolvido, e não mexe no concluído", () => {
    expect(acoesDaEquipe("em_analise")).toEqual(["resolver", "concluir"]);
    expect(acoesDaEquipe("resolvido")).toEqual(["reabrir", "concluir"]);
    expect(acoesDaEquipe("concluido")).toEqual([]);
    expect(SITUACAO_DEPOIS).toEqual({ resolver: "resolvido", reabrir: "em_analise", concluir: "concluido" });
  });

  it("toda ação leva a uma situação de onde ela mesma não sai de novo", () => {
    for (const situacao of ["em_analise", "resolvido"] as const) {
      for (const acao of acoesDaEquipe(situacao)) expect(acoesDaEquipe(SITUACAO_DEPOIS[acao])).not.toContain(acao);
    }
  });
});

describe("as listas (RF46)", () => {
  it("a equipe vê primeiro quem espera resposta, e depois a conversa mais recente", () => {
    const lista = [
      at({ id: "respondido-novo", ultima_de: "equipe", ultima_mensagem_em: "2026-12-26T12:00:00.000Z" }),
      at({ id: "esperando-antigo", ultima_de: "cliente", ultima_mensagem_em: "2026-12-26T08:00:00.000Z" }),
      at({ id: "esperando-novo", ultima_de: "sistema", ultima_mensagem_em: "2026-12-26T11:00:00.000Z" }),
      at({ id: "concluido", situacao: "concluido", ultima_de: "cliente", ultima_mensagem_em: "2026-12-26T13:00:00.000Z" }),
    ];
    expect(ordenarParaAEquipe(lista).map((a) => a.id)).toEqual(["esperando-novo", "esperando-antigo", "concluido", "respondido-novo"]);
    expect(lista[0]?.id).toBe("respondido-novo"); // não muda a lista recebida
  });

  it("o cliente vê primeiro o que tem novidade, depois os abertos, e por último os concluídos", () => {
    const lista = [
      at({ id: "concluido-novo", situacao: "concluido", ultima_mensagem_em: "2026-12-26T13:00:00.000Z" }),
      at({ id: "aberto", ultima_mensagem_em: "2026-12-26T09:00:00.000Z" }),
      at({ id: "com-novidade", novidade_em: "2026-12-26T11:00:00.000Z", ultima_mensagem_em: "2026-12-26T11:00:00.000Z" }),
    ];
    expect(ordenarParaOCliente(lista).map((a) => a.id)).toEqual(["com-novidade", "aberto", "concluido-novo"]);
  });

  it("um aberto por pedido e motivo: acha o que já existe, e ignora o concluído", () => {
    const lista = [
      at({ id: "pago", motivo: "pagamento", situacao: "concluido" }),
      at({ id: "aberto", motivo: "pagamento", situacao: "resolvido" }),
      at({ id: "outro-pedido", pedido: 22, motivo: "troca" }),
    ];
    expect(abertoComOMotivo(lista, 21, "pagamento")?.id).toBe("aberto");
    expect(abertoComOMotivo(lista, 21, "troca")).toBeUndefined();
    expect(abertoComOMotivo(lista, 22, "troca")?.id).toBe("outro-pedido");
  });

  it("conta as novidades de cada pedido para o aviso no cartão", () => {
    const novidade = { novidade_em: "2026-12-26T11:00:00.000Z", lido_pelo_cliente_em: null };
    const lista = [at({ pedido: 21, ...novidade }), at({ pedido: 21, ...novidade }), at({ pedido: 22, ...novidade }), at({ pedido: 21 })];
    expect(novidadesDoPedido(lista, 21)).toBe(2);
    expect(novidadesDoPedido(lista, 22)).toBe(1);
    expect(novidadesDoPedido(lista, 23)).toBe(0);
  });
});

describe("o atendimento no histórico da negociação (RF46)", () => {
  it("conta quem abriu, com o motivo, e o resumo da conclusão", () => {
    const aberto = lerAtendimentoDoHistorico(JSON.stringify({ acao: "aberto", numero: 3, motivo: "pagamento", quem: "cliente" }));
    expect(aberto && contarAtendimento(aberto)).toBe("Atendimento nº 3 aberto pelo cliente: Pagamento");
    const pelaEquipe = lerAtendimentoDoHistorico(JSON.stringify({ acao: "aberto", numero: 4, motivo: "veiculo", quem: "equipe" }));
    expect(pelaEquipe && contarAtendimento(pelaEquipe)).toBe("Atendimento nº 4 aberto pela equipe: Veículo");
    const doSistema = lerAtendimentoDoHistorico(JSON.stringify({ acao: "aberto", numero: 5, motivo: "cancelamento", quem: "sistema" }));
    expect(doSistema && contarAtendimento(doSistema)).toBe("Atendimento nº 5 aberto pelo sistema: Cancelamento");
    const concluido = lerAtendimentoDoHistorico(JSON.stringify({ acao: "concluido", numero: 3, resumo: "Boleto reenviado." }));
    expect(concluido && contarAtendimento(concluido)).toBe("Atendimento nº 3 concluído: Boleto reenviado.");
  });

  it("devolve null para o que não é um atendimento bem formado", () => {
    for (const detalhe of [
      null,
      "",
      "texto solto",
      "42",
      JSON.stringify({ acao: "aberto", numero: 0, motivo: "pagamento", quem: "cliente" }),
      JSON.stringify({ acao: "aberto", numero: 1.5, motivo: "pagamento", quem: "cliente" }),
      JSON.stringify({ acao: "aberto", numero: 1, motivo: "toString", quem: "cliente" }),
      JSON.stringify({ acao: "aberto", numero: 1, motivo: "pagamento", quem: "vizinho" }),
      JSON.stringify({ acao: "concluido", numero: 1 }),
      JSON.stringify({ acao: "apagado", numero: 1 }),
    ]) {
      expect(lerAtendimentoDoHistorico(detalhe)).toBeNull();
    }
  });

  it("só aceita os motivos da lista, mesmo os nomes que todo objeto tem", () => {
    expect(Object.keys(MOTIVOS)).toEqual(["plano", "pagamento", "troca", "cancelamento", "veiculo", "outro"]);
    expect(ehMotivo("pagamento")).toBe(true);
    for (const v of ["constructor", "toString", "__proto__", "", null, 1]) expect(ehMotivo(v)).toBe(false);
  });
});

describe("o que o cliente e a equipe escrevem (RF46)", () => {
  const ok = <T>(r: { success: true; data: T } | { success: false }) => (r.success ? r.data : "recusado");
  const erro = (r: { success: boolean; error?: { issues: { message: string }[] } }) => (r.success ? "aceito" : r.error?.issues[0]?.message);

  it("a mensagem tira os espaços das pontas e vai de 1 a 2.000 caracteres", () => {
    expect(ok(regraDaMensagem.safeParse("  Oi, Júlia!\n"))).toBe("Oi, Júlia!");
    expect(erro(regraDaMensagem.safeParse("   \n "))).toBe("Escreva a mensagem.");
    expect(ok(regraDaMensagem.safeParse("a".repeat(2000)))).toHaveLength(2000);
    expect(erro(regraDaMensagem.safeParse("a".repeat(2001)))).toBe("A mensagem passa de 2.000 caracteres. Divida em duas.");
    expect(erro(regraDaMensagem.safeParse(42))).toBe("Escreva a mensagem.");
  });

  it("conta o emoji como um caractere, igual ao banco", () => {
    expect(ok(regraDaMensagem.safeParse("🚗".repeat(2000)))).toBe("🚗".repeat(2000));
    expect(erro(regraDaMensagem.safeParse("🚗".repeat(2001)))).toBe("A mensagem passa de 2.000 caracteres. Divida em duas.");
    // Dois emojis são 4 unidades no JavaScript, mas 2 caracteres no banco: curto demais para título
    expect(regraDoTitulo.safeParse("🚗🚗").success).toBe(false);
    expect(regraDoTitulo.safeParse("🚗🚗🚗").success).toBe(true);
  });

  it("o título vai de 3 a 80 caracteres, e o resumo de 10 a 500", () => {
    expect(regraDoTitulo.safeParse("Oi").success).toBe(false);
    expect(regraDoTitulo.safeParse("a".repeat(80)).success).toBe(true);
    expect(regraDoTitulo.safeParse("a".repeat(81)).success).toBe(false);
    expect(regraDoResumo.safeParse("Resolvido").success).toBe(false);
    expect(regraDoResumo.safeParse("Boleto ok.").success).toBe(true);
    expect(regraDoResumo.safeParse("a".repeat(501)).success).toBe(false);
  });

  it("abrir pede um motivo da lista, o título e a mensagem", () => {
    expect(ok(regraDeAbrir.safeParse({ motivo: "troca", titulo: " Quero o Completo ", texto: "Posso trocar hoje?" }))).toEqual({
      motivo: "troca",
      titulo: "Quero o Completo",
      texto: "Posso trocar hoje?",
    });
    expect(erro(regraDeAbrir.safeParse({ motivo: "elogio", titulo: "Muito bom", texto: "Parabéns" }))).toBe("Escolha o motivo.");
    expect(erro(regraDeAbrir.safeParse({ motivo: "constructor", titulo: "Muito bom", texto: "Parabéns" }))).toBe("Escolha o motivo.");
  });

  it("concluir pede o resumo; resolver e reabrir, não", () => {
    expect(regraDaMudanca.safeParse({ acao: "resolver" }).success).toBe(true);
    expect(regraDaMudanca.safeParse({ acao: "reabrir" }).success).toBe(true);
    expect(regraDaMudanca.safeParse({ acao: "concluir" }).success).toBe(false);
    expect(regraDaMudanca.safeParse({ acao: "concluir", resumo: "Curto" }).success).toBe(false);
    expect(ok(regraDaMudanca.safeParse({ acao: "concluir", resumo: "  Segunda via do boleto enviada.  " }))).toEqual({
      acao: "concluir",
      resumo: "Segunda via do boleto enviada.",
    });
    expect(regraDaMudanca.safeParse({ acao: "apagar" }).success).toBe(false);
  });
});
