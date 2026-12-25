import { mesQueVem, primeiraCobranca, vencimentoDoPix, type Cobranca } from "@/domain/cobranca";
import type { Cotacao, Negociacao } from "@/domain/negociacao";
import { hojeEmSaoPaulo } from "@/lib/formato";

/** O que o sistema usa do Asaas. A implementação fala com o sandbox (infrastructure/asaas.ts). */
export interface Asaas {
  /**
   * O cliente que o sistema já criou no Asaas para esta negociação, achado pela referência. Nunca
   * pelo CPF: na proposta, quem pede pode digitar o de outra pessoa.
   */
  acharCliente(referencia: string): Promise<{ id: string; cpf: string | null } | null>;
  criarCliente(c: { nome: string; cpf: string; referencia: string }): Promise<string>;
  /** Uma tentativa anterior criou o cliente com outro CPF: fica o último informado */
  trocarCpf(cliente: string, cpf: string): Promise<void>;
  criarPix(p: { cliente: string; valor_centavos: number; vencimento: string; descricao: string; referencia: string }): Promise<{ id: string; link: string | null }>;
  lerQrCode(pagamento: string): Promise<{ copia_e_cola: string; imagem: string }>;
  cancelar(pagamento: string): Promise<void>;
  criarAssinatura(a: { cliente: string; valor_centavos: number; primeiro_vencimento: string; descricao: string; referencia: string }): Promise<string>;
  pagamentosDaAssinatura(assinatura: string): Promise<PagamentoDoAsaas[]>;
  apagarAssinatura(assinatura: string): Promise<void>;
}

/** Uma cobrança como o Asaas descreve: o valor vem em reais, e quem converte é o banco */
export interface PagamentoDoAsaas {
  id: string;
  value: number;
  dueDate: string;
  status: string;
  invoiceUrl: string | null;
}

export interface PixParaGravar {
  negociacao_id: string;
  cotacao_id: string;
  plano: string;
  plano_nome: string;
  mensalidade_centavos: number;
  asaas_id: string;
  asaas_cliente: string;
  valor_centavos: number;
  vencimento: string;
  pix_copia_e_cola: string;
  pix_imagem: string;
  link: string | null;
  autor: string | null;
  avancar: boolean;
}

export interface VendaParaProgramar {
  numero: number;
  asaas_cliente: string | null;
  programada: boolean;
  /** O Pix pago da venda, se houver */
  pago: { plano_nome: string; mensalidade_centavos: number; paga_em: string } | null;
}

/**
 * Por que o banco não gravou o Pix, conferido com a negociação travada. repetido: outro pedido gravou
 * um Pix pendente no mesmo instante. ja_pago: a venda foi paga. antiga: chegou uma cotação mais nova.
 */
export type PixRecusado = "repetido" | "ja_pago" | "antiga";

/** O que o sistema grava. A implementação chama as funções do banco com a chave do servidor. */
export interface BancoDeCobrancas {
  /** Os Pix da venda (as primeiras cobranças), do mais novo para o mais antigo */
  pixDaNegociacao(negociacao: string): Promise<Cobranca[]>;
  /** A cotação mais recente da negociação, a única que gera Pix */
  ultimaCotacao(negociacao: string): Promise<string | null>;
  /** O id do Pix gravado, ou por que o banco recusou */
  registrarPix(p: PixParaGravar): Promise<{ id: string } | { recusa: PixRecusado }>;
  cancelarNoBanco(asaasId: string, autor: string | null): Promise<void>;
  vendaParaProgramar(negociacao: string): Promise<VendaParaProgramar | null>;
  /** false: a mensalidade já estava programada */
  registrarAssinatura(p: {
    negociacao_id: string;
    asaas_id: string;
    plano_nome: string;
    valor_centavos: number;
    primeiro_vencimento: string;
    pagamentos: PagamentoDoAsaas[];
  }): Promise<boolean>;
}

export type PixPronto = Pick<
  Cobranca,
  "id" | "plano" | "plano_nome" | "valor_centavos" | "mensalidade_centavos" | "vencimento" | "pix_copia_e_cola" | "pix_imagem" | "link"
>;

/** Por que o Pix não saiu. Cada tela explica com as palavras de quem está lá. */
export type SemPix = "sem_plano" | "antiga" | "vencida" | "ja_pago" | "precisa_cpf" | "sem_qr";

export type ResultadoDoPix = { situacao: "gerado"; pix: PixPronto; novo: boolean } | { situacao: "erro"; motivo: SemPix };

/** Os Pix da venda que ainda dá para pagar: o vencido também, até sair do Asaas */
const emAberto = (c: Cobranca) => c.status === "pendente" || c.status === "vencida";

/** Tira do Asaas e do banco os Pix da lista. Um que não sai trava o resto: nada de dois Pix valendo. */
async function cancelarTodos(deps: { asaas: Asaas; banco: BancoDeCobrancas }, pixes: Cobranca[], autor: string | null) {
  for (const c of pixes) {
    await deps.asaas.cancelar(c.asaas_id);
    await deps.banco.cancelarNoBanco(c.asaas_id, autor);
  }
}

/**
 * RF44. A primeira cobrança: a adesão e a 1ª mensalidade do plano escolhido, tiradas do retrato da
 * cotação aqui no servidor. Quem pede manda só o plano e, sem cliente no Asaas ainda, o CPF.
 * O Pix pendente do mesmo plano é reaproveitado; qualquer outro em aberto sai antes do novo, para
 * o cliente não pagar dois.
 */
export async function gerarPix(
  deps: { asaas: Asaas; banco: BancoDeCobrancas },
  pedido: {
    negociacao: Pick<Negociacao, "id" | "numero" | "cliente_nome"> & { asaas_cliente: string | null };
    cotacao: Pick<Cotacao, "id" | "status" | "retrato">;
    /** Só a cotação mais recente da negociação gera Pix: uma antiga pode ter outro preço */
    ultima: boolean;
    plano: string;
    /** Só os números, já conferidos */
    cpf: string | null;
    hoje: string;
    /** Quem gerou no painel. Null: o cliente, pela proposta */
    autor: string | null;
    /** Levar a negociação para a etapa do Pix da pipeline dela */
    avancar: boolean;
  },
): Promise<ResultadoDoPix> {
  const { asaas, banco } = deps;
  const { negociacao, cotacao, plano, cpf, hoje, autor } = pedido;
  const resultado = cotacao.retrato.resultado;
  const erro = (motivo: SemPix): ResultadoDoPix => ({ situacao: "erro", motivo });

  if (cotacao.status !== "ok" || resultado.status !== "ok") return erro("sem_plano");
  if (!pedido.ultima) return erro("antiga");
  if (resultado.valida_ate < hoje) return erro("vencida");
  const conta = primeiraCobranca(resultado, plano);
  if (!conta) return erro("sem_plano");

  const existentes = await banco.pixDaNegociacao(negociacao.id);
  if (existentes.some((c) => c.status === "paga")) return erro("ja_pago");
  // Sem cliente no Asaas, o CPF vem antes de qualquer mudança: nenhum Pix sai sem outro no lugar
  if (!negociacao.asaas_cliente && !cpf) return erro("precisa_cpf");
  const abertos = existentes.filter(emAberto);
  const igual = abertos.find((c) => c.status === "pendente" && c.plano === plano && c.cotacao_id === cotacao.id && c.vencimento >= hoje);
  // Outro plano, outra cotação, o prazo passou ou o Pix venceu: os anteriores saem antes do novo
  await cancelarTodos(deps, abertos.filter((c) => c !== igual), autor);
  if (igual) return { situacao: "gerado", pix: igual, novo: false };

  let cliente = negociacao.asaas_cliente;
  if (!cliente && cpf) {
    // Um cliente no Asaas por negociação. Achado pelo CPF, o Pix iria para o cadastro de outra pessoa
    const achado = await asaas.acharCliente(negociacao.id);
    if (achado && achado.cpf !== cpf) await asaas.trocarCpf(achado.id, cpf);
    cliente = achado?.id ?? (await asaas.criarCliente({ nome: negociacao.cliente_nome, cpf, referencia: negociacao.id }));
  }
  if (!cliente) return erro("precisa_cpf");

  const vencimento = vencimentoDoPix(hoje, resultado.valida_ate);
  const criado = await asaas.criarPix({
    cliente,
    valor_centavos: conta.total_centavos,
    vencimento,
    descricao: `Pantrex, plano ${conta.plano_nome}: adesão e 1ª mensalidade (pedido ${negociacao.numero})`,
    referencia: negociacao.id,
  });

  // Daqui em diante, se algo falhar, a cobrança criada no Asaas é desfeita
  const desfazer = () => asaas.cancelar(criado.id).catch(() => {});
  let qr: { copia_e_cola: string; imagem: string };
  try {
    qr = await asaas.lerQrCode(criado.id);
  } catch {
    await desfazer();
    return erro("sem_qr");
  }

  const pix: PixParaGravar = {
    negociacao_id: negociacao.id,
    cotacao_id: cotacao.id,
    plano: conta.plano,
    plano_nome: conta.plano_nome,
    mensalidade_centavos: conta.mensalidade_centavos,
    asaas_id: criado.id,
    asaas_cliente: cliente,
    valor_centavos: conta.total_centavos,
    vencimento,
    pix_copia_e_cola: qr.copia_e_cola,
    pix_imagem: qr.imagem,
    link: criado.link,
    autor,
    avancar: pedido.avancar,
  };
  let gravado: Awaited<ReturnType<BancoDeCobrancas["registrarPix"]>>;
  try {
    gravado = await banco.registrarPix(pix);
  } catch (e) {
    await desfazer();
    throw e;
  }
  if ("id" in gravado) return { situacao: "gerado", pix: { id: gravado.id, ...pix }, novo: true };

  // O banco não gravou: a cobrança deste pedido sai do Asaas
  await desfazer();
  // Entre a leitura e a gravação, a venda foi paga ou chegou uma cotação mais nova
  if (gravado.recusa !== "repetido") return erro(gravado.recusa);
  // Outro pedido chegou antes: fica o Pix dele
  const outro = (await banco.pixDaNegociacao(negociacao.id)).find((c) => c.status === "pendente");
  if (!outro) throw new Error("banco: o Pix pendente sumiu entre duas leituras");
  return { situacao: "gerado", pix: outro, novo: false };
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

export type Programacao = "programada" | "ja_estava" | "sem_pagamento";

/**
 * RF44. Depois do primeiro pagamento, a mensalidade passa a ser cobrada pelo Asaas: Pix todo mês,
 * no mesmo dia do pagamento. Roda depois do aviso de pago e pelo botão da negociação, se o Asaas
 * estava fora do ar na hora; duas chamadas juntas deixam uma assinatura só.
 */
export async function programarMensalidade(deps: { asaas: Asaas; banco: BancoDeCobrancas }, negociacao: string): Promise<Programacao> {
  const { asaas, banco } = deps;
  const venda = await banco.vendaParaProgramar(negociacao);
  if (!venda?.pago || !venda.asaas_cliente) return "sem_pagamento";
  if (venda.programada) return "ja_estava";

  const { plano_nome, mensalidade_centavos, paga_em } = venda.pago;
  const primeiro = mesQueVem(hojeEmSaoPaulo(new Date(paga_em)));
  const assinatura = await asaas.criarAssinatura({
    cliente: venda.asaas_cliente,
    valor_centavos: mensalidade_centavos,
    primeiro_vencimento: primeiro,
    descricao: `Pantrex, mensalidade do plano ${plano_nome} (pedido ${venda.numero})`,
    referencia: negociacao,
  });
  // As cobranças que o Asaas já criou entram agora; as próximas chegam pelos avisos
  const pagamentos = await asaas.pagamentosDaAssinatura(assinatura).catch(() => []);

  let gravada: boolean;
  try {
    gravada = await banco.registrarAssinatura({
      negociacao_id: negociacao,
      asaas_id: assinatura,
      plano_nome,
      valor_centavos: mensalidade_centavos,
      primeiro_vencimento: primeiro,
      pagamentos,
    });
  } catch (e) {
    await asaas.apagarAssinatura(assinatura).catch(() => {});
    throw e;
  }
  if (!gravada) {
    await asaas.apagarAssinatura(assinatura).catch(() => {});
    return "ja_estava";
  }
  return "programada";
}
