// A segunda parte da revisão de segurança (26/12) num Postgres na memória com todas as migrações:
// a mensalidade paga com outro valor, a vencida no valor da troca e a contestação no cancelamento.
// Nada aqui fala com o banco publicado.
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
const etapa = (n) => um(`select e.nome, e.tipo from public.negociacoes g join public.etapas e on e.id = g.etapa_id where g.id = $1`, [n]);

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
async function registrar(n, cotacao, extra = {}) {
  const asaas_id = `pay_r${++cobrancas}`;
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
    pix_copia_e_cola: "000201",
    pix_imagem: "iVBOR",
    link: "https://sandbox.asaas.com/i/abc",
    autor: null,
    avancar: true,
    ...extra,
  };
  const r = await tentar(`select public.registrar_cobranca($1::jsonb) as id`, [JSON.stringify(p)]);
  return { ...r, asaas_id };
}
let avisos = 0;
const avisar = async (evento, pagamento, extra = {}) =>
  (await um(`select public.receber_aviso_do_asaas($1::jsonb) as r`, [
    JSON.stringify({ id: `evt_${++avisos}`, event: evento, payment: { id: pagamento, ...extra } }),
  ])).r;
const cobranca = (asaas_id) => um(`select * from public.cobrancas where asaas_id = $1`, [asaas_id]);
const assinatura = (n) => um(`select * from public.assinaturas where negociacao_id = $1`, [n]);
const ultimoPagamento = async (n) =>
  JSON.parse((await um(`select detalhe from public.negociacao_eventos where negociacao_id = $1 and tipo = 'pagamento' order by id desc limit 1`, [n])).detalhe);
let assinaturas = 0;
async function programar(n, extra = {}) {
  const asaas_id = `sub_r${++assinaturas}`;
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
  const r = await tentar(`select public.registrar_assinatura($1::jsonb) as r`, [JSON.stringify(p)]);
  return { ...r, r: r.ok ? r.rows[0].r : undefined, asaas_id };
}
const reservar = async (n, operacao) => (await um(`select public.reservar_no_asaas($1, $2) as r`, [n, operacao])).r;
const liberar = (n, reserva) => db.query(`select public.liberar_no_asaas($1, $2)`, [n, reserva]);
const reservas = async (n) => (await um(`select count(*)::int as n from privado.reservas_no_asaas where negociacao_id = $1`, [n])).n;

// Uma venda paga no Pix, pronta para programar a mensalidade
async function vendaPaga(nome) {
  const n = await negociacao(nome);
  const c = await cotar(n);
  const k = await registrar(n, c);
  await avisar("PAYMENT_RECEIVED", k.asaas_id, { billingType: "PIX" });
  return { n, c, primeira: k.asaas_id };
}

// ------------------------------------------------------------ os ajudantes desta parte
const trocar = async (n, c, extra = {}) => {
  const reserva = await reservar(n, "trocar");
  const x = await tentar(`select public.trocar_plano($1::jsonb) as r`, [
    JSON.stringify({ negociacao_id: n, cotacao_id: c, quem: "cliente", autor: null, reserva, ...extra }),
  ]);
  await liberar(n, reserva);
  return x.ok ? x.rows[0].r : x;
};
const desfazer = async (n, extra = {}) => {
  const reserva = await reservar(n, "desfazer");
  const x = await tentar(`select public.desfazer_troca($1::jsonb) as r`, [JSON.stringify({ negociacao_id: n, quem: "cliente", reserva, ...extra })]);
  await liberar(n, reserva);
  return x.ok ? x.rows[0].r : x;
};
const cancelar = async (n, extra = {}) => {
  const reserva = await reservar(n, "cancelar");
  const r = await tentar(`select public.cancelar_protecao($1::jsonb) as r`, [
    JSON.stringify({ negociacao_id: n, quem: "cliente", autor: null, motivo: "preco", detalhe: "", reserva, ...extra }),
  ]);
  await liberar(n, reserva);
  return r;
};
const dia2 = async (data, n) => (await um(`select ($1::date + $2::int)::text as d`, [data, n])).d;
const valeAte = async (n) => (await um(`select vale_ate::text as v from public.assinaturas where negociacao_id = $1`, [n])).v;
const eventos = async (n) =>
  (await db.query(`select detalhe from public.negociacao_eventos where negociacao_id = $1 and tipo = 'pagamento' order by id`, [n])).rows.map((r) =>
    JSON.parse(r.detalhe),
  );

// ------------------------------------------------------------ a mensalidade paga com outro valor
{
  const { n, c } = await vendaPaga("Cliente Valor");
  const primeiro = await dia(30);
  await programar(n, {
    reserva: await reservar(n, "programar"),
    cotacao_id: c,
    primeiro_vencimento: primeiro,
    pagamentos: [
      { id: "pay_v1", value: 248.05, dueDate: primeiro, status: "PENDING" },
      { id: "pay_v2", value: 248.05, dueDate: await mes(primeiro, 1), status: "PENDING" },
      { id: "pay_v3", value: 248.05, dueDate: await mes(primeiro, 2), status: "PENDING" },
      { id: "pay_v4", value: 248.05, dueDate: await mes(primeiro, 3), status: "PENDING" },
    ],
  });
  const certo = await avisar("PAYMENT_RECEIVED", "pay_v1", { billingType: "PIX", value: 248.05 });
  const v1 = await cobranca("pay_v1");
  conferir("paga no valor esperado: nada a conferir", certo.resultado === "paga" && v1.valor_esperado_centavos === null && Number(v1.valor_centavos) === 24805, { certo, v1 });

  const menos = await avisar("PAYMENT_RECEIVED", "pay_v2", { billingType: "PIX", value: 200.0 });
  const v2 = await cobranca("pay_v2");
  conferir(
    "paga com outro valor: guarda o pago e o esperado, para a equipe conferir",
    menos.resultado === "paga, valor a conferir" && v2.status === "paga" && Number(v2.valor_centavos) === 20000 && Number(v2.valor_esperado_centavos) === 24805,
    { menos, v2 },
  );
  const ev = await ultimoPagamento(n);
  conferir("o histórico conta o pago e o esperado", ev.acao === "pago" && ev.valor === 20000 && ev.esperado === 24805, ev);
  conferir("o plano não muda", (await assinatura(n)).plano === "essencial");

  // Duas vencidas no mesmo caso: a paga com outro valor segura o caso aberto
  await avisar("PAYMENT_OVERDUE", "pay_v3");
  await avisar("PAYMENT_OVERDUE", "pay_v4");
  const caso = (await cobranca("pay_v3")).caso_id;
  conferir("as duas vencidas entram no mesmo caso", caso && (await cobranca("pay_v4")).caso_id === caso);
  const pagaMenos = await avisar("PAYMENT_RECEIVED", "pay_v3", { billingType: "PIX", value: 100.0 });
  conferir("a vencida paga com outro valor não resolve o caso", pagaMenos.resultado === "paga, valor a conferir" && (await etapa(caso)).tipo === "aberta", pagaMenos);
  const pagaCerto = await avisar("PAYMENT_RECEIVED", "pay_v4", { billingType: "PIX", value: 248.05 });
  conferir("a outra paga certo, e o caso segue aberto pela diferença", pagaCerto.resultado === "paga" && (await etapa(caso)).tipo === "aberta", pagaCerto);

  // Contestação revertida com a proteção ativa: nada muda na proteção
  await avisar("PAYMENT_CHARGEBACK_REQUESTED", "pay_v1");
  await avisar("PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "pay_v1");
  const evRevertida = await ultimoPagamento(n);
  conferir(
    "com a proteção ativa, a reversão não estende nada",
    evRevertida.acao === "contestacao_revertida" && evRevertida.vale_ate === undefined && (await valeAte(n)) === null,
    evRevertida,
  );

  const naAdesao = await tentar(`update public.cobrancas set valor_esperado_centavos = 100 where negociacao_id = $1 and tipo = 'primeira'`, [n]);
  conferir("o valor esperado é só da mensalidade paga", !naAdesao.ok && naAdesao.code === "23514", naAdesao);
  const naPendente = await tentar(`update public.cobrancas set valor_esperado_centavos = 100 where asaas_id = 'pay_v1' and status = 'pendente'`);
  conferir("(a pendente nem chega a ter)", naPendente.ok);
}

// Um pagamento que cruzou com a desistência da troca: chega no valor da troca, que já saiu
{
  const { n, c } = await vendaPaga("Cliente Corrida");
  const primeiro = await dia(30);
  await programar(n, {
    reserva: await reservar(n, "programar"),
    cotacao_id: c,
    primeiro_vencimento: primeiro,
    pagamentos: [{ id: "pay_c1", value: 248.05, dueDate: primeiro, status: "PENDING" }],
  });
  const pedida = await trocar(n, c, { plano: "completo", plano_nome: "Completo", valor_centavos: 31990 });
  conferir("a troca fica pedida e a pendente sai no valor novo", pedida.resultado === "pedida" && Number((await cobranca("pay_c1")).valor_centavos) === 31990, pedida);
  const desfeita = await desfazer(n);
  conferir("desistir volta a pendente ao valor de hoje", desfeita.resultado === "desfeita" && Number((await cobranca("pay_c1")).valor_centavos) === 24805, desfeita);
  const cruzou = await avisar("PAYMENT_RECEIVED", "pay_c1", { billingType: "PIX", value: 319.9 });
  const c1 = await cobranca("pay_c1");
  const a = await assinatura(n);
  conferir(
    "o pagamento no valor da troca desfeita fica para conferir, e o plano não muda",
    cruzou.resultado === "paga, valor a conferir" && Number(c1.valor_centavos) === 31990 && Number(c1.valor_esperado_centavos) === 24805 && a.plano === "essencial",
    { cruzou, c1, a },
  );
}

// ------------------------------------------------------------ a vencida no valor da troca
{
  const { n, c } = await vendaPaga("Cliente Vencida Na Troca");
  const primeiro = await dia(30);
  await programar(n, {
    reserva: await reservar(n, "programar"),
    cotacao_id: c,
    primeiro_vencimento: primeiro,
    pagamentos: [{ id: "pay_x1", value: 248.05, dueDate: primeiro, status: "PENDING" }],
  });
  await trocar(n, c, { plano: "completo", plano_nome: "Completo", valor_centavos: 31990 });
  await avisar("PAYMENT_OVERDUE", "pay_x1");
  const x1 = await cobranca("pay_x1");
  conferir("a mensalidade da troca vence no valor novo", x1.status === "vencida" && Number(x1.valor_centavos) === 31990 && x1.plano_nome === "Completo", x1);

  const sair = await desfazer(n);
  conferir("com ela vencida, desistir da troca é recusado (PX006)", sair.code === "PX006", sair);
  const voltar = await trocar(n, c, { plano: "essencial", plano_nome: "Essencial", valor_centavos: 24805 });
  conferir("escolher o plano de hoje também é recusado (PX006)", voltar.code === "PX006", voltar);
  const outro = await trocar(n, c, { plano: "premium", plano_nome: "Premium", valor_centavos: 39990 });
  conferir("pedir um terceiro plano também é recusado (PX006)", outro.code === "PX006", outro);
  const mesma = await trocar(n, c, { plano: "completo", plano_nome: "Completo", valor_centavos: 31990 });
  conferir("pedir a mesma troca de novo não muda nada", mesma.resultado === "igual", mesma);
  conferir("a recusa não mexe na troca pedida", (await assinatura(n)).troca_plano === "completo");
  conferir("a reserva da operação recusada volta a ficar livre", (await reservas(n)) === 0);

  const paga = await avisar("PAYMENT_RECEIVED", "pay_x1", { billingType: "PIX", value: 319.9 });
  const a = await assinatura(n);
  const trocado = (await eventos(n)).some((e) => e.acao === "plano_trocado");
  conferir("paga a vencida, o plano novo passa a valer (e o caso dela se resolve)", trocado && a.plano === "completo" && a.troca_plano === null && paga.resultado === "paga, caso resolvido", { paga, a });
}
{
  // Com uma vencida no valor de hoje, a troca nova espera o pagamento dela
  const { n, c } = await vendaPaga("Cliente Vencida Antiga");
  const primeiro = await dia(30);
  await programar(n, {
    reserva: await reservar(n, "programar"),
    cotacao_id: c,
    primeiro_vencimento: primeiro,
    pagamentos: [
      { id: "pay_y1", value: 248.05, dueDate: primeiro, status: "PENDING" },
      { id: "pay_y2", value: 248.05, dueDate: await mes(primeiro, 1), status: "PENDING" },
    ],
  });
  await avisar("PAYMENT_OVERDUE", "pay_y1");
  const espera = await trocar(n, c, { plano: "completo", plano_nome: "Completo", valor_centavos: 31990 });
  const a = await assinatura(n);
  conferir(
    "com uma vencida no valor de hoje, a troca nova espera o pagamento dela (PX007), e nada muda",
    espera.code === "PX007" && a.troca_plano === null && Number((await cobranca("pay_y2")).valor_centavos) === 24805,
    { espera, a },
  );
  conferir("(a reserva da troca recusada volta a ficar livre)", (await reservas(n)) === 0);
  await avisar("PAYMENT_RECEIVED", "pay_y1", { billingType: "PIX", value: 248.05 });
  const pedida = await trocar(n, c, { plano: "completo", plano_nome: "Completo", valor_centavos: 31990 });
  conferir("paga a vencida, a troca sai", pedida.resultado === "pedida" && Number((await cobranca("pay_y2")).valor_centavos) === 31990, pedida);
}
{
  // Uma troca pedida antes desta regra, com uma vencida no valor de hoje: desistir continua valendo,
  // a troca nova espera, e a vencida paga no valor da troca não põe o plano novo em vigor
  const { n, c } = await vendaPaga("Cliente Troca Antiga");
  const primeiro = await dia(30);
  await programar(n, {
    reserva: await reservar(n, "programar"),
    cotacao_id: c,
    primeiro_vencimento: primeiro,
    pagamentos: [{ id: "pay_l1", value: 248.05, dueDate: primeiro, status: "PENDING" }],
  });
  await avisar("PAYMENT_OVERDUE", "pay_l1");
  const trocaAntiga = () =>
    db.query(
      `update public.assinaturas set troca_plano = 'completo', troca_plano_nome = 'Completo', troca_valor_centavos = 31990,
         troca_cotacao_id = $2, troca_pedida_em = now(), troca_quem = 'cliente' where negociacao_id = $1`,
      [n, c],
    );
  await trocaAntiga();
  const outra = await trocar(n, c, { plano: "premium", plano_nome: "Premium", valor_centavos: 39990 });
  conferir("com a vencida no valor de hoje, trocar a troca pedida por outra espera (PX007)", outra.code === "PX007", outra);
  const desistiu = await desfazer(n);
  conferir("desistir da troca pedida continua valendo", desistiu.resultado === "desfeita" && (await assinatura(n)).troca_plano === null, desistiu);
  await trocaAntiga();
  const deHoje = await trocar(n, c, { plano: "essencial", plano_nome: "Essencial", valor_centavos: 24805 });
  conferir("escolher o plano de hoje também desfaz", deHoje.resultado === "desfeita", deHoje);

  await trocaAntiga();
  // O Asaas mudou o valor da vencida para o da troca: ela continua sendo do plano de hoje
  await avisar("PAYMENT_UPDATED", "pay_l1", { value: 319.9, dueDate: await dia(-1) });
  const l1 = await cobranca("pay_l1");
  conferir("(a vencida fica com o valor da troca, no plano de hoje)", l1.status === "vencida" && Number(l1.valor_centavos) === 31990 && l1.plano_nome === "Essencial", l1);
  const paga = await avisar("PAYMENT_RECEIVED", "pay_l1", { billingType: "PIX", value: 319.9 });
  const a = await assinatura(n);
  conferir(
    "paga no valor da troca, a mensalidade que não é da troca não põe o plano novo em vigor",
    a.plano === "essencial" && a.troca_plano === "completo" && !(await eventos(n)).some((e) => e.acao === "plano_trocado") && paga.resultado === "paga, caso resolvido",
    { paga, a },
  );
}
{
  // A mensalidade nova que o Asaas cria no valor da troca é da troca: paga, o plano novo passa a valer
  const { n, c } = await vendaPaga("Cliente Mensalidade Nova");
  const primeiro = await dia(30);
  const { asaas_id: sub } = await programar(n, {
    reserva: await reservar(n, "programar"),
    cotacao_id: c,
    primeiro_vencimento: primeiro,
    pagamentos: [{ id: "pay_m1", value: 248.05, dueDate: primeiro, status: "PENDING" }],
  });
  await avisar("PAYMENT_RECEIVED", "pay_m1", { billingType: "PIX", value: 248.05 });
  const pedida = await trocar(n, c, { plano: "completo", plano_nome: "Completo", valor_centavos: 31990 });
  conferir("(a troca fica pedida)", pedida.resultado === "pedida", pedida);
  const criada = await avisar("PAYMENT_CREATED", "pay_m2", { subscription: sub, value: 319.9, dueDate: await mes(primeiro, 1) });
  const m2 = await cobranca("pay_m2");
  conferir("a mensalidade nova no valor da troca entra no plano novo", criada.resultado === "mensalidade nova" && m2?.plano_nome === "Completo", { criada, m2 });
  await avisar("PAYMENT_RECEIVED", "pay_m2", { billingType: "PIX", value: 319.9 });
  const a = await assinatura(n);
  conferir("paga, o plano novo passa a valer", a.plano === "completo" && a.troca_plano === null && Number(a.valor_centavos) === 31990, a);
}

// ------------------------------------------------------------ o cancelamento com a contestação aberta
{
  const { n, c } = await vendaPaga("Cliente Cancela Contestado");
  const primeiro = await dia(30);
  const segundo = await mes(primeiro, 1);
  await programar(n, {
    reserva: await reservar(n, "programar"),
    forma: "cartao",
    cotacao_id: c,
    cartao_bandeira: "VISA",
    cartao_final: "2220",
    automatica: true,
    primeiro_vencimento: primeiro,
    pagamentos: [
      { id: "pay_k1", value: 248.05, dueDate: primeiro, status: "PENDING" },
      { id: "pay_k2", value: 248.05, dueDate: segundo, status: "PENDING" },
    ],
  });
  const cartao = { billingType: "CREDIT_CARD", value: 248.05, creditCard: { creditCardNumber: "2220", creditCardBrand: "VISA" } };
  await avisar("PAYMENT_CONFIRMED", "pay_k1", cartao);
  await avisar("PAYMENT_CONFIRMED", "pay_k2", cartao);
  await avisar("PAYMENT_CHARGEBACK_REQUESTED", "pay_k2");
  const r = await cancelar(n);
  const ateK1 = await dia2(await mes(primeiro, 1), -1);
  conferir("o mês contestado não conta: vale até o fim do último mês pago que vale", r.ok && r.rows[0].r.vale_ate === ateK1, { r, ateK1 });

  const revertida = await avisar("PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "pay_k2");
  const ateK2 = await dia2(await mes(segundo, 1), -1);
  const ev = (await eventos(n)).find((e) => e.acao === "contestacao_revertida");
  conferir(
    "o banco do cartão deu razão à Pantrex: a proteção cancelada vale até o fim do mês contestado",
    revertida.resultado.startsWith("contestação revertida") && (await valeAte(n)) === ateK2 && ev?.vale_ate === ateK2,
    { revertida, vale_ate: await valeAte(n), ateK2, ev },
  );
  await avisar("PAYMENT_CHARGEBACK_REQUESTED", "pay_k1");
  await avisar("PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "pay_k1");
  conferir("a reversão de um mês mais antigo não encurta a proteção", (await valeAte(n)) === ateK2);
}
{
  const { n, primeira } = await vendaPaga("Cliente Contesta Adesao");
  await programar(n, { reserva: await reservar(n, "programar"), primeiro_vencimento: await dia(30) });
  await avisar("PAYMENT_CHARGEBACK_REQUESTED", primeira);
  const r = await cancelar(n);
  conferir("a adesão contestada, sem outro pagamento que valha: a proteção acaba hoje", r.ok && r.rows[0].r.vale_ate === hoje, r);
  await avisar("PAYMENT_AWAITING_CHARGEBACK_REVERSAL", primeira);
  conferir("revertida, a proteção vale até a véspera do primeiro vencimento", (await valeAte(n)) === (await dia(29)));
}
{
  // Cancelada com o dinheiro devolvido, a proteção acabou por escolha: a reversão não a estende
  const { n, c } = await vendaPaga("Cliente Devolvido E Contestado");
  const primeiro = await dia(30);
  await programar(n, {
    reserva: await reservar(n, "programar"),
    cotacao_id: c,
    primeiro_vencimento: primeiro,
    pagamentos: [{ id: "pay_d1", value: 248.05, dueDate: primeiro, status: "PENDING" }],
  });
  await avisar("PAYMENT_CONFIRMED", "pay_d1", { billingType: "CREDIT_CARD", value: 248.05 });
  await avisar("PAYMENT_CHARGEBACK_REQUESTED", "pay_d1");
  const r = await cancelar(n, { reembolso_centavos: 54805 });
  await avisar("PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "pay_d1");
  const ev = await ultimoPagamento(n);
  conferir(
    "com reembolso no cancelamento, a reversão não estende a proteção",
    r.ok && (await valeAte(n)) === hoje && ev.acao === "contestacao_revertida" && ev.vale_ate === undefined,
    { r, ev },
  );
}
{
  // Sem contestação, o cancelamento segue a regra de sempre
  const { n } = await vendaPaga("Cliente Sem Contestacao");
  await programar(n, { reserva: await reservar(n, "programar"), primeiro_vencimento: await dia(30) });
  const r = await cancelar(n);
  conferir("sem contestação, vale até a véspera do primeiro vencimento, como antes", r.ok && r.rows[0].r.vale_ate === (await dia(29)), r);
}

// ------------------------------------------------------------ a contestação e a devolução depois do cancelamento
const ultimo = async (n, acao) => (await eventos(n)).findLast((e) => e.acao === acao);
const noCartao = { billingType: "CREDIT_CARD", value: 248.05, creditCard: { creditCardNumber: "2220", creditCardBrand: "VISA" } };
const comCartao = { forma: "cartao", cartao_bandeira: "VISA", cartao_final: "2220", automatica: true };
{
  const { n, c, primeira } = await vendaPaga("Cliente Contesta Depois");
  const primeiro = await dia(30);
  const segundo = await mes(primeiro, 1);
  await programar(n, {
    reserva: await reservar(n, "programar"),
    ...comCartao,
    cotacao_id: c,
    primeiro_vencimento: primeiro,
    pagamentos: [
      { id: "pay_q1", value: 248.05, dueDate: primeiro, status: "PENDING" },
      { id: "pay_q2", value: 248.05, dueDate: segundo, status: "PENDING" },
    ],
  });
  await avisar("PAYMENT_CONFIRMED", "pay_q1", noCartao);
  await avisar("PAYMENT_CONFIRMED", "pay_q2", noCartao);
  const r = await cancelar(n);
  const ateQ1 = await dia2(segundo, -1);
  const ateQ2 = await dia2(await mes(segundo, 1), -1);
  conferir("cancelada com dois meses pagos: vale até o fim do segundo", r.ok && r.rows[0].r.vale_ate === ateQ2, { r, ateQ2 });

  await avisar("PAYMENT_CHARGEBACK_REQUESTED", "pay_q2");
  const ev2 = await ultimo(n, "contestado");
  conferir(
    "contestado depois do cancelamento, o mês deixa de contar: vale até o fim do primeiro, e o histórico conta",
    (await valeAte(n)) === ateQ1 && ev2?.vale_ate === ateQ1,
    { vale_ate: await valeAte(n), ateQ1, ev2 },
  );
  await avisar("PAYMENT_CHARGEBACK_REQUESTED", "pay_q1");
  conferir("contestado também o primeiro mês: vale até a véspera do primeiro vencimento, pela adesão", (await valeAte(n)) === (await dia(29)), await valeAte(n));
  await avisar("PAYMENT_CHARGEBACK_REQUESTED", primeira);
  const evA = await ultimo(n, "contestado");
  conferir("contestada também a adesão: a proteção acaba hoje, sem voltar antes de hoje", (await valeAte(n)) === hoje && evA?.vale_ate === hoje, { vale_ate: await valeAte(n), evA });
  const repetido = await avisar("PAYMENT_CHARGEBACK_DISPUTE", primeira);
  conferir("o segundo aviso da mesma contestação não muda nada", repetido.resultado === "sem mudança" && (await valeAte(n)) === hoje, repetido);

  await avisar("PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "pay_q2");
  conferir("revertida a contestação do segundo mês, a proteção volta a valer até o fim dele", (await valeAte(n)) === ateQ2, await valeAte(n));
  await avisar("PAYMENT_AWAITING_CHARGEBACK_REVERSAL", primeira);
  conferir("a reversão da adesão, que cobre menos, não encurta", (await valeAte(n)) === ateQ2, await valeAte(n));
}
{
  // Devolvido depois do cancelamento (pelo painel do Asaas, por exemplo): o mês deixa de contar
  const { n, c } = await vendaPaga("Cliente Devolvido Depois");
  const primeiro = await dia(30);
  await programar(n, {
    reserva: await reservar(n, "programar"),
    cotacao_id: c,
    primeiro_vencimento: primeiro,
    pagamentos: [{ id: "pay_w1", value: 248.05, dueDate: primeiro, status: "PENDING" }],
  });
  await avisar("PAYMENT_RECEIVED", "pay_w1", { billingType: "PIX", value: 248.05 });
  await cancelar(n);
  conferir("(cancelada com o mês pago, vale até o fim dele)", (await valeAte(n)) === (await dia2(await mes(primeiro, 1), -1)));
  const devolvido = await avisar("PAYMENT_REFUNDED", "pay_w1");
  const ev = await ultimo(n, "estornado");
  conferir(
    "devolvido depois do cancelamento: vale até a véspera do primeiro vencimento, pela adesão, e o histórico conta",
    devolvido.resultado === "devolvida" && (await valeAte(n)) === (await dia(29)) && ev?.vale_ate === (await dia(29)),
    { devolvido, vale_ate: await valeAte(n), ev },
  );
}
{
  // A data que já passou não muda, e a contestação nunca estende a proteção
  const { n, c } = await vendaPaga("Cliente Contesta Tarde");
  const primeiro = await dia(30);
  await programar(n, {
    reserva: await reservar(n, "programar"),
    ...comCartao,
    cotacao_id: c,
    primeiro_vencimento: primeiro,
    pagamentos: [{ id: "pay_z1", value: 248.05, dueDate: primeiro, status: "PENDING" }],
  });
  await avisar("PAYMENT_CONFIRMED", "pay_z1", noCartao);
  await cancelar(n);
  // Como se o tempo tivesse passado: a proteção cancelada acabou há 5 dias
  const passado = await dia(-5);
  await db.query(`update public.assinaturas set vale_ate = $2 where negociacao_id = $1`, [n, passado]);
  await avisar("PAYMENT_CHARGEBACK_REQUESTED", "pay_z1");
  const ev = await ultimo(n, "contestado");
  conferir("contestada depois de a proteção acabar, a data que já passou fica como está", (await valeAte(n)) === passado && ev && ev.vale_ate === undefined, {
    vale_ate: await valeAte(n),
    ev,
  });
}
{
  // Cancelada com o dinheiro de volta, a proteção acabou no dia: a devolução que chega depois não muda nada
  const { n, primeira } = await vendaPaga("Cliente Arrependido");
  await programar(n, { reserva: await reservar(n, "programar"), primeiro_vencimento: await dia(30) });
  await cancelar(n, { reembolso_centavos: 54805 });
  await avisar("PAYMENT_REFUNDED", primeira);
  const ev = await ultimo(n, "estornado");
  conferir("com reembolso no cancelamento, a devolução depois não mexe na data", (await valeAte(n)) === hoje && ev && ev.vale_ate === undefined, { ev });
}
{
  // Com a proteção ativa, a contestação não grava data nenhuma: o caso de inadimplência é que cuida
  const { n, primeira } = await vendaPaga("Cliente Ativo Contesta");
  await programar(n, { reserva: await reservar(n, "programar"), primeiro_vencimento: await dia(30) });
  await avisar("PAYMENT_CHARGEBACK_REQUESTED", primeira);
  const ev = await ultimo(n, "contestado");
  conferir("com a proteção ativa, a contestação não grava até quando ela vale", (await valeAte(n)) === null && ev && ev.vale_ate === undefined, { ev });
}

// ------------------------------------------------------------ quem pode chamar
for (const [papel, funcao, pode] of [
  ["anon", "public.receber_aviso_do_asaas(jsonb)", false],
  ["authenticated", "public.receber_aviso_do_asaas(jsonb)", false],
  ["service_role", "public.receber_aviso_do_asaas(jsonb)", true],
  ["anon", "public.trocar_plano(jsonb)", false],
  ["authenticated", "public.trocar_plano(jsonb)", false],
  ["service_role", "public.trocar_plano(jsonb)", true],
  ["authenticated", "public.desfazer_troca(jsonb)", false],
  ["service_role", "public.desfazer_troca(jsonb)", true],
  ["authenticated", "public.cancelar_protecao(jsonb)", false],
  ["service_role", "public.cancelar_protecao(jsonb)", true],
  ["anon", "privado.sem_vencida_na_troca(public.assinaturas)", false],
  ["authenticated", "privado.sem_vencida_na_troca(public.assinaturas)", false],
  ["authenticated", "privado.caso_tem_pendencia(uuid)", false],
  ["anon", "privado.cobertura_paga(uuid, date)", false],
  ["authenticated", "privado.cobertura_paga(uuid, date)", false],
  ["anon", "privado.encurtar_cancelada(uuid)", false],
  ["authenticated", "privado.encurtar_cancelada(uuid)", false],
]) {
  const r = await um(`select has_function_privilege($1, $2, 'execute') as pode`, [papel, funcao]);
  conferir(`${papel} ${pode ? "chama" : "não chama"} ${funcao}`, r.pode === pode, r);
}

console.log(falhas ? `\n${falhas} conferência(s) falharam` : "\ntudo conferido");
process.exit(falhas ? 1 : 0);
