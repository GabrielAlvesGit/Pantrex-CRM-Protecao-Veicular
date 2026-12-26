// RF48, RF49 e RF50 num Postgres na memória com todas as migrações: o cartão, o cancelamento e a
// troca de plano. Nada aqui fala com o banco publicado.
import { randomUUID } from "node:crypto";
import { montarBanco } from "./banco.mjs";

const { db } = await montarBanco();
let falhas = 0;
const conferir = (nome, ok, visto) => {
  if (!ok) falhas++;
  console.log(`${ok ? "ok  " : "FALHOU"} ${nome}${ok ? "" : `\n       visto: ${JSON.stringify(visto)}`}`);
};
async function tentar(sql, params = []) {
  try {
    return { ok: true, rows: (await db.query(sql, params)).rows };
  } catch (e) {
    return { ok: false, code: e.code, message: e.message };
  }
}
const um = async (sql, params) => (await db.query(sql, params)).rows[0];
const hoje = (await um("select (now() at time zone 'America/Sao_Paulo')::date::text as d")).d;
const dia = async (n) => (await um(`select ($1::date + $2::int)::text as d`, [hoje, n])).d;
const mes = async (data, n) => (await um(`select ($1::date + ($2::int * interval '1 month'))::date::text as d`, [data, n])).d;

// ------------------------------------------------------------ o cenário
await db.exec(`insert into public.bases (id, nome) values ('sp', 'São Paulo')`);
const vendedor = randomUUID();
const cliente = randomUUID();
await db.query(`insert into auth.users (id, email) values ($1, 'v@x.example')`, [vendedor]);
await db.query(`insert into auth.users (id, email, raw_app_meta_data) values ($1, 'c@x.example', '{"tipo":"cliente"}')`, [cliente]);
await db.query(
  `insert into public.perfis (id, nome, email, whatsapp, papel, base_id) values ($1, 'Vera Vendedora', 'v@x.example', '11999990000', 'vendedor', 'sp')`,
  [vendedor],
);
const vendas = await um(`select * from public.pipelines where nome = 'Vendas'`);
const primeiraEtapa = (await um(`select id from public.etapas where pipeline_id = $1 order by ordem limit 1`, [vendas.id])).id;
const nomeDaEtapa = async (n) => (await um(`select e.nome from public.negociacoes g join public.etapas e on e.id = g.etapa_id where g.id = $1`, [n])).nome;

async function negociacao(nome) {
  return (
    await um(
      `insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, cliente_nome, cliente_celular, conta_id)
       values ($1, $2, $3, $4, '11988887777', $5) returning id`,
      [vendedor, vendas.id, primeiraEtapa, nome, cliente],
    )
  ).id;
}
async function cotar(n) {
  const p = {
    token: randomUUID().replaceAll("-", ""),
    chave: randomUUID(),
    negociacao_id: n,
    criado_por: vendedor,
    status: "ok",
    data: hoje,
    valida_ate: await dia(10),
    mensalidade_centavos: 24805,
    retrato: {},
  };
  return (await um(`select * from public.gravar_cotacao($1::jsonb)`, [JSON.stringify(p)])).id;
}
let cobrancas = 0;
async function registrar(n, cotacao, extra = {}, funcao = "registrar_cobranca") {
  const asaas_id = `pay_c${++cobrancas}`;
  const p = {
    negociacao_id: n,
    cotacao_id: cotacao,
    plano: "essencial",
    plano_nome: "Essencial",
    mensalidade_centavos: 24805,
    asaas_id,
    asaas_cliente: "cus_t1",
    valor_centavos: 54805,
    vencimento: await dia(2),
    pix_copia_e_cola: null,
    pix_imagem: null,
    link: "https://sandbox.asaas.com/i/abc",
    autor: null,
    avancar: true,
    ...extra,
  };
  const r = await tentar(`select public.${funcao}($1::jsonb) as id`, [JSON.stringify(p)]);
  return { ...r, asaas_id, id: r.ok ? r.rows[0].id : null };
}
let avisos = 0;
const avisar = async (evento, pagamento, extra = {}) =>
  (await um(`select public.receber_aviso_do_asaas($1::jsonb) as r`, [
    JSON.stringify({ id: `evt_${++avisos}`, event: evento, payment: { id: pagamento, ...extra } }),
  ])).r;
const cobranca = (asaas_id) => um(`select * from public.cobrancas where asaas_id = $1`, [asaas_id]);
const ultimoPagamento = async (n) =>
  JSON.parse((await um(`select detalhe from public.negociacao_eventos where negociacao_id = $1 and tipo = 'pagamento' order by id desc limit 1`, [n])).detalhe);
const ipsDa = async (n) =>
  (await um(`select count(*)::int as n from privado.ip_do_cartao i join public.cobrancas c on c.id = i.cobranca_id where c.negociacao_id = $1`, [n])).n;
let assinaturas = 0;
async function programar(n, extra = {}) {
  const asaas_id = `sub_c${++assinaturas}`;
  const p = {
    negociacao_id: n,
    asaas_id,
    plano: "essencial",
    plano_nome: "Essencial",
    valor_centavos: 24805,
    primeiro_vencimento: await dia(30),
    pagamentos: [],
    ...extra,
  };
  return { r: (await um(`select public.registrar_assinatura($1::jsonb) as r`, [JSON.stringify(p)])).r, asaas_id };
}

// ------------------------------------------------------------ o cartão na primeira cobrança
let vendaNoCartao;
let cotacaoDoCartao;
{
  const n = await negociacao("Cliente Cartão");
  const c = await cotar(n);
  const pix = await registrar(n, c, { pix_copia_e_cola: "000201", pix_imagem: "iVBOR" }, "registrar_pix");
  conferir("o site antigo continua gravando o Pix por registrar_pix", pix.ok && (await cobranca(pix.asaas_id)).forma === "pix", pix);
  await db.query(`select public.cancelar_cobranca($1, null)`, [pix.asaas_id]);

  const cartao = await registrar(n, c, { forma: "cartao", ip: "200.150.10.20" });
  const k = await cobranca(cartao.asaas_id);
  conferir("a cobrança no cartão grava sem QR Code, com o link do Asaas", cartao.ok && k.forma === "cartao" && k.pix_copia_e_cola === null && k.link !== null, { cartao, k });
  conferir("o IP de quem pediu o cartão fica fora de public", (await ipsDa(n)) === 1);
  const gerado = await ultimoPagamento(n);
  conferir("o histórico conta que a cobrança é no cartão", gerado.acao === "gerado" && gerado.forma === "cartao", gerado);
  conferir("a cobrança no cartão leva à etapa de aguardar o pagamento", (await nomeDaEtapa(n)) === "Aguardando pagamento");

  const pago = await avisar("PAYMENT_CONFIRMED", cartao.asaas_id, {
    billingType: "CREDIT_CARD",
    creditCard: { creditCardNumber: "2220", creditCardBrand: "VISA", creditCardToken: "nao-guardar" },
    transactionReceiptUrl: "https://sandbox.asaas.com/comprovantes/123",
  });
  const depois = await cobranca(cartao.asaas_id);
  conferir("o cartão aprovado fecha a venda e manda programar", pago.resultado === "paga" && pago.programar === n, pago);
  conferir(
    "guarda só a bandeira, o final e o comprovante",
    depois.cartao_bandeira === "VISA" && depois.cartao_final === "2220" && depois.comprovante === "https://sandbox.asaas.com/comprovantes/123",
    depois,
  );
  const linha = JSON.stringify(await um(`select * from public.cobrancas where asaas_id = $1`, [cartao.asaas_id]));
  conferir("o token do cartão não fica em lugar nenhum da cobrança", !linha.includes("nao-guardar"));
  const evento = await ultimoPagamento(n);
  conferir("o histórico do pago traz o cartão", evento.forma === "cartao" && evento.final === "2220" && evento.cartao === "VISA", evento);
  const ip = (await um(`select public.ip_do_cartao($1) as ip`, [n])).ip;
  conferir("o servidor lê o IP do cartão pago", ip === "200.150.10.20", ip);

  const recebido = await avisar("PAYMENT_RECEIVED", cartao.asaas_id, { billingType: "CREDIT_CARD" });
  conferir("o recebido do cartão, um mês depois, não muda nada", recebido.resultado === "sem mudança" && (await cobranca(cartao.asaas_id)).cartao_final === "2220", recebido);

  const p = await programar(n, {
    forma: "cartao",
    cotacao_id: c,
    cartao_bandeira: "VISA",
    cartao_final: "2220",
    automatica: true,
    pagamentos: [{ id: "pay_cm1", value: 248.05, dueDate: await dia(30), status: "PENDING", invoiceUrl: "https://sandbox.asaas.com/i/m1" }],
  });
  const a = await um(`select * from public.assinaturas where negociacao_id = $1`, [n]);
  conferir("a mensalidade no cartão grava a forma, o cartão e o plano", p.r === true && a.forma === "cartao" && a.cartao_final === "2220" && a.automatica && a.plano === "essencial" && a.cotacao_id === c, a);
  conferir("programada a mensalidade, o IP sai", (await ipsDa(n)) === 0);
  conferir("a mensalidade da assinatura no cartão é no cartão", (await cobranca("pay_cm1")).forma === "cartao");
  vendaNoCartao = n;
  cotacaoDoCartao = c;
}

// ------------------------------------------------------------ o que o aviso não deixa entrar
{
  const n = await negociacao("Cliente Estranho");
  const c = await cotar(n);
  const k = await registrar(n, c, { forma: "cartao", ip: "isto não é um IP" });
  conferir("um IP que não se lê não impede a cobrança", k.ok && (await ipsDa(n)) === 0, k);
  const pago = await avisar("PAYMENT_CONFIRMED", k.asaas_id, {
    billingType: "CREDIT_CARD",
    creditCard: { creditCardNumber: "12345", creditCardBrand: "visa<script>" },
    transactionReceiptUrl: "http://sem-https.com/x",
  });
  const depois = await cobranca(k.asaas_id);
  conferir(
    "bandeira, final e comprovante fora do formato ficam de fora, e o aviso entra",
    pago.resultado === "paga" && depois.cartao_bandeira === null && depois.cartao_final === null && depois.comprovante === null,
    { pago, depois },
  );
}
{
  const n = await negociacao("Cliente Recusado");
  const c = await cotar(n);
  const k = await registrar(n, c, { forma: "cartao" });
  const recusa = await avisar("PAYMENT_CREDIT_CARD_CAPTURE_REFUSED", k.asaas_id, { billingType: "CREDIT_CARD" });
  conferir("o cartão recusado entra no histórico e a cobrança segue em aberto", recusa.resultado === "cartão recusado" && (await cobranca(k.asaas_id)).status === "pendente" && (await ultimoPagamento(n)).acao === "recusado", recusa);
  const pix = await avisar("PAYMENT_CONFIRMED", k.asaas_id, { billingType: "PIX" });
  conferir("pago por outra forma, vale a que o Asaas conta", pix.resultado === "paga" && (await cobranca(k.asaas_id)).forma === "pix", pix);
}

// ------------------------------------------------------------ RF50: a troca de plano
{
  const n = vendaNoCartao;
  const troca = (extra = {}) =>
    tentar(`select public.trocar_plano($1::jsonb) as r`, [
      JSON.stringify({ negociacao_id: n, cotacao_id: cotacaoDoCartao, plano: "completo", plano_nome: "Completo", valor_centavos: 31990, quem: "cliente", autor: null, ...extra }),
    ]);
  const r = await troca();
  const a = await um(`select * from public.assinaturas where negociacao_id = $1`, [n]);
  conferir(
    "a troca fica pedida: até a mensalidade nova ser paga, vale o plano de hoje",
    r.ok && r.rows[0].r.resultado === "pedida" && a.plano === "essencial" && Number(a.valor_centavos) === 24805 && a.troca_plano === "completo" && Number(a.troca_valor_centavos) === 31990,
    { r, a },
  );
  const m1 = await cobranca("pay_cm1");
  conferir("a mensalidade que espera pagamento já sai com o valor novo", Number(m1.valor_centavos) === 31990 && m1.plano_nome === "Completo", m1);
  const ev = await ultimoPagamento(n);
  conferir("o histórico conta de que plano para qual", ev.acao === "troca_pedida" && ev.de === "Essencial" && ev.plano === "Completo", ev);
  const igual = await troca();
  conferir("trocar para o mesmo plano não muda nada", igual.ok && igual.rows[0].r.resultado === "igual", igual);
  const outra = await cotar(n);
  const velha = await troca({ plano: "essencial", plano_nome: "Essencial", valor_centavos: 24805 });
  conferir("a troca por uma cotação que ficou antiga é recusada (PX002)", !velha.ok && velha.code === "PX002", velha);
  cotacaoDoCartao = outra;
  const semAssinatura = await tentar(`select public.trocar_plano($1::jsonb)`, [JSON.stringify({ negociacao_id: await negociacao("Sem Venda"), cotacao_id: outra, plano: "x", plano_nome: "X", valor_centavos: 100 })]);
  conferir("sem mensalidade programada, não há troca (P0002)", !semAssinatura.ok && semAssinatura.code === "P0002", semAssinatura);
}

// ------------------------------------------------------------ RF49: o cancelamento
{
  // Uma venda no Pix com uma mensalidade paga, uma vencida (com o caso aberto) e uma pendente
  const n = await negociacao("Cliente Cancela");
  const c = await cotar(n);
  const k = await registrar(n, c, { pix_copia_e_cola: "000201", pix_imagem: "iVBOR" });
  await avisar("PAYMENT_RECEIVED", k.asaas_id, { billingType: "PIX" });
  const primeiro = await dia(30);
  const { asaas_id: sub } = await programar(n, {
    primeiro_vencimento: primeiro,
    pagamentos: [
      { id: "pay_x1", value: 248.05, dueDate: primeiro, status: "PENDING" },
      { id: "pay_x2", value: 248.05, dueDate: await mes(primeiro, 1), status: "PENDING" },
      { id: "pay_x3", value: 248.05, dueDate: await mes(primeiro, 2), status: "PENDING" },
    ],
  });
  await avisar("PAYMENT_RECEIVED", "pay_x1", { billingType: "PIX" });
  await avisar("PAYMENT_OVERDUE", "pay_x2");
  const caso = (await cobranca("pay_x2")).caso_id;
  conferir("o cenário tem o caso aberto na inadimplência", caso !== null && (await nomeDaEtapa(caso)) === "Vencida");
  const etapaDaVenda = await nomeDaEtapa(n);

  const cancelar = (extra = {}) =>
    tentar(`select public.cancelar_protecao($1::jsonb) as r`, [
      JSON.stringify({ negociacao_id: n, quem: "cliente", autor: null, motivo: "preco", detalhe: "  Ficou pesado no mês  ", ...extra }),
    ]);
  const invalido = await cancelar({ motivo: "inventado" });
  conferir("um motivo fora da lista é recusado", !invalido.ok && invalido.code === "23514", invalido);
  const semAutor = await cancelar({ quem: "equipe", autor: null });
  conferir("a equipe cancela com o nome de quem cancelou", !semAutor.ok && semAutor.code === "23514", semAutor);

  const r = await cancelar();
  const a = await um(`select * from public.assinaturas where negociacao_id = $1`, [n]);
  const esperado = (await um(`select (($1::date + interval '1 month')::date - 1)::text as d`, [primeiro])).d;
  conferir("a proteção vale até a véspera do vencimento seguinte ao da última paga", r.ok && r.rows[0].r.vale_ate === esperado, { r, esperado });
  conferir("guarda quem cancelou, o motivo e o detalhe sem espaços nas pontas", a.quem_cancelou === "cliente" && a.motivo_do_cancelamento === "preco" && a.detalhe_do_cancelamento === "Ficou pesado no mês" && a.cancelada_por === null, a);
  conferir(
    "a vencida e a pendente saem; a paga fica",
    (await cobranca("pay_x1")).status === "paga" && (await cobranca("pay_x2")).status === "cancelada" && (await cobranca("pay_x3")).status === "cancelada" && r.rows[0].r.abertas === 2,
    r.rows?.[0],
  );
  const etapaDoCaso = await um(`select e.nome, e.tipo, g.motivo_perda from public.negociacoes g join public.etapas e on e.id = g.etapa_id where g.id = $1`, [caso]);
  conferir("o caso de inadimplência vai para a etapa perdida, com o motivo", etapaDoCaso.tipo === "perdida" && etapaDoCaso.motivo_perda === "Proteção cancelada", etapaDoCaso);
  conferir("a venda fica na etapa em que estava", (await nomeDaEtapa(n)) === etapaDaVenda);
  const ev = await ultimoPagamento(n);
  conferir("o histórico conta o cancelamento", ev.acao === "cancelada" && ev.quem === "cliente" && ev.motivo === "preco", ev);
  const deNovo = await cancelar();
  conferir("cancelar de novo é recusado (PX004)", !deNovo.ok && deNovo.code === "PX004", deNovo);
  const nova = await avisar("PAYMENT_CREATED", "pay_x4", { subscription: sub, value: 248.05, dueDate: await mes(primeiro, 3) });
  conferir("depois do cancelamento, nenhuma mensalidade nova entra", nova.resultado === "desconhecida" && !(await cobranca("pay_x4")), nova);
  const troca = await tentar(`select public.trocar_plano($1::jsonb)`, [JSON.stringify({ negociacao_id: n, cotacao_id: c, plano: "completo", plano_nome: "Completo", valor_centavos: 31990 })]);
  conferir("a proteção cancelada não troca de plano (PX004)", !troca.ok && troca.code === "PX004", troca);
}
{
  // Sem mensalidade paga: vale até a véspera do primeiro vencimento. A equipe cancela
  const n = await negociacao("Cliente Equipe");
  const c = await cotar(n);
  const k = await registrar(n, c, { pix_copia_e_cola: "000201", pix_imagem: "iVBOR" });
  await avisar("PAYMENT_RECEIVED", k.asaas_id, { billingType: "PIX" });
  await programar(n, { primeiro_vencimento: await dia(30) });
  const r = await tentar(`select public.cancelar_protecao($1::jsonb) as r`, [JSON.stringify({ negociacao_id: n, quem: "equipe", autor: vendedor, motivo: "vendeu", detalhe: "" })]);
  const a = await um(`select * from public.assinaturas where negociacao_id = $1`, [n]);
  conferir("sem mensalidade paga, vale até a véspera do primeiro vencimento", r.ok && r.rows[0].r.vale_ate === (await dia(29)), r);
  conferir("a equipe cancela com o nome dela, e o detalhe vazio fica nulo", a.quem_cancelou === "equipe" && a.cancelada_por === vendedor && a.detalhe_do_cancelamento === null, a);
  const ev = await um(`select autor_id from public.negociacao_eventos where negociacao_id = $1 and tipo = 'pagamento' order by id desc limit 1`, [n]);
  conferir("o histórico do cancelamento leva o autor da equipe", ev.autor_id === vendedor, ev);
}
{
  const r = await tentar(`select public.cancelar_protecao($1::jsonb)`, [JSON.stringify({ negociacao_id: await negociacao("Sem Assinatura"), quem: "cliente", motivo: "preco" })]);
  conferir("sem mensalidade programada, não há o que cancelar (P0002)", !r.ok && r.code === "P0002", r);
}

// ------------------------------------------------------------ a área do cliente
{
  await db.exec(`set role authenticated`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`, [
    cliente,
    JSON.stringify({ sub: cliente, app_metadata: { tipo: "cliente" } }),
  ]);
  const r = await tentar(`select public.minha_conta() as r`);
  await db.exec(`reset role`);
  await db.query(`select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)`);
  const pedidos = r.ok ? r.rows[0].r.pedidos : [];
  const cartao = pedidos.find((p) => p.id === vendaNoCartao);
  const paga = cartao?.cobrancas.find((b) => b.tipo === "primeira" && b.status === "paga");
  conferir("a área do cliente mostra a forma, o cartão e o comprovante do pagamento", paga?.forma === "cartao" && paga?.cartao_final === "2220" && paga?.comprovante?.startsWith("https://"), paga);
  conferir(
    "a mensalidade mostra o plano, a troca pedida, o cartão e se o Asaas cobra sozinho",
    cartao?.assinatura?.plano === "essencial" && cartao.assinatura.troca_plano === "completo" && cartao.assinatura.cartao_final === "2220" && cartao.assinatura.automatica === true,
    cartao?.assinatura,
  );
  const cancelada = pedidos.find((p) => p.assinatura?.cancelada_em);
  conferir("a mensalidade cancelada mostra até quando vale", cancelada?.assinatura?.vale_ate && cancelada.assinatura.quem_cancelou, cancelada?.assinatura);
  const ids = new Set(pedidos.flatMap((p) => p.cobrancas.map((b) => b.id)));
  conferir("cada cobrança tem o id, para a lista na tela", ids.size === pedidos.reduce((s, p) => s + p.cobrancas.length, 0) && !ids.has(undefined));
}

// ------------------------------------------------------------ quem pode chamar
for (const papel of ["anon", "authenticated"]) {
  for (const chamada of [
    `select public.registrar_cobranca('{}'::jsonb)`,
    `select public.cancelar_protecao('{}'::jsonb)`,
    `select public.trocar_plano('{}'::jsonb)`,
    `select public.ip_do_cartao(gen_random_uuid())`,
    `select * from privado.ip_do_cartao`,
  ]) {
    await db.exec(`set role ${papel}`);
    const r = await tentar(chamada);
    await db.exec(`reset role`);
    conferir(`${papel} não chega a ${chamada.slice(7, 60)}`, !r.ok && r.code === "42501", r);
  }
}
await db.exec(`set role service_role`);
const doServidor = await tentar(`select public.ip_do_cartao(gen_random_uuid()) as ip`);
await db.exec(`reset role`);
conferir("o servidor lê o IP do cartão", doServidor.ok && doServidor.rows[0].ip === null, doServidor);
{
  const k = await um(`select id from public.cobrancas where forma = 'pix' limit 1`);
  const r = await tentar(`update public.cobrancas set cartao_final = '1234' where id = $1`, [k.id]);
  conferir("o final do cartão só cabe numa cobrança no cartão", !r.ok && r.code === "23514", r);
}

console.log(falhas ? `\n${falhas} conferência(s) falharam` : "\ntudo conferido");
process.exit(falhas ? 1 : 0);
