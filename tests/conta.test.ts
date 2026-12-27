import { describe, expect, it } from "vitest";
import {
  areaComContaLogada, areaComSenha, contaNaConversa, entrarNaArea, regraDaAreaNova, regraDaContaNova, regraDaNovaSenha,
  type Contas, type Entrada, type Ligacao, type PedidoDaProposta, type TipoDaConta,
} from "@/application/conta";
import {
  areaDepoisDePagar,
  contarVeiculo,
  correcaoDoVeiculo,
  destinoDaArea,
  lerSenha,
  lerVeiculoDoHistorico,
  pagamentosDoCliente,
  planosParaTrocar,
  proximaMensalidade,
  reembolsoSeCancelarHoje,
  situacaoDoPedido,
  valeAteSeCancelarHoje,
  veiculoDoPedido,
  type AssinaturaDoCliente,
  type CobrancaDoCliente,
  type PedidoDoCliente,
} from "@/domain/conta";
import type { PlanoCotado } from "@/domain/tipos";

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

describe("a área do cliente pela proposta (RF51)", () => {
  // O consultor anotou o e-mail: sem ele, a proposta não cria o acesso
  const PEDIDO: PedidoDaProposta = { conta_id: null, cliente_email: "ana@cliente.com", cliente_nome: "Ana Souza", cliente_celular: "11988887777" };
  const SENHA = { email: "ana@cliente.com", senha: "cachorro7" };

  /** O banco de mentira: anota cada ligação e responde o que o teste pedir */
  function portas(tipo: TipoDaConta, { ligacao = "ligada", entrar = "ok" }: { ligacao?: Ligacao; entrar?: Entrada } = {}) {
    const { contas, chamadas } = contasFalsas(tipo, { entrar });
    return { portas: { contas, ligar: async (email: string) => (chamadas.push(`ligar ${email}`), ligacao) }, chamadas };
  }

  it("o servidor aceita só o e-mail e a senha nova, pela mesma regra da conversa", () => {
    expect(regraDaAreaNova.parse({ email: " Ana@Cliente.com ", senha: "cachorro7", nome: "outro", conta_id: "x" })).toEqual(SENHA);
    expect(regraDaAreaNova.safeParse({ email: "ana@cliente.com", senha: "12345678" }).success).toBe(false);
    expect(regraDaAreaNova.safeParse({ email: "ana", senha: "cachorro7" }).success).toBe(false);
  });

  it("com o e-mail anotado: cria a conta com o nome e o celular do pedido, entra e liga o pedido", async () => {
    const { portas: p, chamadas } = portas(null);
    expect(await areaComSenha(p, PEDIDO, { ...SENHA, modo: "criar" })).toEqual({ situacao: "pronta", criada: true });
    expect(chamadas).toEqual(["tipo ana@cliente.com", "criar ana@cliente.com Ana Souza", "entrar ana@cliente.com", "ligar ana@cliente.com"]);
  });

  it("sem e-mail anotado, ninguém fica com o pedido pelo link: nem com senha nova, nem com a conta logada", async () => {
    // O link circula: quem o usasse primeiro ficaria com o pedido de outra pessoa (revisão de segurança, 26/12)
    const semEmail = { ...PEDIDO, cliente_email: null };
    for (const modo of ["criar", "entrar"] as const) {
      const { portas: p, chamadas } = portas(null);
      expect(await areaComSenha(p, semEmail, { ...SENHA, modo })).toEqual({ situacao: "erro", motivo: "sem_email" });
      expect(chamadas).toEqual([]);
    }
    const logada = portas(null);
    expect(await areaComContaLogada(logada.portas, semEmail, { id: "conta-1", email: "ana@cliente.com" })).toEqual({ situacao: "erro", motivo: "sem_email" });
    expect(logada.chamadas).toEqual([]);
  });

  it("com o e-mail anotado pelo consultor: só ele liga, e a diferença é barrada antes de criar a conta", async () => {
    const igual = portas(null);
    const anotado = { ...PEDIDO, cliente_email: " ANA@cliente.com " };
    expect(await areaComSenha(igual.portas, anotado, { ...SENHA, modo: "criar" })).toEqual({ situacao: "pronta", criada: true });

    const outro = portas(null);
    expect(await areaComSenha(outro.portas, { ...PEDIDO, cliente_email: "bia@cliente.com" }, { ...SENHA, modo: "criar" })).toEqual({
      situacao: "erro",
      motivo: "outro_email",
    });
    // Nenhuma conta nasce sem pedido
    expect(outro.chamadas).toEqual([]);
  });

  it("o pedido ganhou área com a página aberta: não cria nada", async () => {
    const { portas: p, chamadas } = portas(null);
    expect(await areaComSenha(p, { ...PEDIDO, conta_id: "conta-1" }, { ...SENHA, modo: "criar" })).toEqual({ situacao: "erro", motivo: "ja_tem_area" });
    expect(chamadas).toEqual([]);
  });

  it("e-mail que já tem conta: pede a senha dela e só liga depois que ela confere", async () => {
    const errada = portas("cliente", { entrar: "senha_errada" });
    expect(await areaComSenha(errada.portas, PEDIDO, { ...SENHA, modo: "criar" })).toEqual({ situacao: "pede_senha" });
    expect(await areaComSenha(errada.portas, PEDIDO, { ...SENHA, modo: "entrar" })).toEqual({ situacao: "erro", motivo: "senha_errada" });
    expect(errada.chamadas.some((c) => c.startsWith("ligar"))).toBe(false);

    const certa = portas("cliente");
    expect(await areaComSenha(certa.portas, PEDIDO, { ...SENHA, modo: "entrar" })).toEqual({ situacao: "pronta", criada: false });
    expect(certa.chamadas).toEqual(["tipo ana@cliente.com", "entrar ana@cliente.com", "ligar ana@cliente.com"]);
  });

  it("e-mail da equipe: a mesma resposta da senha errada, sem tentar a senha e sem ligar", async () => {
    const { portas: p, chamadas } = portas("equipe");
    expect(await areaComSenha(p, PEDIDO, { ...SENHA, modo: "criar" })).toEqual({ situacao: "pede_senha" });
    expect(chamadas).toEqual(["tipo ana@cliente.com"]);
  });

  it("o banco confere de novo com o pedido travado: a recusa dele chega como motivo", async () => {
    for (const ligacao of ["outra_conta", "outro_email", "sem_email"] as const)
      expect(await areaComSenha(portas(null, { ligacao }).portas, PEDIDO, { ...SENHA, modo: "criar" })).toEqual({ situacao: "erro", motivo: ligacao });
  });

  it("quem já está logado continua com a conta da sessão, sem senha", async () => {
    const conta = { id: "conta-1", email: "ana@cliente.com" };
    const livre = portas(null);
    expect(await areaComContaLogada(livre.portas, PEDIDO, conta)).toEqual({ situacao: "pronta", criada: false });
    expect(livre.chamadas).toEqual(["ligar ana@cliente.com"]);

    // Já está nesta conta: pronto, sem gravar nada. Em outra, de outro e-mail ou sem e-mail: barrado sem ligar
    const casos: [PedidoDaProposta, unknown][] = [
      [{ ...PEDIDO, conta_id: "conta-1" }, { situacao: "pronta", criada: false }],
      [{ ...PEDIDO, conta_id: "conta-2" }, { situacao: "erro", motivo: "outra_conta" }],
      [{ ...PEDIDO, cliente_email: "bia@cliente.com" }, { situacao: "erro", motivo: "outro_email" }],
      [{ ...PEDIDO, cliente_email: null }, { situacao: "erro", motivo: "sem_email" }],
    ];
    for (const [pedido, esperado] of casos) {
      const { portas: p, chamadas } = portas(null);
      expect(await areaComContaLogada(p, pedido, conta)).toEqual(esperado);
      expect(chamadas).toEqual([]);
    }
  });

  it("o login volta só para uma conversa, um pagamento ou o aviso de pagamento da própria área", () => {
    const pagar = "/conta/pedidos/12/pagar/3f1c9a52-8d4e-4b7a-9c21-5e6f7a8b9c0d";
    const bons = ["/conta/pedidos/12/atendimentos", "/conta/pedidos/12/atendimentos?assunto=proposta_nova", "/conta/atendimentos/7", pagar];
    for (const bom of [...bons, areaDepoisDePagar(12)]) expect(destinoDaArea(bom)).toBe(bom);
    expect(areaDepoisDePagar(12)).toBe("/conta?pago=12");
    for (const ruim of [
      "//golpe.com/conta/atendimentos/7", "https://golpe.com", "/conta", "/painel", "/conta/pedidos/0/atendimentos",
      "/conta/pedidos/12/atendimentos?assunto=x&para=//golpe.com", "/conta/atendimentos/7\n", "/conta/../painel",
      "/conta/atendimentos/7#x", null, 7, ["/conta/atendimentos/7"],
      // RF57: só o id de uma cobrança, inteiro
      "/conta/pedidos/12/pagar/x", `${pagar}?para=//golpe.com`, `${pagar}/..`, "/conta/pedidos/12/pagar/",
      // O aviso do pagamento: só o número do pedido, e nada depois
      "/conta?pago=0", "/conta?pago=x", "/conta?pago=12&para=//golpe.com", "/conta?pago=12#x", "/conta?pago=", "/conta/?pago=12",
    ])
      expect(destinoDaArea(ruim)).toBeNull();
  });
});

const HOJE = "2026-12-26";

const cobranca = (c: Partial<CobrancaDoCliente> = {}): CobrancaDoCliente => ({
  id: "c1",
  tipo: "primeira",
  forma: "pix",
  status: "pendente",
  conferir: null,
  vencimento: "2026-12-28",
  valor_centavos: 40_000,
  paga_em: null,
  criada_em: "2026-12-26T12:00:00Z",
  plano_nome: "Essencial",
  mensalidade_centavos: 24_805,
  cartao_bandeira: null,
  cartao_final: null,
  comprovante: null,
  contestada_em: null,
  ...c,
});

const assinatura = (a: Partial<AssinaturaDoCliente> = {}): AssinaturaDoCliente => ({
  plano: "essencial",
  plano_nome: "Essencial",
  valor_centavos: 24_805,
  primeiro_vencimento: "2027-01-26",
  forma: "pix",
  automatica: false,
  cartao_bandeira: null,
  cartao_final: null,
  cancelada_em: null,
  quem_cancelou: null,
  vale_ate: null,
  reembolso_centavos: null,
  troca_plano: null,
  troca_plano_nome: null,
  troca_valor_centavos: null,
  ...a,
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
  it("sem proposta: o consultor está analisando", () => {
    expect(situacaoDoPedido(pedido({ cotacao: null }), HOJE)).toEqual({ tipo: "em_analise" });
  });

  it("sem plano para o veículo: fora da tabela, até o consultor cotar de novo ou encerrar", () => {
    const fora = { token: "t", valida_ate: null, status: "fora_da_tabela" };
    expect(situacaoDoPedido(pedido({ cotacao: fora }), HOJE)).toEqual({ tipo: "fora_da_tabela" });
    // Encerrado pelo consultor, o pedido não fica preso em "Fora da tabela"
    expect(situacaoDoPedido(pedido({ cotacao: fora, etapa_tipo: "perdida" }), HOJE)).toEqual({ tipo: "encerrado" });
    // Uma cotação nova com plano substitui a anterior
    expect(situacaoDoPedido(pedido(), HOJE)).toEqual({ tipo: "proposta_pronta", ate: "2027-01-02" });
  });

  it("proposta pronta até a validade; depois dela, vencida", () => {
    expect(situacaoDoPedido(pedido(), HOJE)).toEqual({ tipo: "proposta_pronta", ate: "2027-01-02" });
    expect(situacaoDoPedido(pedido({ cotacao: { token: "t", valida_ate: HOJE, status: "ok" } }), HOJE)).toEqual({ tipo: "proposta_pronta", ate: HOJE });
    expect(situacaoDoPedido(pedido({ cotacao: { token: "t", valida_ate: "2026-12-25", status: "ok" } }), HOJE)).toEqual({ tipo: "proposta_vencida" });
  });

  it("Pix gerado: aguarda o pagamento até o vencimento; passou dele, o Pix venceu", () => {
    expect(situacaoDoPedido(pedido({ cobrancas: [cobranca()] }), HOJE)).toEqual({ tipo: "aguardando", vencimento: "2026-12-28" });
    expect(situacaoDoPedido(pedido({ cobrancas: [cobranca({ vencimento: "2026-12-25" })] }), HOJE)).toEqual({ tipo: "pix_vencido" });
  });

  it("Pix pago: a proteção está ativa, com o plano pago e a próxima mensalidade", () => {
    const mensalidade = cobranca({ id: "m1", tipo: "mensalidade", vencimento: "2027-01-26", valor_centavos: 24_805 });
    const s = situacaoDoPedido(
      pedido({ etapa_tipo: "ganha", cobrancas: [cobranca({ status: "paga", paga_em: "2026-12-26T13:00:00Z" }), mensalidade] }),
      HOJE,
    );
    expect(s).toEqual({ tipo: "ativa", plano: "Essencial", desde: "2026-12-26T13:00:00Z", proxima: mensalidade, forma: null, automatica: false });
  });

  it("venda fechada pelo consultor, sem Pix: ativa, sem inventar plano nem data", () => {
    expect(situacaoDoPedido(pedido({ etapa_tipo: "ganha" }), HOJE)).toEqual({ tipo: "ativa", plano: null, desde: null, proxima: null, forma: null, automatica: false });
  });

  it("depois de trocar de plano, vale o plano da mensalidade, com a forma dela (RF50)", () => {
    const s = situacaoDoPedido(
      pedido({
        etapa_tipo: "ganha",
        cobrancas: [cobranca({ status: "paga", paga_em: "2026-12-26T13:00:00Z" })],
        assinatura: assinatura({ plano: "completo", plano_nome: "Completo", valor_centavos: 31_990, forma: "cartao", automatica: true }),
      }),
      HOJE,
    );
    expect(s).toMatchObject({ tipo: "ativa", plano: "Completo", forma: "cartao", automatica: true });
  });

  it("proteção cancelada vem antes de tudo: vale até o último dia pago, e depois valeu (RF49)", () => {
    const vencida = cobranca({ tipo: "mensalidade", status: "vencida", vencimento: "2026-11-20" });
    const cancelada = assinatura({ cancelada_em: "2026-12-26T15:00:00Z", quem_cancelou: "cliente", vale_ate: "2027-01-25" });
    expect(situacaoDoPedido(pedido({ etapa_tipo: "ganha", cobrancas: [vencida], assinatura: cancelada }), HOJE)).toEqual({
      tipo: "cancelada", plano: "Essencial", vale_ate: "2027-01-25", vigente: true,
    });
    expect(situacaoDoPedido(pedido({ etapa_tipo: "ganha", assinatura: { ...cancelada, vale_ate: HOJE } }), HOJE)).toMatchObject({ vigente: true });
    expect(situacaoDoPedido(pedido({ etapa_tipo: "ganha", assinatura: { ...cancelada, vale_ate: "2026-12-25" } }), HOJE)).toMatchObject({ vigente: false });
  });

  it("pagamento a conferir não vira proteção ativa, nem na etapa ganha", () => {
    const aConferir = cobranca({ status: "paga", paga_em: "2026-12-26T13:00:00Z", conferir: "dobro" });
    expect(situacaoDoPedido(pedido({ cobrancas: [aConferir] }), HOJE)).toEqual({ tipo: "em_conferencia" });
    expect(situacaoDoPedido(pedido({ etapa_tipo: "ganha", cobrancas: [aConferir] }), HOJE)).toEqual({ tipo: "em_conferencia" });
  });

  it("mensalidade vencida vem antes de tudo, com o total, os dias e a mais antiga para pagar na Pantrex (RF57)", () => {
    const paga = cobranca({ status: "paga", paga_em: "2026-10-20T13:00:00Z" });
    const outubro = cobranca({ id: "nov", tipo: "mensalidade", status: "vencida", vencimento: "2026-11-20", valor_centavos: 24_805 });
    const dezembro = cobranca({ id: "dez", tipo: "mensalidade", status: "vencida", vencimento: "2026-12-20", valor_centavos: 24_805 });
    expect(situacaoDoPedido(pedido({ etapa_tipo: "ganha", cobrancas: [dezembro, paga, outubro] }), HOJE)).toEqual({
      tipo: "em_aberto", dias: 36, total_centavos: 49_610, quantas: 2, cobranca: "nov", forma: "pix",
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

  const fora = { token: "t", valida_ate: null, status: "fora_da_tabela" };
  const semVeiculo = { tipo: null, marca: null, modelo: null, ano_modelo: null, cotacao: null };

  it("corrigir o veículo: só fora da tabela, numa etapa aberta e antes de qualquer dinheiro (26/12)", () => {
    expect(correcaoDoVeiculo(pedido({ cotacao: fora }))).toBe("corrigir");
    // O Pix trocado por outro foi cancelado: não é dinheiro
    expect(correcaoDoVeiculo(pedido({ cotacao: fora, cobrancas: [cobranca({ status: "cancelada" })] }))).toBe("corrigir");
    // Com proposta, o veículo já cotou: o resto é com o consultor
    expect(correcaoDoVeiculo(pedido())).toBeNull();
    for (const status of ["pendente", "paga", "vencida", "estornada"] as const)
      expect(correcaoDoVeiculo(pedido({ cotacao: fora, cobrancas: [cobranca({ status })] })), status).toBeNull();
    expect(correcaoDoVeiculo(pedido({ cotacao: fora, assinatura: assinatura() }))).toBeNull();
    expect(correcaoDoVeiculo(pedido({ cotacao: fora, etapa_tipo: "perdida" }))).toBeNull();
    expect(correcaoDoVeiculo(pedido({ cotacao: fora, etapa_tipo: "ganha" }))).toBeNull();
  });

  it("informar o veículo: o pedido chegou sem ele e ainda não tem cotação (26/12)", () => {
    expect(correcaoDoVeiculo(pedido(semVeiculo))).toBe("informar");
    // Fora da tabela e sem o veículo (o consultor apagou): o cliente informa
    expect(correcaoDoVeiculo(pedido({ ...semVeiculo, cotacao: fora }))).toBe("informar");
    // Com o veículo e sem cotação, quem completa é o consultor
    expect(correcaoDoVeiculo(pedido({ cotacao: null }))).toBeNull();
    expect(correcaoDoVeiculo(pedido({ ...semVeiculo, etapa_tipo: "perdida" }))).toBeNull();
    expect(correcaoDoVeiculo(pedido({ ...semVeiculo, cobrancas: [cobranca()] }))).toBeNull();
  });

  it("a correção só aparece onde o cartão fala dela: fora da tabela ou em análise", () => {
    const cobrancas = [[], [cobranca({ status: "cancelada" })], [cobranca()], [cobranca({ status: "paga", paga_em: "2026-12-26T13:00:00Z" })]];
    for (const etapa_tipo of ["aberta", "ganha", "perdida"] as const)
      for (const cotacao of [null, fora, { token: "t", valida_ate: "2027-01-02", status: "ok" }])
        for (const veiculo of [{}, semVeiculo])
          for (const lista of cobrancas) {
            const p = pedido({ ...veiculo, etapa_tipo, cotacao, cobrancas: lista });
            if (correcaoDoVeiculo(p)) expect(["fora_da_tabela", "em_analise"]).toContain(situacaoDoPedido(p, HOJE).tipo);
          }
  });

  it("o histórico do vendedor conta o que o cliente fez com o veículo (26/12)", () => {
    const corrigido = JSON.stringify({
      quem: "cliente", acao: "veiculo",
      de: { marca: "ARROW", modelo: "2 Urban Cargo 85 7m³", ano_modelo: 2027 },
      para: { marca: "Fiat", modelo: "Strada Freedom 1.3", ano_modelo: 2023 },
    });
    expect(contarVeiculo(lerVeiculoDoHistorico(corrigido)!)).toBe(
      "O cliente corrigiu o veículo pela área do cliente: de ARROW 2 Urban Cargo 85 7m³, 2027 para Fiat Strada Freedom 1.3, 2023",
    );
    const informado = JSON.stringify({ quem: "cliente", acao: "veiculo", de: null, para: { marca: "Honda", modelo: "CG 160", ano_modelo: 2024 } });
    expect(contarVeiculo(lerVeiculoDoHistorico(informado)!)).toBe("O cliente informou o veículo pela área do cliente: Honda CG 160, 2024");
    // A edição pelo painel não tem detalhe, e um texto estranho não quebra o histórico
    for (const outro of [null, "", "{", "[]", "null", '{"acao":"outra"}', '{"acao":"veiculo","quem":"cliente"}', '{"acao":"veiculo","quem":"cliente","para":"Fiat"}'])
      expect(lerVeiculoDoHistorico(outro), String(outro)).toBeNull();
  });
});

describe("a página do pedido (RF48 a RF50)", () => {
  const paga = cobranca({ id: "paga", status: "paga", forma: "cartao", cartao_bandeira: "VISA", cartao_final: "2220", paga_em: "2026-12-26T13:00:00Z", criada_em: "2026-12-26T12:30:00Z" });
  const pixTrocado = cobranca({ id: "pix-velho", status: "cancelada", criada_em: "2026-12-26T12:00:00Z" });
  const janeiro = cobranca({ id: "jan", tipo: "mensalidade", status: "paga", vencimento: "2027-01-26", paga_em: "2027-01-26T10:00:00Z", criada_em: "2026-12-26T13:01:00Z" });
  const fevereiro = cobranca({ id: "fev", tipo: "mensalidade", status: "pendente", vencimento: "2027-02-26", criada_em: "2027-01-27T00:00:00Z" });
  const marco = cobranca({ id: "mar", tipo: "mensalidade", status: "pendente", vencimento: "2027-03-26", criada_em: "2027-02-27T00:00:00Z" });

  it("o histórico mostra a adesão paga e as mensalidades, da mais nova para a mais antiga, sem as tentativas trocadas", () => {
    expect(pagamentosDoCliente([pixTrocado, janeiro, paga, fevereiro]).map((c) => c.id)).toEqual(["fev", "jan", "paga"]);
  });

  it("sem a adesão paga, fica só a tentativa mais recente em aberto", () => {
    const antiga = cobranca({ id: "antiga", status: "vencida", vencimento: "2026-12-20", criada_em: "2026-12-18T10:00:00Z" });
    const nova = cobranca({ id: "nova", criada_em: "2026-12-26T12:00:00Z" });
    expect(pagamentosDoCliente([antiga, pixTrocado, nova]).map((c) => c.id)).toEqual(["nova"]);
    expect(pagamentosDoCliente([pixTrocado])).toEqual([]);
  });

  it("a próxima mensalidade é a pendente de vencimento mais próximo", () => {
    expect(proximaMensalidade([marco, janeiro, fevereiro])?.id).toBe("fev");
    expect(proximaMensalidade([janeiro, paga])).toBeNull();
  });

  it("até quando vale se cancelar hoje: pelo que foi pago, sem o contestado; cancelada ou sem mensalidade, nada", () => {
    const hoje = "2026-12-27";
    expect(valeAteSeCancelarHoje({ assinatura: assinatura(), cobrancas: [paga] }, hoje)).toBe("2027-01-25");
    expect(valeAteSeCancelarHoje({ assinatura: assinatura(), cobrancas: [paga, janeiro, fevereiro] }, hoje)).toBe("2027-02-25");
    // A adesão contestada no cartão não cobre nada: acaba hoje
    expect(valeAteSeCancelarHoje({ assinatura: assinatura(), cobrancas: [{ ...paga, contestada_em: "2026-12-27T10:00:00Z" }] }, hoje)).toBe(hoje);
    expect(valeAteSeCancelarHoje({ assinatura: assinatura({ cancelada_em: "2027-01-10T10:00:00Z" }), cobrancas: [paga] }, hoje)).toBeNull();
    expect(valeAteSeCancelarHoje({ assinatura: null, cobrancas: [paga] }, hoje)).toBeNull();
  });

  it("a troca mostra os planos da proposta mais recente com o valor dela, e o de hoje não conta como troca", () => {
    const plano = (codigo: string, nome: string, mensalidade: number) => ({ plano: codigo, nome, mensalidade_final_centavos: mensalidade }) as PlanoCotado;
    const resultado = { planos: [plano("essencial", "Essencial", 24_805), plano("completo", "Completo", 31_990)] };
    expect(planosParaTrocar(resultado, assinatura())).toEqual([
      { plano: "essencial", nome: "Essencial", mensalidade_centavos: 24_805, atual: true, seu: false, pedido: false },
      { plano: "completo", nome: "Completo", mensalidade_centavos: 31_990, atual: false, seu: false, pedido: false },
    ]);
    // O mesmo plano com o valor de uma proposta nova dá para escolher, e aparece como o seu
    expect(planosParaTrocar(resultado, assinatura({ valor_centavos: 23_000 }))[0]).toMatchObject({ atual: false, seu: true });
    // Mensalidade antiga, sem o código do plano: vale o nome
    expect(planosParaTrocar(resultado, assinatura({ plano: null, plano_nome: "Completo", valor_centavos: 31_990 }))[1]).toMatchObject({ atual: true });
  });

  it("a troca já pedida aparece marcada, e só com o mesmo valor: uma proposta nova com outro valor é outro pedido", () => {
    const plano = (codigo: string, nome: string, mensalidade: number) => ({ plano: codigo, nome, mensalidade_final_centavos: mensalidade }) as PlanoCotado;
    const resultado = { planos: [plano("essencial", "Essencial", 24_805), plano("completo", "Completo", 31_990)] };
    const pedida = assinatura({ troca_plano: "completo", troca_plano_nome: "Completo", troca_valor_centavos: 31_990 });
    expect(planosParaTrocar(resultado, pedida).map((o) => [o.plano, o.atual, o.pedido])).toEqual([
      ["essencial", true, false],
      ["completo", false, true],
    ]);
    expect(planosParaTrocar(resultado, { ...pedida, troca_valor_centavos: 30_000 })[1]).toMatchObject({ pedido: false });
  });

  it("o que volta se cancelar hoje: o pagamento da venda, em até 7 dias, pela mesma regra do servidor (RF49)", () => {
    // Pago em 26/12 às 10h: o prazo vai até 02/01
    expect(reembolsoSeCancelarHoje({ assinatura: assinatura(), cobrancas: [paga, janeiro] }, "2027-01-02")).toEqual({
      valor_centavos: 40_000,
      forma: "cartao",
      ja_devolvido: false,
    });
    expect(reembolsoSeCancelarHoje({ assinatura: assinatura(), cobrancas: [paga] }, "2027-01-03")).toBeNull();
    // Contestado no cartão, quem devolve é o banco; em conferência, não fechou a venda
    expect(reembolsoSeCancelarHoje({ assinatura: assinatura(), cobrancas: [{ ...paga, contestada_em: "2026-12-27T10:00:00Z" }] }, "2026-12-28")).toBeNull();
    expect(reembolsoSeCancelarHoje({ assinatura: assinatura(), cobrancas: [{ ...paga, conferir: "dobro" }] }, "2026-12-28")).toBeNull();
    // Cancelada ou sem mensalidade, não há o que cancelar
    expect(reembolsoSeCancelarHoje({ assinatura: assinatura({ cancelada_em: "2026-12-27T10:00:00Z" }), cobrancas: [paga] }, "2026-12-28")).toBeNull();
    expect(reembolsoSeCancelarHoje({ assinatura: null, cobrancas: [paga] }, "2026-12-28")).toBeNull();
  });
});
