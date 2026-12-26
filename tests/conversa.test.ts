import { describe, expect, it } from "vitest";
import { cotarPeloSite, type PedidoDeGravacao } from "@/application/cotacao";
import { regraDaResposta, regraDoEnvio } from "@/application/conversa";
import type { Negociacao } from "@/domain/negociacao";
import { validar } from "@/lib/formulario";
import { casosOficiais, dados, veiculos } from "./apoio";
import {
  ETAPAS_DA_CONVERSA, lerCelular, lerEmail, lerNome, limparTexto, montarDiaADia, montarFunil, ondeParou, perguntasDo, primeiroNome, progressoDa,
  proximaPergunta,
} from "@/domain/conversa";

describe("a ordem das perguntas (RF41)", () => {
  it("o de acordo vem antes de qualquer dado, a senha logo depois do e-mail e o estado por último", () => {
    expect(perguntasDo(true)).toEqual(["acordo", "nome", "celular", "email", "senha", "tipo", "marca", "modelo", "ano", "uf"]);
    expect(perguntasDo(false)).toEqual(["acordo", "nome", "celular", "email", "senha", "uf"]);
    expect(perguntasDo(true, false)).toEqual(["acordo", "nome", "celular", "email", "tipo", "marca", "modelo", "ano", "uf"]);
  });

  it("a ordem é a mesma do banco (privado.ordem_da_etapa)", () => {
    expect(ETAPAS_DA_CONVERSA.join()).toBe("abriu,acordo,nome,celular,email,senha,tipo,marca,modelo,ano,uf,enviou");
  });

  it("pergunta a primeira que falta", () => {
    expect(proximaPergunta([], true, false)).toBe("acordo");
    expect(proximaPergunta(["acordo", "nome"], true, false)).toBe("celular");
    expect(proximaPergunta(["acordo", "nome", "celular", "email"], true, false)).toBe("senha");
    expect(proximaPergunta(["acordo", "nome", "celular", "email", "senha"], true, false)).toBe("tipo");
    expect(proximaPergunta(["acordo", "nome", "celular", "email", "senha"], false, false)).toBe("uf");
  });

  it("quem não deixou o e-mail, ou já entrou na conta com ele, não vê a senha (RF47)", () => {
    expect(proximaPergunta(["acordo", "nome", "celular", "email"], true, false, true)).toBe("tipo");
    expect(proximaPergunta(["acordo", "nome", "celular", "email"], false, false, true)).toBe("uf");
  });

  it("quem segue sem o veículo pula o resto dele e vai para o estado", () => {
    expect(proximaPergunta(["acordo", "nome", "celular", "email", "senha", "tipo"], true, true)).toBe("uf");
  });

  it("tudo respondido: falta só conferir e enviar", () => {
    expect(proximaPergunta(perguntasDo(true), true, false)).toBeNull();
  });
});

describe("as respostas", () => {
  it("o nome aceita acento, apóstrofo e hífen, e junta os espaços", () => {
    expect(lerNome("  Ana   Maria D'Ávila-Souza ")).toEqual({ valor: "Ana Maria D'Ávila-Souza" });
    expect(lerNome("José Jr.")).toEqual({ valor: "José Jr." });
  });

  it("o nome recusa código, número e símbolo", () => {
    for (const ruim of ["<script>alert(1)</script>", "Robert'); DROP TABLE conversas;--", "=HYPERLINK(1)", "Maria 2", "@maria", "a"])
      expect(lerNome(ruim)).toHaveProperty("erro");
  });

  it("o nome vazio pede o nome, e o comprido demais avisa o limite", () => {
    expect(lerNome("   ")).toEqual({ erro: "Digite o seu nome." });
    expect(lerNome("a".repeat(121))).toEqual({ erro: "Use até 120 letras." });
  });

  it("tira o que não se vê: largura zero e troca de direção do texto", () => {
    expect(limparTexto("Ma\u200Bria\u202E Souza\u0000")).toBe("Maria Souza");
    expect(limparTexto("Maria\nSouza\t")).toBe("Maria Souza");
    expect(lerNome("Ma\u200Bria")).toEqual({ valor: "Maria" });
  });

  it("o celular precisa de DDD e aceita com o 55 do país", () => {
    expect(lerCelular("(11) 98700-1122")).toEqual({ valor: "11987001122" });
    expect(lerCelular("+55 11 98700-1122")).toEqual({ valor: "11987001122" });
    expect(lerCelular("3133334444")).toEqual({ valor: "3133334444" });
    expect(lerCelular("98700-1122")).toHaveProperty("erro");
    expect(lerCelular("01 98700-1122")).toHaveProperty("erro");
    expect(lerCelular("")).toEqual({ erro: "Digite o seu celular com DDD." });
  });

  it("o e-mail é obrigatório, porque é o login da área do cliente, e precisa estar inteiro", () => {
    expect(lerEmail("")).toEqual({ erro: "Digite o seu e-mail." });
    expect(lerEmail("   ")).toEqual({ erro: "Digite o seu e-mail." });
    expect(lerEmail("\u200b")).toEqual({ erro: "Digite o seu e-mail." });
    expect(lerEmail(" Maria@Exemplo.com.br ")).toEqual({ valor: "maria@exemplo.com.br" });
    expect(lerEmail("maria@exemplo")).toHaveProperty("erro");
    expect(lerEmail("maria exemplo.com")).toHaveProperty("erro");
  });

  it("chama pelo primeiro nome", () => {
    expect(primeiroNome(" Ana  Maria ")).toBe("Ana");
  });
});

describe("onde as conversas param (RF42)", () => {
  it("conta quem viu cada pergunta, quem passou e quem saiu nela", () => {
    // 10 abriram: 2 nem aceitaram, 1 parou depois do nome, 3 enviaram
    const f = montarFunil({ abriu: 2, acordo: 1, nome: 1, celular: 2, email: 1, uf: 0, enviou: 3 }, false);
    expect(f.abriram).toBe(10);
    expect(f.linhas.map((l) => [l.etapa, l.chegaram, l.passaram, l.pararam, l.pct])).toEqual([
      ["acordo", 10, 8, 2, 80],
      ["nome", 8, 7, 1, 70],
      ["celular", 7, 6, 1, 60],
      ["email", 6, 4, 2, 40],
      ["senha", 4, 3, 1, 30],
      ["uf", 3, 3, 0, 30],
      ["enviou", 3, 3, 0, 30],
    ]);
  });

  it("marca a maior parada, e no empate a primeira", () => {
    expect(montarFunil({ abriu: 2, acordo: 1, nome: 1, celular: 2, email: 1, uf: 0, enviou: 3 }, false).maiorParada).toBe(0);
    expect(montarFunil({ abriu: 1, celular: 5, enviou: 2 }, false).maiorParada).toBe(3);
  });

  it("com o veículo, as perguntas dele entram no funil", () => {
    const f = montarFunil({ marca: 4, enviou: 6 }, true);
    expect(f.linhas.map((l) => l.etapa)).toEqual(["acordo", "nome", "celular", "email", "senha", "tipo", "marca", "modelo", "ano", "uf", "enviou"]);
    expect(f.linhas[7]).toMatchObject({ etapa: "modelo", chegaram: 10, passaram: 6, pararam: 4 });
  });

  it("sem nenhuma conversa, nada quebra e ninguém parou", () => {
    const f = montarFunil({}, true);
    expect(f.abriram).toBe(0);
    expect(f.maiorParada).toBe(-1);
    expect(f.linhas.every((l) => l.pct === 0 && l.pararam === 0)).toBe(true);
    expect([f.enviaram, f.pararamComCelular, f.pararamSemCelular]).toEqual([0, 0, 0]);
  });

  it("separa quem saiu depois de deixar o celular, que dá para chamar, de quem saiu antes", () => {
    // 10 abriram: 2 + 1 + 1 saíram antes do celular; 2 + 1 depois dele; 3 enviaram
    const f = montarFunil({ abriu: 2, acordo: 1, nome: 1, celular: 2, email: 1, uf: 0, enviou: 3 }, false);
    expect(f.linhas.map((l) => [l.etapa, l.comCelular])).toEqual([
      ["acordo", false],
      ["nome", false],
      ["celular", false],
      ["email", true],
      ["senha", true],
      ["uf", true],
      ["enviou", true],
    ]);
    expect([f.enviaram, f.pararamComCelular, f.pararamSemCelular]).toEqual([3, 3, 4]);
    expect(f.enviaram + f.pararamComCelular + f.pararamSemCelular).toBe(f.abriram);
  });

  it("com o veículo, quem sai nas perguntas dele também deixou o celular", () => {
    const f = montarFunil({ nome: 1, marca: 4, enviou: 5 }, true);
    expect([f.enviaram, f.pararamComCelular, f.pararamSemCelular]).toEqual([5, 4, 1]);
  });

  it("mede até onde cada pessoa foi, contando a conferência como o último passo", () => {
    expect(progressoDa("abriu", true)).toEqual({ respondidas: 0, total: 11 });
    expect(progressoDa("nome", true)).toEqual({ respondidas: 2, total: 11 });
    expect(progressoDa("uf", true)).toEqual({ respondidas: 10, total: 11 });
    expect(progressoDa("enviou", true)).toEqual({ respondidas: 11, total: 11 });
    expect(progressoDa("email", false)).toEqual({ respondidas: 4, total: 7 });
    // O formulário deixou de pedir o veículo depois que a pessoa respondeu a marca
    expect(progressoDa("marca", false)).toEqual({ respondidas: 5, total: 7 });
  });

  it("diz em que pergunta a pessoa saiu", () => {
    expect(ondeParou("abriu", true)).toBe("De acordo com a privacidade");
    expect(ondeParou("nome", true)).toBe("Celular");
    // Quem deixou o e-mail e saiu viu a senha; quem não deixou passa pela senha sem vê-la
    expect(ondeParou("email", true)).toBe("Senha da conta");
    expect(ondeParou("senha", true)).toBe("Tipo do veículo");
    expect(ondeParou("senha", false)).toBe("Estado");
    expect(ondeParou("uf", true)).toBe("Conferência, antes de enviar");
  });
});

describe("as conversas dia a dia (RF42)", () => {
  it("um ponto por dia, do mais antigo até hoje, com zero onde ninguém abriu", () => {
    const dias = montarDiaADia([{ dia: "2026-12-22", abriram: 5, enviaram: 2 }, { dia: "2026-12-24", abriram: 3, enviaram: 0 }], 4, "2026-12-24");
    expect(dias).toEqual([
      { dia: "2026-12-21", abriram: 0, enviaram: 0 },
      { dia: "2026-12-22", abriram: 5, enviaram: 2 },
      { dia: "2026-12-23", abriram: 0, enviaram: 0 },
      { dia: "2026-12-24", abriram: 3, enviaram: 0 },
    ]);
  });

  it("passa pela virada do mês e do ano", () => {
    expect(montarDiaADia([], 5, "2027-01-02").map((d) => d.dia)).toEqual(["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(montarDiaADia([], 3, "2028-03-01").map((d) => d.dia)).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
  });

  it("deixa de fora o dia que não é do período", () => {
    const dias = montarDiaADia([{ dia: "2026-12-17", abriram: 9, enviaram: 9 }, { dia: "2026-12-25", abriram: 4, enviaram: 1 }], 7, "2026-12-24");
    expect(dias).toHaveLength(7);
    expect(dias[0]?.dia).toBe("2026-12-18");
    expect(dias.reduce((soma, d) => soma + d.abriram + d.enviaram, 0)).toBe(0);
  });

  it("a soma dos dias é o total do período", () => {
    const doBanco = [
      { dia: "2026-11-26", abriram: 2, enviaram: 1 },
      { dia: "2026-12-10", abriram: 7, enviaram: 3 },
      { dia: "2026-12-24", abriram: 28, enviaram: 4 },
    ];
    const dias = montarDiaADia(doBanco, 30, "2026-12-24");
    expect(dias).toHaveLength(30);
    expect(dias.reduce((soma, d) => soma + d.abriram, 0)).toBe(37);
    expect(dias.reduce((soma, d) => soma + d.enviaram, 0)).toBe(8);
  });
});

describe("o que o servidor aceita da conversa", () => {
  const conversa = "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

  it("cada resposta marca a etapa, e só o nome e o celular levam dado", () => {
    expect(regraDaResposta.parse({ conversa, pergunta: "nome", nome: "  Ana Souza " })).toEqual({ conversa, pergunta: "nome", nome: "Ana Souza" });
    expect(regraDaResposta.parse({ conversa, pergunta: "celular", celular: "(11) 98700-1122" })).toMatchObject({ celular: "11987001122" });
    expect(regraDaResposta.parse({ conversa, pergunta: "tipo", qualquer: "coisa" })).toEqual({ conversa, pergunta: "tipo" });
    expect(regraDaResposta.parse({ conversa, pergunta: "uf", sem_veiculo: true })).toMatchObject({ sem_veiculo: true });
  });

  it("a senha só marca a etapa: o texto dela nunca passa pela resposta (RF47)", () => {
    expect(regraDaResposta.parse({ conversa, pergunta: "senha", senha: "minha-senha-1" })).toEqual({ conversa, pergunta: "senha" });
  });

  it("recusa conversa inventada, etapa que não existe e nome com código", () => {
    expect(regraDaResposta.safeParse({ conversa: "1 or 1=1", pergunta: "acordo" }).success).toBe(false);
    expect(regraDaResposta.safeParse({ conversa, pergunta: "enviou" }).success).toBe(false);
    expect(regraDaResposta.safeParse({ conversa, pergunta: "nome", nome: "<img src=x onerror=alert(1)>" }).success).toBe(false);
    expect(regraDaResposta.safeParse({ conversa, pergunta: "nome", nome: "a".repeat(5000) }).success).toBe(false);
  });

  const envio = { conversa, nome: "Mariana Costa", celular: "(11) 98700-1122", email: "Mariana@Exemplo.com", uf: "SP" };

  it("o envio limpa o celular e o e-mail", () => {
    expect(validar(regraDoEnvio, envio).dados).toMatchObject({ nome: "Mariana Costa", celular: "11987001122", email: "mariana@exemplo.com" });
  });

  it("o estado precisa existir, inclusive contra nomes de dentro do JavaScript", () => {
    expect(validar(regraDoEnvio, { ...envio, uf: "XX" }).erros?.uf).toBe("Escolha o estado.");
    expect(validar(regraDoEnvio, { ...envio, uf: "constructor" }).erros?.uf).toBe("Escolha o estado.");
  });

  it("o envio sem e-mail é recusado no servidor, mesmo vindo de fora da tela (26/12)", () => {
    expect(validar(regraDoEnvio, { ...envio, email: "" }).erros?.email).toBe("Digite o seu e-mail.");
    expect(validar(regraDoEnvio, { ...envio, email: "   " }).erros?.email).toBe("Digite o seu e-mail.");
    expect(validar(regraDoEnvio, { ...envio, email: null }).erros?.email).toBeDefined();
    const semEmail: Record<string, unknown> = { ...envio };
    delete semEmail.email;
    expect(validar(regraDoEnvio, semEmail).erros?.email).toBeDefined();
    expect(validar(regraDoEnvio, { ...envio, email: "mariana@" }).erros?.email).toMatch(/falta alguma parte/);
  });
});

describe("a cotação que a conversa gera (RF41)", () => {
  const autor = { id: "v1", nome: "Rafael Lima", whatsapp: "11900000000", base_id: "" };

  const preparar = (id: string) => {
    const caso = casosOficiais.find((c) => c.id === id)!.entrada;
    const negociacao = { ...caso, id: "n1", numero: 7, cliente_nome: "Mariana Costa", placa: null } as unknown as Negociacao;
    const gravadas: PedidoDeGravacao[] = [];
    const deps = {
      fontes: { lerConfiguracao: async () => dados, lerVeiculosDaMarca: async () => veiculos },
      sortearToken: () => "tok",
      gravador: { gravar: async (p: PedidoDeGravacao) => (gravadas.push(p), { id: "c1", numero: 1, token: p.token }) },
    };
    const cotar = (n: Negociacao = negociacao, origem?: "site" | "area") =>
      cotarPeloSite(deps, { negociacao: n, autor: { ...autor, base_id: caso.base }, chave: "k1", hoje: caso.data, ...(origem && { origem }) });
    return { cotar, gravadas, negociacao };
  };

  it("cota com a base de quem atende, sem plano escolhido, e marca que veio do site", async () => {
    const { cotar, gravadas } = preparar("P08");
    expect(await cotar()).toEqual({ status: "ok", token: "tok" });
    expect(gravadas).toHaveLength(1);
    expect(gravadas[0]).toMatchObject({ origem: "site", criado_por: "v1", chave: "k1", status: "ok", mensalidade_centavos: null });
    expect(gravadas[0]!.retrato.entrada).toMatchObject({ base: "ligados-internos", plano: null, cupom_pct: null });
    expect(gravadas[0]!.retrato.vendedor).toEqual({ nome: "Rafael Lima", whatsapp: "11900000000" });
  });

  it("os preços são os do motor, ao centavo, como no caso de conferência", async () => {
    const { cotar, gravadas } = preparar("P08");
    await cotar();
    const r = gravadas[0]!.retrato.resultado;
    const esperado = casosOficiais.find((c) => c.id === "P08")!.esperado;
    expect(r.status).toBe("ok");
    if (r.status !== "ok" || esperado.status !== "ok") return;
    expect(r.planos.map((p) => [p.plano, p.mensalidade_final_centavos])).toEqual(esperado.planos.map((p) => [p.plano, p.mensalidade_final_centavos]));
  });

  it("fora da tabela grava a cotação e avisa, sem mostrar proposta ao cliente", async () => {
    const { cotar, gravadas } = preparar("P06");
    expect(await cotar()).toEqual({ status: "fora_da_tabela" });
    expect(gravadas[0]?.status).toBe("fora_da_tabela");
  });

  it("cotada depois que o cliente corrigiu o veículo, vem marcada como da área do cliente (RF47, 26/12)", async () => {
    const { cotar, gravadas, negociacao } = preparar("P08");
    expect(await cotar(negociacao, "area")).toEqual({ status: "ok", token: "tok" });
    expect(gravadas[0]).toMatchObject({ origem: "area", criado_por: "v1", status: "ok" });
  });

  it("sem o veículo, não cota: o vendedor completa", async () => {
    const { cotar, gravadas, negociacao } = preparar("P08");
    expect(await cotar({ ...negociacao, tipo: null, marca: null, modelo: null, valor_fipe_centavos: null })).toBeNull();
    expect(gravadas).toHaveLength(0);
  });
});
