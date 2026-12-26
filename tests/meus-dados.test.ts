import { afterEach, describe, expect, it, vi } from "vitest";
import {
  mudarMeuEmail, mudarMeusDados, mudarMinhaSenha, regraDaSenhaNova, regraDoEmailNovo, regraDosMeusDados,
  type CadastroNoAsaas, type ContaDoCliente, type DadosDaConta, type Entrada, type MudancaNaConta, type TipoDaConta,
} from "@/application/conta";
import { contarDados, lerDadosDoHistorico } from "@/domain/conta";

const conta: DadosDaConta = { id: "conta-1", nome: "Juliana Prado", celular: "11988887777", email: "juliana@cliente.com" };

interface Opcoes {
  senha?: Entrada;
  tipo?: TipoDaConta;
  gravar?: "ok" | "existe";
  troca?: Entrada | "mesma" | "fraca";
  pedidos?: number;
  clientes?: string[];
  asaasFora?: boolean;
  historicoFora?: boolean;
}

/** O login, o banco e o Asaas de mentira: cada um anota o que recebeu, na ordem */
function falsos(o: Opcoes = {}) {
  const passos: string[] = [];
  const gravados: MudancaNaConta[] = [];
  const levados: MudancaNaConta[] = [];
  const noAsaas: { cliente: string; dados: MudancaNaConta }[] = [];
  const contas: ContaDoCliente = {
    async conferirSenha(email) {
      passos.push(`conferir ${email}`);
      return o.senha ?? "ok";
    },
    async tipoDaConta(email) {
      passos.push(`tipo ${email}`);
      return o.tipo ?? null;
    },
    async gravar(_, mudanca) {
      passos.push("gravar");
      gravados.push(mudanca);
      return o.gravar ?? "ok";
    },
    async trocarSenha(email) {
      passos.push(`trocar ${email}`);
      return o.troca ?? "ok";
    },
    async levarAosPedidos(_, mudanca) {
      passos.push("pedidos");
      levados.push(mudanca);
      return { pedidos: o.pedidos ?? 0, clientes: o.clientes ?? [] };
    },
    async registrarSenha() {
      passos.push("historico");
      if (o.historicoFora) throw new Error("banco fora do ar");
    },
  };
  const asaas: CadastroNoAsaas = {
    async atualizarCliente(cliente, dados) {
      passos.push(`asaas ${cliente}`);
      noAsaas.push({ cliente, dados });
      if (o.asaasFora) throw new Error("Asaas fora do ar");
    },
  };
  return { portas: { contas, asaas }, passos, gravados, levados, noAsaas };
}

afterEach(() => vi.restoreAllMocks());

describe("o que o servidor aceita nos dados da conta (RF58)", () => {
  it("o nome e o celular passam pelas mesmas regras da conversa em que a conta nasceu, e pedem a senha de hoje", () => {
    expect(regraDosMeusDados.parse({ nome: " Juliana  Prado ", celular: "(11) 97777-6666", senha_atual: "a de hoje" })).toEqual({
      nome: "Juliana Prado",
      celular: "11977776666",
      senha_atual: "a de hoje",
    });
    expect(regraDosMeusDados.safeParse({ nome: "", celular: "11977776666", senha_atual: "a de hoje" }).success).toBe(false);
    expect(regraDosMeusDados.safeParse({ nome: "Juliana Prado", celular: "123", senha_atual: "a de hoje" }).success).toBe(false);
    // O celular é por onde o consultor manda o link de nova senha: sem a senha de hoje, nada muda
    expect(regraDosMeusDados.safeParse({ nome: "Juliana Prado", celular: "11977776666", senha_atual: "" }).success).toBe(false);
  });

  it("o e-mail novo chega limpo e precisa da senha de hoje", () => {
    expect(regraDoEmailNovo.parse({ email: " Nova@Cliente.com ", senha_atual: "a de hoje" })).toEqual({ email: "nova@cliente.com", senha_atual: "a de hoje" });
    const sem = regraDoEmailNovo.safeParse({ email: "nova@cliente.com", senha_atual: "" });
    expect(sem.success).toBe(false);
    expect(sem.error?.issues[0]?.message).toBe("Digite a sua senha atual.");
  });

  it("a senha nova passa pela regra da senha; a de hoje, não: ela pode ser de antes da regra", () => {
    expect(regraDaSenhaNova.parse({ senha_atual: "curta", senha: "cachorro7" })).toEqual({ senha_atual: "curta", senha: "cachorro7" });
    expect(regraDaSenhaNova.safeParse({ senha_atual: "curta", senha: "12345678" }).success).toBe(false);
  });
});

describe("o nome e o celular (RF58)", () => {
  const comSenha = (dados: { nome: string; celular: string }) => ({ ...dados, senha_atual: "a de hoje" });

  it("confere a senha de hoje antes de tudo: errada, nada muda no login, nos pedidos nem no Asaas", async () => {
    for (const senha of ["senha_errada", "muitas_tentativas"] as const) {
      const f = falsos({ senha, pedidos: 2, clientes: ["cus_1"] });
      expect(await mudarMeusDados(f.portas, conta, comSenha({ nome: conta.nome, celular: "11977776666" }))).toEqual({ situacao: "erro", motivo: senha });
      expect(f.passos).toEqual(["conferir juliana@cliente.com"]);
    }
  });

  it("nada mudou em lugar nenhum: diz que já são os dados, sem gravar no login nem chamar o Asaas", async () => {
    const f = falsos();
    expect(await mudarMeusDados(f.portas, conta, comSenha({ nome: conta.nome, celular: conta.celular }))).toEqual({ situacao: "igual" });
    expect(f.passos).toEqual(["conferir juliana@cliente.com", "pedidos"]);
    expect(f.gravados).toEqual([]);
  });

  it("mudou o celular: o login grava só ele; os pedidos e o Asaas recebem os dois, uma vez por cliente de lá", async () => {
    const f = falsos({ pedidos: 2, clientes: ["cus_1", "cus_1", "cus_2"] });
    const novos = { nome: conta.nome, celular: "11977776666" };
    expect(await mudarMeusDados(f.portas, conta, comSenha(novos))).toEqual({ situacao: "salvo", pedidos: 2 });
    expect(f.gravados).toEqual([{ celular: "11977776666" }]);
    expect(f.levados).toEqual([novos]);
    expect(f.noAsaas).toEqual([{ cliente: "cus_1", dados: novos }, { cliente: "cus_2", dados: novos }]);
    expect(f.passos).toEqual(["conferir juliana@cliente.com", "gravar", "pedidos", "asaas cus_1", "asaas cus_2"]);
  });

  it("o login já estava certo, mas um pedido ficou para trás numa tentativa que caiu: acerta o pedido", async () => {
    const f = falsos({ pedidos: 1 });
    expect(await mudarMeusDados(f.portas, conta, comSenha({ nome: conta.nome, celular: conta.celular }))).toEqual({ situacao: "salvo", pedidos: 1 });
    expect(f.gravados).toEqual([]);
  });

  it("conta sem pedido: salva no login do mesmo jeito", async () => {
    const f = falsos();
    expect(await mudarMeusDados(f.portas, conta, comSenha({ nome: "Juliana Prado Lima", celular: conta.celular }))).toEqual({ situacao: "salvo", pedidos: 0 });
    expect(f.gravados).toEqual([{ nome: "Juliana Prado Lima" }]);
  });

  it("o Asaas fora do ar não desfaz nada: os dados ficam salvos, e a falha vai para o log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const f = falsos({ pedidos: 1, clientes: ["cus_1"], asaasFora: true });
    expect(await mudarMeusDados(f.portas, conta, comSenha({ nome: "Juliana Prado Lima", celular: conta.celular }))).toEqual({ situacao: "salvo", pedidos: 1 });
    expect(log).toHaveBeenCalledWith("Cliente do Asaas sem os dados novos:", "Asaas fora do ar");
  });
});

describe("o e-mail de acesso (RF58)", () => {
  const novo = { email: "nova@cliente.com", senha_atual: "a de hoje" };

  it("confere a senha de hoje antes de tudo: errada, nem pergunta se o e-mail novo tem conta", async () => {
    for (const senha of ["senha_errada", "muitas_tentativas"] as const) {
      const f = falsos({ senha });
      expect(await mudarMeuEmail(f.portas, conta, novo)).toEqual({ situacao: "erro", motivo: senha });
      expect(f.passos).toEqual(["conferir juliana@cliente.com"]);
    }
  });

  it("e-mail que já tem conta, de cliente, da equipe ou outra: em uso, sem dizer de quem, e nada muda", async () => {
    for (const tipo of ["cliente", "equipe", "outra"] as const) {
      const f = falsos({ tipo });
      expect(await mudarMeuEmail(f.portas, conta, novo)).toEqual({ situacao: "erro", motivo: "em_uso" });
      expect(f.gravados).toEqual([]);
      expect(f.levados).toEqual([]);
    }
  });

  it("outra conta chegou ao e-mail entre a pergunta e a gravação: em uso, e os pedidos ficam como estão", async () => {
    const f = falsos({ gravar: "existe" });
    expect(await mudarMeuEmail(f.portas, conta, novo)).toEqual({ situacao: "erro", motivo: "em_uso" });
    expect(f.levados).toEqual([]);
  });

  it("e-mail livre: o login grava, e depois os pedidos e o Asaas recebem o e-mail novo", async () => {
    const f = falsos({ pedidos: 2, clientes: ["cus_1"] });
    expect(await mudarMeuEmail(f.portas, conta, novo)).toEqual({ situacao: "salvo", pedidos: 2 });
    expect(f.passos).toEqual(["conferir juliana@cliente.com", "tipo nova@cliente.com", "gravar", "pedidos", "asaas cus_1"]);
    expect(f.gravados).toEqual([{ email: "nova@cliente.com" }]);
    expect(f.levados).toEqual([{ email: "nova@cliente.com" }]);
  });

  it("o mesmo e-mail de hoje: não pede a senha, só acerta um pedido que tenha ficado para trás", async () => {
    const igual = falsos();
    expect(await mudarMeuEmail(igual.portas, conta, { email: conta.email, senha_atual: "" })).toEqual({ situacao: "igual" });
    expect(igual.passos).toEqual(["pedidos"]);
    const atrasado = falsos({ pedidos: 1 });
    expect(await mudarMeuEmail(atrasado.portas, conta, { email: conta.email, senha_atual: "" })).toEqual({ situacao: "salvo", pedidos: 1 });
    expect(atrasado.gravados).toEqual([]);
  });
});

describe("a senha da área (RF58)", () => {
  it("a nova igual à de hoje: recusa sem ir ao login", async () => {
    const f = falsos();
    expect(await mudarMinhaSenha(f.portas, conta, { senha_atual: "cachorro7", senha: "cachorro7" })).toEqual({ situacao: "erro", motivo: "mesma" });
    expect(f.passos).toEqual([]);
  });

  it("o login recusa: a senha de hoje errada, tentativas demais ou a nova fraca, e nada entra no histórico", async () => {
    for (const troca of ["senha_errada", "muitas_tentativas", "fraca", "mesma"] as const) {
      const f = falsos({ troca });
      expect(await mudarMinhaSenha(f.portas, conta, { senha_atual: "a de hoje", senha: "cachorro7" })).toEqual({ situacao: "erro", motivo: troca });
      expect(f.passos).toEqual(["trocar juliana@cliente.com"]);
    }
  });

  it("trocada: entra no histórico dos pedidos; se o histórico falhar, a senha nova vale do mesmo jeito", async () => {
    const f = falsos();
    expect(await mudarMinhaSenha(f.portas, conta, { senha_atual: "a de hoje", senha: "cachorro7" })).toEqual({ situacao: "salvo", pedidos: 0 });
    expect(f.passos).toEqual(["trocar juliana@cliente.com", "historico"]);

    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fora = falsos({ historicoFora: true });
    expect(await mudarMinhaSenha(fora.portas, conta, { senha_atual: "a de hoje", senha: "cachorro7" })).toEqual({ situacao: "salvo", pedidos: 0 });
    expect(log).toHaveBeenCalledWith("Troca de senha no histórico:", "banco fora do ar");
  });
});

describe("a mudança no histórico do vendedor (RF58)", () => {
  // Como o banco grava (supabase/migrations/20261226200000_meus_dados.sql)
  const evento = (de: object, para: object) => JSON.stringify({ quem: "cliente", acao: "dados", de, para });

  it("conta cada dado que mudou, de quê para quê, com o celular formatado", () => {
    const d = lerDadosDoHistorico(evento({ nome: "Juliana Prado", celular: "11988887777" }, { nome: "Juliana Prado Lima", celular: "11977776666" }));
    expect(d).not.toBeNull();
    expect(contarDados(d!)).toBe(
      "O cliente atualizou os dados pela área do cliente: nome de Juliana Prado para Juliana Prado Lima; celular de (11) 98888-7777 para (11) 97777-6666",
    );
  });

  it("o e-mail que o pedido não tinha aparece como novo", () => {
    const d = lerDadosDoHistorico(evento({ email: null }, { email: "nova@cliente.com" }));
    expect(contarDados(d!)).toBe("O cliente atualizou os dados pela área do cliente: e-mail nova@cliente.com, que o pedido não tinha");
  });

  it("outro evento de edição, ou um detalhe quebrado, não vira esta frase", () => {
    const veiculo = JSON.stringify({ quem: "cliente", acao: "veiculo", de: null, para: { marca: "Fiat" } });
    for (const detalhe of [null, "", "{", "null", "[]", veiculo, evento({}, {}), evento({ nome: 7 }, { nome: "Ana" }), evento({}, { nome: "Ana" }), JSON.stringify({ quem: "vendedor", acao: "dados", de: {}, para: { nome: "Ana" } })])
      expect(lerDadosDoHistorico(detalhe)).toBeNull();
  });
});
