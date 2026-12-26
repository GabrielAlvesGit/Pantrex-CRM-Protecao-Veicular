// Teste de comportamento das funções do Pix, num Postgres na memória com todas as migrações.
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
    const r = await db.query(sql, params);
    return { ok: true, rows: r.rows };
  } catch (e) {
    return { ok: false, code: e.code, message: e.message };
  }
}
const um = async (sql, params) => (await db.query(sql, params)).rows[0];
const hoje = (await um("select (now() at time zone 'America/Sao_Paulo')::date::text as d")).d;
const dia = async (n) => (await um(`select ($1::date + $2::int)::text as d`, [hoje, n])).d;

// ------------------------------------------------------------ o cenário
await db.exec(`insert into public.bases (id, nome) values ('sp', 'São Paulo')`);
const vendedor = randomUUID();
const admin = randomUUID();
await db.query(`insert into auth.users (id, email) values ($1, 'v@x.example'), ($2, 'a@x.example')`, [vendedor, admin]);
await db.query(
  `insert into public.perfis (id, nome, email, whatsapp, papel, base_id) values
    ($1, 'Vera Vendedora', 'v@x.example', '11999990000', 'vendedor', 'sp'), ($2, 'Ana Admin', 'a@x.example', '11999990001', 'admin', 'sp')`,
  [vendedor, admin],
);
const vendas = await um(`select * from public.pipelines where nome = 'Vendas'`);
const etapa = async (id) => (await um(`select nome from public.etapas where id = $1`, [id])).nome;
const primeiraEtapa = (await um(`select id from public.etapas where pipeline_id = $1 order by ordem limit 1`, [vendas.id])).id;

async function negociacao(nome) {
  return (
    await um(
      `insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, cliente_nome, cliente_celular)
       values ($1, $2, $3, $4, '11988887777') returning id`,
      [vendedor, vendas.id, primeiraEtapa, nome],
    )
  ).id;
}
const etapaDa = async (n) => etapa((await um(`select etapa_id from public.negociacoes where id = $1`, [n])).etapa_id);

async function cotar(n, { chave = randomUUID(), valida = 10 } = {}) {
  const p = {
    token: randomUUID().replaceAll("-", ""),
    chave,
    negociacao_id: n,
    criado_por: vendedor,
    status: "ok",
    data: hoje,
    valida_ate: await dia(valida),
    mensalidade_centavos: 24805,
    retrato: {},
  };
  return tentar(`select * from public.gravar_cotacao($1::jsonb)`, [JSON.stringify(p)]);
}

let pixes = 0;
async function registrar(n, cotacao, { avancar = true } = {}) {
  const asaas_id = `pay_t${++pixes}`;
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
    link: null,
    autor: null,
    avancar,
  };
  const r = await tentar(`select public.registrar_pix($1::jsonb) as id`, [JSON.stringify(p)]);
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

// ------------------------------------------------------------ a cotação
{
  const n1 = await negociacao("Cliente Um");
  const n2 = await negociacao("Cliente Dois");
  const chave = randomUUID();
  const c1 = await cotar(n1, { chave });
  conferir("a cotação grava e leva a negociação à etapa de cotar", c1.ok && (await etapaDa(n1)) === (await etapa(vendas.etapa_ao_cotar)), c1);
  const repetida = await cotar(n1, { chave });
  conferir("a mesma chave na mesma negociação devolve a mesma cotação", repetida.ok && repetida.rows[0].id === c1.rows[0].id, repetida);
  const deOutra = await cotar(n2, { chave });
  conferir("a chave de outra negociação é recusada (22023)", !deOutra.ok && deOutra.code === "22023", deOutra);
  const semNegociacao = await cotar(randomUUID());
  conferir("cotação sem negociação é recusada", !semNegociacao.ok && semNegociacao.code === "P0002", semNegociacao);
}

// ------------------------------------------------------------ o Pix: as recusas sob a trava
{
  const n = await negociacao("Cliente Três");
  const c1 = (await cotar(n)).rows[0].id;
  const a = await registrar(n, c1);
  conferir("o Pix da cotação mais recente grava e leva à etapa do Pix", a.ok && (await etapaDa(n)) === (await etapa(vendas.etapa_ao_cobrar)), a);
  const c2 = (await cotar(n)).rows[0].id;
  const velho = await registrar(n, c1);
  conferir("o Pix de uma cotação que ficou antiga é recusado (PX002)", !velho.ok && velho.code === "PX002", velho);
  const segundo = await registrar(n, c2);
  conferir("com um Pix pendente, outro é recusado pelo índice (23505)", !segundo.ok && segundo.code === "23505", segundo);
  await db.query(`select public.cancelar_cobranca($1, $2)`, [a.asaas_id, vendedor]);
  conferir("cancelar tira o Pix de pendente", (await cobranca(a.asaas_id)).status === "cancelada");
  const terceiro = await registrar(n, c2);
  conferir("cancelado o anterior, o Pix da cotação nova grava", terceiro.ok, terceiro);
  const pago = await avisar("PAYMENT_RECEIVED", terceiro.asaas_id);
  conferir(
    "o Pix limpo fecha a venda: etapa de pago, mensalidade a programar",
    pago.resultado === "paga" && pago.programar === n && (await etapaDa(n)) === (await etapa(vendas.etapa_ao_pagar)),
    pago,
  );
  const depois = await registrar(n, c2);
  conferir("com a venda paga, nenhum Pix novo entra (PX001)", !depois.ok && depois.code === "PX001", depois);
  const cancelado = await avisar("PAYMENT_RECEIVED", a.asaas_id);
  const k = await cobranca(a.asaas_id);
  conferir("pago o Pix cancelado depois da venda: dobro, sem programar", cancelado.resultado === "paga, a conferir: dobro" && !cancelado.programar && k.conferir === "dobro", { cancelado, k });
  conferir("o histórico grava o motivo do dobro", (await ultimoPagamento(n)).conferir === "dobro");
}

// ------------------------------------------------------------ os motivos para conferir
{
  // antigo: o Pix gravado antes da cotação nova, pago depois dela
  const n = await negociacao("Cliente Antigo");
  const c1 = (await cotar(n)).rows[0].id;
  const p = await registrar(n, c1);
  await cotar(n);
  const etapaAntes = await etapaDa(n);
  const r = await avisar("PAYMENT_CONFIRMED", p.asaas_id);
  const k = await cobranca(p.asaas_id);
  conferir("pago o Pix de proposta antiga: a conferir, sem mexer na etapa", r.resultado === "paga, a conferir: antigo" && !r.programar && k.status === "paga" && k.conferir === "antigo" && (await etapaDa(n)) === etapaAntes, { r, k });
  const outra = await registrar(n, (await um(`select id from public.cotacoes where negociacao_id = $1 order by numero desc limit 1`, [n])).id);
  conferir("com um pagamento a conferir, nenhum Pix novo entra (PX001)", !outra.ok && outra.code === "PX001", outra);

  // o vendedor aceita
  const aceito = await tentar(`select public.aceitar_pagamento($1, $2) as r`, [k.id, vendedor]);
  const depois = await cobranca(p.asaas_id);
  conferir(
    "aceito: deixa de estar a conferir, vai para a etapa de pago e conta no histórico",
    aceito.ok && depois.conferir === null && (await etapaDa(n)) === (await etapa(vendas.etapa_ao_pagar)) && (await ultimoPagamento(n)).acao === "aceito",
    { aceito, depois },
  );
  const deNovo = await tentar(`select public.aceitar_pagamento($1, $2) as r`, [k.id, vendedor]);
  conferir("aceitar de novo é recusado (PX003)", !deNovo.ok && deNovo.code === "PX003", deNovo);
}
{
  // fora da validade: a proposta venceu ontem
  const n = await negociacao("Cliente Vencido");
  const c = (await cotar(n, { valida: -1 })).rows[0].id;
  const p = await registrar(n, c);
  const r = await avisar("PAYMENT_RECEIVED", p.asaas_id);
  conferir("pago depois da validade da proposta: a conferir", r.resultado === "paga, a conferir: fora_da_validade" && !r.programar, r);
}
{
  // cancelado: o Pix saiu do Asaas e o pagamento chegou mesmo assim
  const n = await negociacao("Cliente Cancelado");
  const c = (await cotar(n)).rows[0].id;
  const p = await registrar(n, c);
  await avisar("PAYMENT_DELETED", p.asaas_id);
  conferir("Pix pendente apagado no Asaas fica cancelado", (await cobranca(p.asaas_id)).status === "cancelada");
  const r = await avisar("PAYMENT_RECEIVED", p.asaas_id);
  conferir("pago o Pix cancelado, sem outro que tenha fechado a venda: a conferir", r.resultado === "paga, a conferir: cancelado", r);
}
{
  // dobro: o Pix vencido não saiu do Asaas e foi pago depois do novo
  const n = await negociacao("Cliente Dobro");
  const c = (await cotar(n)).rows[0].id;
  const p1 = await registrar(n, c);
  const venceu = await avisar("PAYMENT_OVERDUE", p1.asaas_id);
  conferir("o Pix da venda que vence sai do Asaas", venceu.resultado === "vencida" && JSON.stringify(venceu.apagar) === JSON.stringify([p1.asaas_id]), venceu);
  const apagado = await avisar("PAYMENT_DELETED", p1.asaas_id);
  conferir("apagado pelo servidor, continua vencido", apagado.resultado === "vencida, fora do Asaas" && (await cobranca(p1.asaas_id)).status === "vencida", apagado);
  const p2 = await registrar(n, c);
  const r2 = await avisar("PAYMENT_RECEIVED", p2.asaas_id);
  conferir("o Pix novo pago fecha a venda e manda apagar o vencido", r2.resultado === "paga" && r2.programar === n && JSON.stringify(r2.apagar) === JSON.stringify([p1.asaas_id]), r2);
  const eventosAntes = (await um(`select count(*)::int as n from public.negociacao_eventos where negociacao_id = $1 and tipo = 'etapa'`, [n])).n;
  const r1 = await avisar("PAYMENT_RECEIVED", p1.asaas_id);
  const eventosDepois = (await um(`select count(*)::int as n from public.negociacao_eventos where negociacao_id = $1 and tipo = 'etapa'`, [n])).n;
  conferir("o vencido pago depois: dobro, sem andar a etapa nem programar", r1.resultado === "paga, a conferir: dobro" && !r1.programar && eventosAntes === eventosDepois, { r1, eventosAntes, eventosDepois });
  const k1 = await cobranca(p1.asaas_id);
  const aceite = await tentar(`select public.aceitar_pagamento($1, $2) as r`, [k1.id, vendedor]);
  conferir("o pagamento em dobro não pode ser aceito (PX001)", !aceite.ok && aceite.code === "PX001", aceite);
  const repetido = await um(`select public.receber_aviso_do_asaas($1::jsonb) as r`, [
    JSON.stringify({ id: `evt_${avisos}`, event: "PAYMENT_RECEIVED", payment: { id: p1.asaas_id } }),
  ]);
  conferir("o mesmo aviso de novo é ignorado", repetido.r.resultado === "repetido", repetido.r);
}
{
  // vencido, mas a proposta ainda vale e é a mais recente: o preço vale, a venda fecha
  const n = await negociacao("Cliente Atrasado");
  const c = (await cotar(n)).rows[0].id;
  const p = await registrar(n, c);
  await avisar("PAYMENT_OVERDUE", p.asaas_id);
  const r = await avisar("PAYMENT_RECEIVED", p.asaas_id);
  conferir("pago com atraso, dentro da validade: fecha a venda", r.resultado === "paga" && r.programar === n && (await cobranca(p.asaas_id)).conferir === null, r);
}

// ------------------------------------------------------------ as mensalidades seguem iguais
{
  const n = await negociacao("Cliente Mensal");
  const c = (await cotar(n)).rows[0].id;
  const p = await registrar(n, c);
  await avisar("PAYMENT_RECEIVED", p.asaas_id);
  const programada = await um(`select public.registrar_assinatura($1::jsonb) as r`, [
    JSON.stringify({
      negociacao_id: n,
      asaas_id: "sub_t1",
      plano_nome: "Essencial",
      valor_centavos: 24805,
      primeiro_vencimento: await dia(30),
      pagamentos: [{ id: "pay_m1", value: 248.05, dueDate: await dia(30), status: "PENDING", invoiceUrl: null }],
    }),
  ]);
  conferir("a assinatura grava com a mensalidade que o Asaas já criou", programada.r === true && (await cobranca("pay_m1"))?.tipo === "mensalidade", programada);
  const nova = await avisar("PAYMENT_CREATED", "pay_m2", { subscription: "sub_t1", value: 248.05, dueDate: await dia(60) });
  conferir("a mensalidade nova entra pelo primeiro aviso dela", nova.resultado === "mensalidade nova" && (await cobranca("pay_m2"))?.tipo === "mensalidade", nova);
  const venceu = await avisar("PAYMENT_OVERDUE", "pay_m1");
  const caso = (await cobranca("pay_m1")).caso_id;
  conferir("a mensalidade vencida abre o caso na inadimplência", venceu.resultado === "vencida, caso aberto" && caso !== null, venceu);
  const pagou = await avisar("PAYMENT_RECEIVED", "pay_m1");
  conferir("paga a única vencida, o caso se resolve", pagou.resultado === "paga, caso resolvido", pagou);
}

// ------------------------------------------------------------ quem pode chamar
for (const papel of ["anon", "authenticated"]) {
  for (const chamada of [
    `select public.aceitar_pagamento(gen_random_uuid(), gen_random_uuid())`,
    `select public.registrar_pix('{}'::jsonb)`,
    `select public.receber_aviso_do_asaas('{}'::jsonb)`,
    `select public.cancelar_cobranca('pay_x', null)`,
    `select public.registrar_assinatura('{}'::jsonb)`,
  ]) {
    await db.exec(`set role ${papel}`);
    const r = await tentar(chamada);
    await db.exec(`reset role`);
    conferir(`${papel} não chama ${chamada.slice(7, chamada.indexOf("("))}`, !r.ok && r.code === "42501", r);
  }
}
await db.exec(`set role service_role`);
const doServidor = await tentar(`select public.aceitar_pagamento(gen_random_uuid(), gen_random_uuid())`);
await db.exec(`reset role`);
conferir("o servidor chama aceitar_pagamento (e ouve que a cobrança não existe)", !doServidor.ok && doServidor.code === "P0002", doServidor);
{
  // gravar_cotacao roda com a permissão de quem chama: a trava nova precisa caber no papel do servidor
  const n = await negociacao("Cliente Servidor");
  await db.exec(`set role service_role`);
  const r = await cotar(n);
  await db.exec(`reset role`);
  conferir("o servidor grava a cotação com a trava da negociação", r.ok, r);
}
{
  const n = await negociacao("Cliente Pendente");
  const p = await registrar(n, (await cotar(n)).rows[0].id);
  const coluna = await tentar(`update public.cobrancas set conferir = 'dobro' where asaas_id = $1 returning id`, [p.asaas_id]);
  conferir("a marca a conferir só cabe num Pix pago", !coluna.ok && coluna.code === "23514", coluna);
}

console.log(falhas ? `\n${falhas} conferência(s) falharam` : "\ntudo conferido");
process.exit(falhas ? 1 : 0);
