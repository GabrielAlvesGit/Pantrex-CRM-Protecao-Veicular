import type { DadosDoCartao, TitularDoCartao } from "@/domain/cartao";
import { mesQueVem, primeiraCobranca, vencimentoDoPix, type Cobranca, type FormaDePagamento } from "@/domain/cobranca";
import type { Cotacao, Negociacao } from "@/domain/negociacao";
import { hojeEmSaoPaulo } from "@/lib/formato";

/** O que o sistema usa do Asaas. A implementação fala com o sandbox (infrastructure/asaas.ts). */
export interface Asaas {
  /**
   * O cliente que o sistema já criou no Asaas para esta negociação, achado pela referência. Nunca
   * pelo CPF: na proposta, quem pede pode digitar o de outra pessoa.
   */
  acharCliente(referencia: string): Promise<{ id: string; cpf: string | null } | null>;
  /** Com o e-mail e o celular do pedido, quando houver: o cadastro no Asaas fica completo */
  criarCliente(c: { nome: string; cpf: string; referencia: string; email: string | null; celular: string | null }): Promise<string>;
  /** Uma tentativa anterior criou o cliente com outro CPF: fica o último informado */
  trocarCpf(cliente: string, cpf: string): Promise<void>;
  /** RF58. O nome, o e-mail ou o celular que o cliente mudou na área dele */
  atualizarCliente(cliente: string, dados: { nome?: string; email?: string; celular?: string }): Promise<void>;
  /** A cobrança da venda. No cartão, sem os dados do cartão: o cliente digita depois, na Pantrex (RF57) */
  criarCobranca(p: {
    cliente: string;
    forma: FormaDePagamento;
    valor_centavos: number;
    vencimento: string;
    descricao: string;
    referencia: string;
  }): Promise<{ id: string; link: string | null }>;
  /** Como a cobrança está no Asaas agora: PENDING, OVERDUE, CONFIRMED, RECEIVED... DELETED: apagada */
  situacaoNoAsaas(pagamento: string): Promise<string>;
  /**
   * RF57. Paga a cobrança com o cartão que o cliente digitou na Pantrex. Os dados vão direto ao Asaas
   * e não ficam em lugar nenhum: nem no banco, nem no registro, nem no erro. recusa: o Asaas respondeu
   * que não, com o motivo dele quando houver. Sem resposta, sobe como erro: o cartão pode ter passado.
   */
  pagarComCartao(pagamento: string, cartao: DadosDoCartao, titular: TitularParaOAsaas): Promise<{ status: string } | { recusa: string | null }>;
  lerQrCode(pagamento: string): Promise<{ copia_e_cola: string; imagem: string }>;
  /** O cartão com que a cobrança foi paga. O token serve só para o Asaas cobrar o mesmo cartão: nunca é gravado */
  lerCartao(pagamento: string): Promise<CartaoDoPagamento>;
  cancelar(pagamento: string): Promise<void>;
  /**
   * A mensalidade de todo mês. No cartão, com o token e o IP de quem pagou, o Asaas cobra o cartão
   * sozinho; se ele não aceitar, a assinatura sai sem o cartão e cada mês chega com o link.
   */
  criarAssinatura(a: {
    cliente: string;
    forma: FormaDePagamento;
    valor_centavos: number;
    primeiro_vencimento: string;
    descricao: string;
    referencia: string;
    cartao: { token: string; ip: string } | null;
  }): Promise<{ id: string; automatica: boolean }>;
  pagamentosDaAssinatura(assinatura: string): Promise<PagamentoDoAsaas[]>;
  /**
   * As assinaturas da venda que seguem no Asaas, achadas pela referência (a negociação). Uma
   * tentativa que caiu no meio pode ter deixado uma sem o banco saber.
   */
  assinaturasDaVenda(referencia: string): Promise<string[]>;
  /** RF50. O valor novo vale nas mensalidades que esperam pagamento e nas próximas */
  mudarValorDaAssinatura(assinatura: string, valor_centavos: number, descricao: string): Promise<void>;
  /** Já apagada conta como apagada: quem pede de novo quer o mesmo */
  apagarAssinatura(assinatura: string): Promise<void>;
  /**
   * RF49. Devolve o pagamento inteiro. Já devolvido conta como devolvido. Recusado pelo Asaas, sobe
   * como erro, e nada mudou. sem_confirmacao: o Asaas não respondeu, ou respondeu com erro dele, e
   * não deu para ver se a devolução saiu.
   */
  devolverPagamento(pagamento: string, descricao: string): Promise<"devolvido" | "sem_confirmacao">;
}

/** O titular como o Asaas pede: o que ele digitou, mais o nome, o e-mail e o celular */
export interface TitularParaOAsaas extends TitularDoCartao {
  nome: string;
  email: string;
  /** Só os números, com o DDD */
  celular: string;
}

export interface CartaoDoPagamento {
  token: string | null;
  bandeira: string | null;
  final: string | null;
}

/** Uma cobrança como o Asaas descreve: o valor vem em reais, e quem converte é o banco */
export interface PagamentoDoAsaas {
  id: string;
  value: number;
  dueDate: string;
  status: string;
  invoiceUrl: string | null;
}

export interface CobrancaParaGravar {
  negociacao_id: string;
  cotacao_id: string;
  forma: FormaDePagamento;
  plano: string;
  plano_nome: string;
  mensalidade_centavos: number;
  asaas_id: string;
  asaas_cliente: string;
  valor_centavos: number;
  vencimento: string;
  /** Só no Pix */
  pix_copia_e_cola: string | null;
  pix_imagem: string | null;
  link: string | null;
  /** Só no cartão: o IP de quem pediu, que o Asaas pede para cobrar o cartão todo mês */
  ip: string | null;
  autor: string | null;
  avancar: boolean;
}

export interface VendaParaProgramar {
  numero: number;
  asaas_cliente: string | null;
  programada: boolean;
  /** A primeira cobrança paga da venda, se houver */
  pago: {
    asaas_id: string;
    forma: FormaDePagamento;
    plano: string;
    plano_nome: string;
    cotacao_id: string;
    mensalidade_centavos: number;
    paga_em: string;
  } | null;
  /** No cartão: o IP de quem pagou. Sai do banco quando a mensalidade é programada */
  ip: string | null;
}

/**
 * Por que o banco não gravou a cobrança, conferida com a negociação travada. repetido: outro pedido
 * gravou uma pendente no mesmo instante. ja_pago: a venda foi paga. antiga: chegou uma cotação mais nova.
 */
export type CobrancaRecusada = "repetido" | "ja_pago" | "antiga";

/** O que se faz no Asaas com a mensalidade de uma venda: uma coisa de cada vez */
export type OperacaoNoAsaas = "programar" | "trocar" | "desfazer" | "cancelar";

/**
 * A venda fica reservada enquanto o servidor fala com o Asaas sobre a mensalidade dela: dois
 * pedidos ao mesmo tempo podiam deixar duas assinaturas, ou um valor que o banco não conhece.
 */
export interface ReservaNoAsaas {
  /** Null: outra operação desta venda está no Asaas agora. A reserva vence sozinha em 5 minutos */
  reservar(negociacao: string, operacao: OperacaoNoAsaas): Promise<string | null>;
  /** Repetir não faz mal. A gravação com a reserva já a encerra */
  liberar(negociacao: string, reserva: string): Promise<void>;
}

/** O que o sistema grava. A implementação chama as funções do banco com a chave do servidor. */
export interface BancoDeCobrancas extends ReservaNoAsaas {
  /** As cobranças da venda (as primeiras, no Pix ou no cartão), da mais nova para a mais antiga */
  pixDaNegociacao(negociacao: string): Promise<Cobranca[]>;
  /** A cotação mais recente da negociação, a única que gera cobrança */
  ultimaCotacao(negociacao: string): Promise<string | null>;
  /** O id da cobrança gravada, ou por que o banco recusou */
  registrarCobranca(p: CobrancaParaGravar): Promise<{ id: string } | { recusa: CobrancaRecusada }>;
  cancelarNoBanco(asaasId: string, autor: string | null): Promise<void>;
  vendaParaProgramar(negociacao: string): Promise<VendaParaProgramar | null>;
  /** false: a mensalidade já estava programada. Só grava com a reserva desta programação */
  registrarAssinatura(p: {
    negociacao_id: string;
    reserva: string;
    asaas_id: string;
    forma: FormaDePagamento;
    plano: string;
    plano_nome: string;
    cotacao_id: string;
    valor_centavos: number;
    primeiro_vencimento: string;
    cartao_bandeira: string | null;
    cartao_final: string | null;
    automatica: boolean;
    pagamentos: PagamentoDoAsaas[];
  }): Promise<boolean>;
}

export type CobrancaPronta = Pick<
  Cobranca,
  "id" | "forma" | "plano" | "plano_nome" | "valor_centavos" | "mensalidade_centavos" | "vencimento" | "pix_copia_e_cola" | "pix_imagem" | "link"
>;

/**
 * Por que a cobrança não saiu. Cada tela explica com as palavras de quem está lá. sem_qr: o Asaas
 * não mandou o QR Code do Pix.
 */
export type SemCobranca = "sem_plano" | "antiga" | "vencida" | "ja_pago" | "precisa_cpf" | "sem_qr";

export type ResultadoDaCobranca = { situacao: "gerada"; cobranca: CobrancaPronta; nova: boolean } | { situacao: "erro"; motivo: SemCobranca };

/** As cobranças da venda que ainda dá para pagar: a vencida também, até sair do Asaas */
const emAberto = (c: Cobranca) => c.status === "pendente" || c.status === "vencida";

/** Tira do Asaas e do banco as cobranças da lista. Uma que não sai trava o resto: nada de duas valendo. */
async function cancelarTodos(deps: { asaas: Asaas; banco: BancoDeCobrancas }, pixes: Cobranca[], autor: string | null) {
  for (const c of pixes) {
    await deps.asaas.cancelar(c.asaas_id);
    await deps.banco.cancelarNoBanco(c.asaas_id, autor);
  }
}

/**
 * RF44 e RF48. A primeira cobrança: a adesão e a 1ª mensalidade do plano escolhido, tiradas do
 * retrato da cotação aqui no servidor, no Pix ou no cartão. Quem pede manda só o plano, a forma e,
 * sem cliente no Asaas ainda, o CPF. A pendente do mesmo plano e da mesma forma é reaproveitada;
 * qualquer outra em aberto sai antes da nova, para o cliente não pagar duas.
 */
export async function gerarCobranca(
  deps: { asaas: Asaas; banco: BancoDeCobrancas },
  pedido: {
    /** O e-mail e o celular entram no cadastro do Asaas, quando ele é criado */
    negociacao: Pick<Negociacao, "id" | "numero" | "cliente_nome"> &
      Partial<Pick<Negociacao, "cliente_email" | "cliente_celular">> & { asaas_cliente: string | null };
    cotacao: Pick<Cotacao, "id" | "status" | "retrato">;
    /** Só a cotação mais recente da negociação gera cobrança: uma antiga pode ter outro preço */
    ultima: boolean;
    plano: string;
    forma: FormaDePagamento;
    /** Só os números, já conferidos */
    cpf: string | null;
    hoje: string;
    /** Quem gerou no painel. Null: o cliente, pela proposta */
    autor: string | null;
    /** Levar a negociação para a etapa de cobrança da pipeline dela */
    avancar: boolean;
    /** No cartão: o IP de quem pediu (o cliente, na proposta) */
    ip: string | null;
  },
): Promise<ResultadoDaCobranca> {
  const { asaas, banco } = deps;
  const { negociacao, cotacao, plano, forma, cpf, hoje, autor } = pedido;
  const resultado = cotacao.retrato.resultado;
  const erro = (motivo: SemCobranca): ResultadoDaCobranca => ({ situacao: "erro", motivo });

  if (cotacao.status !== "ok" || resultado.status !== "ok") return erro("sem_plano");
  if (!pedido.ultima) return erro("antiga");
  if (resultado.valida_ate < hoje) return erro("vencida");
  const conta = primeiraCobranca(resultado, plano);
  if (!conta) return erro("sem_plano");

  const existentes = await banco.pixDaNegociacao(negociacao.id);
  if (existentes.some((c) => c.status === "paga")) return erro("ja_pago");
  // Sem cliente no Asaas, o CPF vem antes de qualquer mudança: nenhuma cobrança sai sem outra no lugar
  if (!negociacao.asaas_cliente && !cpf) return erro("precisa_cpf");
  const abertas = existentes.filter(emAberto);
  const igual = abertas.find(
    (c) => c.status === "pendente" && c.plano === plano && c.forma === forma && c.cotacao_id === cotacao.id && c.vencimento >= hoje,
  );
  // Outro plano, outra forma, outra cotação, o prazo passou ou a cobrança venceu: as anteriores saem antes
  await cancelarTodos(deps, abertas.filter((c) => c !== igual), autor);
  if (igual) return { situacao: "gerada", cobranca: igual, nova: false };

  let cliente = negociacao.asaas_cliente;
  if (!cliente && cpf) {
    // Um cliente no Asaas por negociação. Achado pelo CPF, a cobrança iria para o cadastro de outra pessoa
    const achado = await asaas.acharCliente(negociacao.id);
    if (achado && achado.cpf !== cpf) await asaas.trocarCpf(achado.id, cpf);
    cliente =
      achado?.id ??
      (await asaas.criarCliente({
        nome: negociacao.cliente_nome,
        cpf,
        referencia: negociacao.id,
        email: negociacao.cliente_email ?? null,
        celular: negociacao.cliente_celular ?? null,
      }));
  }
  if (!cliente) return erro("precisa_cpf");

  const vencimento = vencimentoDoPix(hoje, resultado.valida_ate);
  const criada = await asaas.criarCobranca({
    cliente,
    forma,
    valor_centavos: conta.total_centavos,
    vencimento,
    descricao: `Pantrex, plano ${conta.plano_nome}: adesão e 1ª mensalidade (pedido ${negociacao.numero})`,
    referencia: negociacao.id,
  });

  // Daqui em diante, se algo falhar, a cobrança criada no Asaas é desfeita
  const desfazer = () => asaas.cancelar(criada.id).catch(() => {});
  let qr: { copia_e_cola: string; imagem: string } | null = null;
  if (forma === "pix") {
    try {
      qr = await asaas.lerQrCode(criada.id);
    } catch {
      await desfazer();
      return erro("sem_qr");
    }
  }

  const gravar: CobrancaParaGravar = {
    negociacao_id: negociacao.id,
    cotacao_id: cotacao.id,
    forma,
    plano: conta.plano,
    plano_nome: conta.plano_nome,
    mensalidade_centavos: conta.mensalidade_centavos,
    asaas_id: criada.id,
    asaas_cliente: cliente,
    valor_centavos: conta.total_centavos,
    vencimento,
    pix_copia_e_cola: qr?.copia_e_cola ?? null,
    pix_imagem: qr?.imagem ?? null,
    link: criada.link,
    ip: forma === "cartao" ? pedido.ip : null,
    autor,
    avancar: pedido.avancar,
  };
  let gravado: Awaited<ReturnType<BancoDeCobrancas["registrarCobranca"]>>;
  try {
    gravado = await banco.registrarCobranca(gravar);
  } catch (e) {
    await desfazer();
    throw e;
  }
  if ("id" in gravado) {
    const { plano: p, plano_nome, valor_centavos, mensalidade_centavos, pix_copia_e_cola, pix_imagem, link } = gravar;
    return {
      situacao: "gerada",
      cobranca: { id: gravado.id, forma, plano: p, plano_nome, valor_centavos, mensalidade_centavos, vencimento, pix_copia_e_cola, pix_imagem, link },
      nova: true,
    };
  }

  // O banco não gravou: a cobrança deste pedido sai do Asaas
  await desfazer();
  // Entre a leitura e a gravação, a venda foi paga ou chegou uma cotação mais nova
  if (gravado.recusa !== "repetido") return erro(gravado.recusa);
  // Outro pedido chegou antes: fica a cobrança dele
  const outra = (await banco.pixDaNegociacao(negociacao.id)).find((c) => c.status === "pendente");
  if (!outra) throw new Error("banco: a cobrança pendente sumiu entre duas leituras");
  return { situacao: "gerada", cobranca: outra, nova: false };
}

// ------------------------------------------------------------------ o cartão digitado na Pantrex (RF57)
/**
 * O que aconteceu com o cartão. aprovado e em_analise: o aviso do Asaas confirma o pagamento em
 * seguida, e a tela acompanha. fechada: a cobrança não está mais em aberto no Asaas. sem_resposta: o
 * Asaas não respondeu, e o cartão pode ter passado; antes de tentar de novo, a tela confere.
 */
export type PagamentoNoCartao =
  | { situacao: "aprovado" | "em_analise" | "ja_pago" | "fechada" | "sem_resposta" | "em_curso" }
  | { situacao: "recusado"; motivo: string | null };

/**
 * RF57. Uma tentativa de cada vez no cartão de cada cobrança, entre todos os servidores. Separada da
 * reserva da venda: o aviso de pago chega enquanto o cartão espera a resposta e programa a mensalidade.
 */
export interface TravaDoCartao {
  /** Null: outra tentativa desta cobrança está na operadora agora */
  reservar(cobranca: string): Promise<string | null>;
  liberar(cobranca: string, reserva: string): Promise<void>;
}

const PAGA_NO_ASAAS = new Set(["CONFIRMED", "RECEIVED", "RECEIVED_IN_CASH"]);
const EM_ABERTO_NO_ASAAS = new Set(["PENDING", "OVERDUE"]);
const EM_ANALISE_NO_ASAAS = "AWAITING_RISK_ANALYSIS";

/**
 * RF57. Paga no cartão uma cobrança que espera, com os dados que o cliente digitou na Pantrex. O Asaas
 * não deixa repetir com segurança: a cobrança fica travada enquanto o cartão está na operadora (duas
 * abas não vão juntas), a situação é conferida antes, e de novo quando ele não responde, para nunca
 * cobrar duas vezes nem dizer que falhou o que passou. Sem resposta, a trava fica até vencer, e a
 * próxima tentativa já acha a cobrança paga se o cartão passou. O cartão não é gravado em lugar
 * nenhum; a cobrança fica paga quando chega o aviso do Asaas, como no Pix.
 */
export async function pagarNoCartao(
  deps: { asaas: Pick<Asaas, "situacaoNoAsaas" | "pagarComCartao">; trava: TravaDoCartao },
  pedido: { cobranca: string; pagamento: string; cartao: DadosDoCartao; titular: TitularParaOAsaas },
): Promise<PagamentoNoCartao> {
  const reserva = await deps.trava.reservar(pedido.cobranca);
  if (!reserva) return { situacao: "em_curso" };
  let segurar = false;
  try {
    const r = await tentarNoCartao(deps.asaas, pedido);
    segurar = r.situacao === "sem_resposta";
    return r;
  } finally {
    if (!segurar) await deps.trava.liberar(pedido.cobranca, reserva).catch((e: unknown) => console.error("Trava do cartão não liberada:", mensagemDoErro(e)));
  }
}

async function tentarNoCartao(
  asaas: Pick<Asaas, "situacaoNoAsaas" | "pagarComCartao">,
  pedido: { pagamento: string; cartao: DadosDoCartao; titular: TitularParaOAsaas },
): Promise<PagamentoNoCartao> {
  const antes = await asaas.situacaoNoAsaas(pedido.pagamento);
  if (PAGA_NO_ASAAS.has(antes)) return { situacao: "ja_pago" };
  if (antes === EM_ANALISE_NO_ASAAS) return { situacao: "em_analise" };
  if (!EM_ABERTO_NO_ASAAS.has(antes)) return { situacao: "fechada" };

  let resposta: Awaited<ReturnType<Asaas["pagarComCartao"]>>;
  try {
    resposta = await asaas.pagarComCartao(pedido.pagamento, pedido.cartao, pedido.titular);
  } catch {
    // Sem resposta, o cartão pode ter passado: só a situação de agora diz
    const depois = await asaas.situacaoNoAsaas(pedido.pagamento).catch(() => null);
    if (depois && PAGA_NO_ASAAS.has(depois)) return { situacao: "aprovado" };
    if (depois === EM_ANALISE_NO_ASAAS) return { situacao: "em_analise" };
    return { situacao: "sem_resposta" };
  }
  if ("recusa" in resposta) return { situacao: "recusado", motivo: resposta.recusa };
  if (PAGA_NO_ASAAS.has(resposta.status)) return { situacao: "aprovado" };
  if (resposta.status === EM_ANALISE_NO_ASAAS) return { situacao: "em_analise" };
  // O Asaas respondeu sem cobrar: a cobrança segue esperando
  return { situacao: "recusado", motivo: null };
}

/**
 * RF44. Uma cotação nova tira o valor das anteriores: o Pix delas sai do Asaas, para o cliente não
 * pagar o preço velho. A cotação mais recente vem do banco, depois de gravada a nova; o Pix dela, se
 * já houver, fica. Devolve quantos saíram.
 */
export async function cancelarPixDeOutraCotacao(
  deps: { asaas: Asaas; banco: BancoDeCobrancas },
  pedido: { negociacao: string; autor: string | null },
): Promise<number> {
  const [ultima, pixes] = await Promise.all([deps.banco.ultimaCotacao(pedido.negociacao), deps.banco.pixDaNegociacao(pedido.negociacao)]);
  const velhos = pixes.filter((c) => emAberto(c) && c.cotacao_id !== ultima);
  await cancelarTodos(deps, velhos, pedido.autor);
  return velhos.length;
}

/**
 * Faz a operação com a venda reservada e libera no fim, deu certo ou não. "ocupada": outra
 * operação desta venda está no Asaas agora.
 */
export async function comReserva<T>(
  banco: ReservaNoAsaas,
  negociacao: string,
  operacao: OperacaoNoAsaas,
  fazer: (reserva: string) => Promise<T>,
): Promise<T | "ocupada"> {
  const reserva = await banco.reservar(negociacao, operacao);
  if (!reserva) return "ocupada";
  try {
    return await fazer(reserva);
  } finally {
    // Sem liberar, a reserva vence sozinha em 5 minutos
    await banco.liberar(negociacao, reserva).catch((e: unknown) => console.error("Reserva da venda não liberada:", mensagemDoErro(e)));
  }
}

const mensagemDoErro = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Desfaz no Asaas o que o banco não gravou, com mais duas tentativas: deixar pela metade pode cobrar
 * o cliente em dobro. Se não der de vez, fica no log do servidor, para desfazer no painel do Asaas.
 */
export async function insistir(oque: string, passo: () => Promise<unknown>, esperas: readonly number[] = [200, 600]): Promise<boolean> {
  for (let tentativa = 0; ; tentativa++) {
    try {
      await passo();
      return true;
    } catch (e) {
      const espera = esperas[tentativa];
      if (espera === undefined) {
        console.error(`Asaas: não deu para ${oque}.`, mensagemDoErro(e));
        return false;
      }
      await new Promise((pronto) => setTimeout(pronto, espera));
    }
  }
}

/** em_andamento: outra programação desta venda está no Asaas agora */
export type Programacao = "programada" | "ja_estava" | "sem_pagamento" | "em_andamento";

/**
 * RF44 e RF48. Depois do primeiro pagamento, a mensalidade passa a ser cobrada pelo Asaas, no mesmo
 * dia do pagamento: Pix todo mês, ou o mesmo cartão. Roda depois do aviso de pago e pelo botão da
 * negociação, se o Asaas estava fora do ar na hora. A venda fica reservada do começo ao fim: duas
 * chamadas juntas, ou uma que caiu no meio, nunca deixam duas assinaturas.
 */
export async function programarMensalidade(deps: { asaas: Asaas; banco: BancoDeCobrancas }, negociacao: string): Promise<Programacao> {
  const { asaas, banco } = deps;
  // Sem o que programar, nem reserva a venda
  const antes = await banco.vendaParaProgramar(negociacao);
  if (!antes?.pago || !antes.asaas_cliente) return "sem_pagamento";
  if (antes.programada) return "ja_estava";

  const feito = await comReserva(banco, negociacao, "programar", async (reserva): Promise<Programacao> => {
    // De novo, com a venda reservada: outra chamada pode ter programado entre a leitura e a reserva
    const venda = await banco.vendaParaProgramar(negociacao);
    if (!venda?.pago || !venda.asaas_cliente) return "sem_pagamento";
    if (venda.programada) return "ja_estava";
    // Uma tentativa que caiu no meio pode ter deixado uma assinatura no Asaas sem o banco saber. Ela
    // sai antes da nova; se não sair, a nova não nasce
    for (const sobra of await asaas.assinaturasDaVenda(negociacao)) await asaas.apagarAssinatura(sobra);

    const { asaas_id, forma, plano, plano_nome, cotacao_id, mensalidade_centavos, paga_em } = venda.pago;
    const primeiro = mesQueVem(hojeEmSaoPaulo(new Date(paga_em)));
    // No cartão, o Asaas diz qual foi (para a tela) e devolve o token, que só passa por aqui
    const vazio: CartaoDoPagamento = { token: null, bandeira: null, final: null };
    const cartao = forma === "cartao" ? await asaas.lerCartao(asaas_id).catch(() => vazio) : vazio;
    const assinatura = await asaas.criarAssinatura({
      cliente: venda.asaas_cliente,
      forma,
      valor_centavos: mensalidade_centavos,
      primeiro_vencimento: primeiro,
      descricao: `Pantrex, mensalidade do plano ${plano_nome} (pedido ${venda.numero})`,
      referencia: negociacao,
      cartao: cartao.token && venda.ip ? { token: cartao.token, ip: venda.ip } : null,
    });
    // As cobranças que o Asaas já criou entram agora; as próximas chegam pelos avisos
    const pagamentos = await asaas.pagamentosDaAssinatura(assinatura.id).catch(() => []);

    const apagar = () => insistir("apagar a assinatura que o banco não gravou", () => asaas.apagarAssinatura(assinatura.id));
    let gravada: boolean;
    try {
      gravada = await banco.registrarAssinatura({
        negociacao_id: negociacao,
        reserva,
        asaas_id: assinatura.id,
        forma,
        plano,
        plano_nome,
        cotacao_id,
        valor_centavos: mensalidade_centavos,
        primeiro_vencimento: primeiro,
        cartao_bandeira: cartao.bandeira,
        cartao_final: cartao.final,
        automatica: assinatura.automatica,
        pagamentos,
      });
    } catch (e) {
      await apagar();
      throw e;
    }
    if (!gravada) {
      await apagar();
      return "ja_estava";
    }
    return "programada";
  });
  return feito === "ocupada" ? "em_andamento" : feito;
}
