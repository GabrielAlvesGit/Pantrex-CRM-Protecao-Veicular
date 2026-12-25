import { describe, expect, it } from "vitest";
import {
  contaNaConversa, entrarNaArea, regraDaContaNova, regraDaNovaSenha, type Contas, type Entrada, type TipoDaConta,
} from "@/application/conta";
import { lerSenha, situacaoDoPedido, veiculoDoPedido, type CobrancaDoCliente, type PedidoDoCliente } from "@/domain/conta";

describe("a senha da conta (RF47)", () => {
  it("aceita de 8 a 72 bytes, do jeito que a pessoa digitou", () => {
    expect(lerSenha("cachorro7")).toEqual({ valor: "cachorro7" });
    expect(lerSenha(" duas palavras ")).toEqual({ valor: " duas palavras " });
    expect(lerSenha("a1".repeat(36))).toEqual({ valor: "a1".repeat(36) });
  });

  it("recusa a vazia, a curta e a comprida demais", () => {
    expect(lerSenha("")).toEqual({ erro: "Crie uma senha com pelo menos 8 caracteres." });
    expect(lerSenha("        ")).toEqual({ erro: "Crie uma senha com pelo menos 8 caracteres." });
    expect(lerSenha("abc1234")).toEqual({ erro: "Use pelo menos 8 caracteres." });
    expect(lerSenha(`${"a1".repeat(36)}x`)).toEqual({ erro: "Use até 72 caracteres." });
    // A letra com acento ocupa 2 bytes: 37 delas passam do que o login guarda
    expect(lerSenha("é".repeat(37))).toEqual({ erro: "Use até 72 caracteres." });
  });

  it("recusa a que qualquer um tenta primeiro", () => {
    for (const obvia of ["12345678", "Senha123", "aaaaaaaa", "PANTREX123", "11111111111"])
      expect(lerSenha(obvia)).toEqual({ erro: "Essa senha é fácil de adivinhar. Misture letras e números." });
  });
});

describe("o que o servidor aceita para a conta (RF47)", () => {
  const conversa = "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

  it("a conta nova limpa o e-mail, o nome e o celular, e passa a senha pela mesma regra da tela", () => {
    const r = regraDaContaNova.parse({ conversa, email: " Ana@Cliente.com ", senha: "cachorro7", nome: " Ana  Souza ", celular: "(11) 98888-7777" });
    expect(r).toEqual({ conversa, email: "ana@cliente.com", senha: "cachorro7", nome: "Ana Souza", celular: "11988887777" });
    expect(regraDaContaNova.safeParse({ conversa, email: "ana@cliente.com", senha: "12345678", nome: "Ana", celular: "11988887777" }).success).toBe(false);
  });

  it("a senha nova pelo link: o código precisa estar inteiro, e a senha passa pela regra antes de gastar o link", () => {
    const codigo = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15";
    expect(regraDaNovaSenha.parse({ codigo, senha: "cachorro7" })).toEqual({ codigo, senha: "cachorro7" });
    for (const ruim of ["", "curto", `${codigo}#`, `${codigo} or 1=1`, "x".repeat(201)])
      expect(regraDaNovaSenha.safeParse({ codigo: ruim, senha: "cachorro7" }).success).toBe(false);
    expect(regraDaNovaSenha.safeParse({ codigo, senha: "senha123" }).success).toBe(false);
  });
});

/** Um Supabase Auth de mentira, que anota o que o caso de uso pediu */
function contasFalsas(tipo: TipoDaConta, { criar = "criada", entrar = "ok" }: { criar?: "criada" | "existe" | "senha_fraca"; entrar?: Entrada } = {}) {
  const chamadas: string[] = [];
  const contas: Contas = {
    tipoDaConta: async (email) => (chamadas.push(`tipo ${email}`), tipo),
    criar: async (d) => (chamadas.push(`criar ${d.email} ${d.nome}`), criar),
    entrar: async (email) => (chamadas.push(`entrar ${email}`), entrar),
  };
  return { contas, chamadas };
}

const DADOS = { email: "ana@cliente.com", senha: "cachorro7", nome: "Ana Souza", celular: "11988887777" };

describe("a conta na conversa (RF47)", () => {
  it("e-mail novo: cria a conta de cliente e já entra", async () => {
    const { contas, chamadas } = contasFalsas(null);
    expect(await contaNaConversa(contas, { ...DADOS, modo: "criar" })).toEqual({ situacao: "entrou", criada: true });
    expect(chamadas).toEqual(["tipo ana@cliente.com", "criar ana@cliente.com Ana Souza", "entrar ana@cliente.com"]);
  });

  it("e-mail que já tem conta de cliente: nunca cria outra, e quem acerta a senha entra", async () => {
    const { contas, chamadas } = contasFalsas("cliente");
    expect(await contaNaConversa(contas, { ...DADOS, modo: "criar" })).toEqual({ situacao: "entrou", criada: false });
    expect(chamadas).toEqual(["tipo ana@cliente.com", "entrar ana@cliente.com"]);
  });

  it("e-mail com conta e senha que não é a dela: a conversa pede a senha da conta", async () => {
    const { contas } = contasFalsas("cliente", { entrar: "senha_errada" });
    expect(await contaNaConversa(contas, { ...DADOS, modo: "criar" })).toEqual({ situacao: "pede_senha" });
    expect(await contaNaConversa(contas, { ...DADOS, modo: "entrar" })).toEqual({ situacao: "erro", motivo: "senha_errada" });
  });

  it("e-mail da equipe: responde igual à conta de cliente com a senha errada, sem nem tentar a senha", async () => {
    for (const tipo of ["equipe", "outra"] as const) {
      const { contas, chamadas } = contasFalsas(tipo);
      // A mesma resposta do teste de cima: a conversa não conta quem é da equipe
      expect(await contaNaConversa(contas, { ...DADOS, modo: "criar" })).toEqual({ situacao: "pede_senha" });
      expect(await contaNaConversa(contas, { ...DADOS, modo: "entrar" })).toEqual({ situacao: "erro", motivo: "senha_errada" });
      // Entrar criaria uma sessão nova e derrubaria a do painel
      expect(chamadas.every((c) => c.startsWith("tipo "))).toBe(true);
    }
  });

  it("outra conversa criou a conta no mesmo instante: entra nela com a mesma senha", async () => {
    const { contas, chamadas } = contasFalsas(null, { criar: "existe" });
    expect(await contaNaConversa(contas, { ...DADOS, modo: "criar" })).toEqual({ situacao: "entrou", criada: false });
    expect(chamadas.at(-1)).toBe("entrar ana@cliente.com");
  });

  it("senha recusada pelo login e tentativas demais viram erro, sem entrar", async () => {
    const fraca = contasFalsas(null, { criar: "senha_fraca" });
    expect(await contaNaConversa(fraca.contas, { ...DADOS, modo: "criar" })).toEqual({ situacao: "erro", motivo: "senha_fraca" });
    expect(fraca.chamadas.some((c) => c.startsWith("entrar"))).toBe(false);
    const demais = contasFalsas("cliente", { entrar: "muitas_tentativas" });
    expect(await contaNaConversa(demais.contas, { ...DADOS, modo: "entrar" })).toEqual({ situacao: "erro", motivo: "muitas_tentativas" });
  });
});

describe("entrar na área do cliente (RF47)", () => {
  it("só a conta de cliente entra; a da equipe e o e-mail sem conta recebem senha errada, sem tentar", async () => {
    expect(await entrarNaArea(contasFalsas("cliente").contas, DADOS)).toBe("ok");
    expect(await entrarNaArea(contasFalsas("cliente", { entrar: "senha_errada" }).contas, DADOS)).toBe("senha_errada");
    for (const tipo of ["equipe", "outra", null] as const) {
      const { contas, chamadas } = contasFalsas(tipo);
      expect(await entrarNaArea(contas, DADOS)).toBe("senha_errada");
      expect(chamadas).toEqual(["tipo ana@cliente.com"]);
    }
  });
});

const HOJE = "2026-12-26";

const cobranca = (c: Partial<CobrancaDoCliente> = {}): CobrancaDoCliente => ({
  tipo: "primeira",
  status: "pendente",
  conferir: null,
  vencimento: "2026-12-28",
  valor_centavos: 40_000,
  paga_em: null,
  criada_em: "2026-12-26T12:00:00Z",
  plano_nome: "Essencial",
  mensalidade_centavos: 24_805,
  link: "https://sandbox.asaas.com/i/primeira",
  ...c,
});

const pedido = (p: Partial<PedidoDoCliente> = {}): PedidoDoCliente => ({
  id: "p1",
  numero: 42,
  criado_em: "2026-12-26T12:00:00Z",
  tipo: "carro",
  marca: "Fiat",
  modelo: "Argo 1.0",
  ano_modelo: 2022,
  uf: "SP",
  etapa_tipo: "aberta",
  vendedor: "Rafael",
  whatsapp: "11900000000",
  cotacao: { token: "tok", valida_ate: "2027-01-02", status: "ok" },
  cobrancas: [],
  assinatura: null,
  ...p,
});

describe("em que pé está o pedido, para o cliente (RF47)", () => {
  it("sem proposta, ou sem plano para o veículo: o consultor está analisando", () => {
    expect(situacaoDoPedido(pedido({ cotacao: null }), HOJE)).toEqual({ tipo: "em_analise" });
    expect(situacaoDoPedido(pedido({ cotacao: { token: "t", valida_ate: null, status: "fora_da_tabela" } }), HOJE)).toEqual({ tipo: "em_analise" });
  });

  it("proposta pronta até a validade; depois dela, vencida", () => {
    expect(situacaoDoPedido(pedido(), HOJE)).toEqual({ tipo: "proposta_pronta", ate: "2027-01-02" });
    expect(situacaoDoPedido(pedido({ cotacao: { token: "t", valida_ate: HOJE, status: "ok" } }), HOJE)).toEqual({ tipo: "proposta_pronta", ate: HOJE });
    expect(situacaoDoPedido(pedido({ cotacao: { token: "t", valida_ate: "2026-12-25", status: "ok" } }), HOJE)).toEqual({ tipo: "proposta_vencida" });
  });

  it("Pix gerado: aguarda o pagamento até o vencimento; passou dele, o Pix venceu", () => {
    expect(situacaoDoPedido(pedido({ cobrancas: [cobranca()] }), HOJE)).toEqual({
      tipo: "aguardando", vencimento: "2026-12-28", link: "https://sandbox.asaas.com/i/primeira",
    });
    expect(situacaoDoPedido(pedido({ cobrancas: [cobranca({ vencimento: "2026-12-25" })] }), HOJE)).toEqual({ tipo: "pix_vencido" });
  });

  it("Pix pago: a proteção está ativa, com o plano pago e a próxima mensalidade", () => {
    const mensalidade = cobranca({ tipo: "mensalidade", vencimento: "2027-01-26", valor_centavos: 24_805, link: "https://sandbox.asaas.com/i/m1" });
    const s = situacaoDoPedido(
      pedido({ etapa_tipo: "ganha", cobrancas: [cobranca({ status: "paga", paga_em: "2026-12-26T13:00:00Z", link: null }), mensalidade] }),
      HOJE,
    );
    expect(s).toEqual({ tipo: "ativa", plano: "Essencial", desde: "2026-12-26T13:00:00Z", proxima: mensalidade });
  });

  it("venda fechada pelo consultor, sem Pix: ativa, sem inventar plano nem data", () => {
    expect(situacaoDoPedido(pedido({ etapa_tipo: "ganha" }), HOJE)).toEqual({ tipo: "ativa", plano: null, desde: null, proxima: null });
  });

  it("pagamento a conferir não vira proteção ativa, nem na etapa ganha", () => {
    const aConferir = cobranca({ status: "paga", paga_em: "2026-12-26T13:00:00Z", conferir: "dobro" });
    expect(situacaoDoPedido(pedido({ cobrancas: [aConferir] }), HOJE)).toEqual({ tipo: "em_conferencia" });
    expect(situacaoDoPedido(pedido({ etapa_tipo: "ganha", cobrancas: [aConferir] }), HOJE)).toEqual({ tipo: "em_conferencia" });
  });

  it("mensalidade vencida vem antes de tudo, com o total, os dias e o link da mais antiga", () => {
    const paga = cobranca({ status: "paga", paga_em: "2026-10-20T13:00:00Z" });
    const outubro = cobranca({ tipo: "mensalidade", status: "vencida", vencimento: "2026-11-20", valor_centavos: 24_805, link: "https://sandbox.asaas.com/i/nov" });
    const dezembro = cobranca({ tipo: "mensalidade", status: "vencida", vencimento: "2026-12-20", valor_centavos: 24_805, link: "https://sandbox.asaas.com/i/dez" });
    expect(situacaoDoPedido(pedido({ etapa_tipo: "ganha", cobrancas: [dezembro, paga, outubro] }), HOJE)).toEqual({
      tipo: "em_aberto", dias: 36, total_centavos: 49_610, quantas: 2, link: "https://sandbox.asaas.com/i/nov",
    });
  });

  it("pedido perdido, sem nada a pagar: encerrado", () => {
    expect(situacaoDoPedido(pedido({ etapa_tipo: "perdida" }), HOJE)).toEqual({ tipo: "encerrado" });
  });
});

describe("o veículo do pedido (RF47)", () => {
  it("marca, modelo e ano; sem o veículo, nada", () => {
    expect(veiculoDoPedido(pedido())).toBe("Fiat Argo 1.0, 2022");
    expect(veiculoDoPedido(pedido({ ano_modelo: null }))).toBe("Fiat Argo 1.0");
    expect(veiculoDoPedido(pedido({ marca: null, modelo: null }))).toBeNull();
  });
});
