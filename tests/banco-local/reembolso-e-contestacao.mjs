// A revisão de segurança de 25/12 num Postgres na memória com todas as migrações: a reserva da
// venda no Asaas, a troca de plano pedida, o reembolso em até 7 dias e a contestação do cartão.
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
const autorDoUltimo = async (n) =>
  (await um(`select autor_id from public.negociacao_eventos where negociacao_id = $1 and tipo = 'pagamento' order by id desc limit 1`, [n])).autor_id;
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

// ------------------------------------------------------------ uma operação no Asaas por venda
{
  const { n, c } = await vendaPaga("Cliente Reserva");
  const r1 = await reservar(n, "programar");
  conferir("a venda livre é reservada", typeof r1 === "string" && r1.length === 36, r1);
  conferir("com a venda reservada, outra operação espera", (await reservar(n, "trocar")) === null);
  const errada = await programar(n, { reserva: randomUUID() });
  conferir("gravar com a reserva de outra operação é recusado (PX005)", !errada.ok && errada.code === "PX005", errada);
  conferir("a recusa não grava a mensalidade", !(await assinatura(n)));
  const certa = await programar(n, { reserva: r1 });
  conferir("com a reserva certa, a mensalidade é gravada", certa.r === true && !!(await assinatura(n)), certa);
  conferir("a reserva acaba na gravação", (await reservas(n)) === 0);
  const r2 = await reservar(n, "programar");
  const dobro = await programar(n, { reserva: r2 });
  conferir("a segunda programação não grava outra mensalidade", dobro.r === false, dobro);
  conferir("a reserva que não gravou também acaba", (await reservas(n)) === 0);
  await liberar(n, r2);
  const semReserva = await programar(n);
  conferir("o site publicado antes desta versão, sem reserva, segue como antes", semReserva.ok && semReserva.r === false, semReserva);

  const r3 = await reservar(n, "trocar");
  await db.query(`update privado.reservas_no_asaas set reservada_em = now() - interval '6 minutes' where negociacao_id = $1`, [n]);
  const r4 = await reservar(n, "cancelar");
  conferir("a reserva de mais de 5 minutos dá lugar à nova", typeof r4 === "string" && r4 !== r3, { r3, r4 });
  const perdida = await tentar(`select public.trocar_plano($1::jsonb)`, [
    JSON.stringify({ negociacao_id: n, cotacao_id: c, plano: "completo", plano_nome: "Completo", valor_centavos: 31990, reserva: r3 }),
  ]);
  conferir("quem perdeu a reserva não grava (PX005)", !perdida.ok && perdida.code === "PX005", perdida);
  await liberar(n, r3);
  conferir("liberar com a reserva de outro não solta a venda", (await reservas(n)) === 1);
  await liberar(n, r4);
  conferir("liberar deixa a venda livre", (await reservas(n)) === 0);
  const fantasma = await tentar(`select public.reservar_no_asaas($1, 'programar')`, [randomUUID()]);
  conferir("reservar uma venda que não existe é recusado", !fantasma.ok && fantasma.code === "P0002", fantasma);
  const operacao = await tentar(`select public.reservar_no_asaas($1, 'apagar')`, [n]);
  conferir("só as operações conhecidas reservam", !operacao.ok && operacao.code === "23514", operacao);
}

// ------------------------------------------------------------ RF50: a troca de plano pedida
let vendaTrocada;
{
  const { n, c } = await vendaPaga("Cliente Troca");
  const primeiro = await dia(30);
  const segundo = await mes(primeiro, 1);
  const p = await programar(n, {
    reserva: await reservar(n, "programar"),
    cotacao_id: c,
    primeiro_vencimento: primeiro,
    pagamentos: [
      { id: "pay_t0", value: 248.05, dueDate: primeiro, status: "PENDING" },
      { id: "pay_t1", value: 248.05, dueDate: segundo, status: "PENDING" },
    ],
  });
  const venceu = await avisar("PAYMENT_OVERDUE", "pay_t0");
  const caso = (await cobranca("pay_t0")).caso_id;
  conferir("a mensalidade vencida continua abrindo o caso na inadimplência", venceu.resultado === "vencida, caso aberto" && (await etapa(caso)).nome === "Vencida", venceu);

  const trocar = async (extra = {}) => {
    const reserva = await reservar(n, "trocar");
    const x = await tentar(`select public.trocar_plano($1::jsonb) as r`, [
      JSON.stringify({ negociacao_id: n, cotacao_id: c, plano: "completo", plano_nome: "Completo", valor_centavos: 31990, quem: "cliente", autor: null, reserva, ...extra }),
    ]);
    await liberar(n, reserva);
    return x.ok ? x.rows[0].r : x;
  };
  const desfazer = async (extra = {}) => {
    const reserva = await reservar(n, "desfazer");
    const x = await tentar(`select public.desfazer_troca($1::jsonb) as r`, [JSON.stringify({ negociacao_id: n, quem: "cliente", reserva, ...extra })]);
    await liberar(n, reserva);
    return x.ok ? x.rows[0].r : x;
  };

  // Com a vencida em aberto, a troca nova espera o pagamento dela (PX007, da migração seguinte)
  const espera = await trocar();
  conferir("com a vencida em aberto, a troca nova espera o pagamento dela (PX007)", espera.code === "PX007" && (await assinatura(n)).troca_plano === null, espera);
  const pagaVelha = await avisar("PAYMENT_RECEIVED", "pay_t0", { billingType: "PIX", value: 248.05 });
  conferir("paga a vencida no valor de hoje, o caso se resolve e o plano fica", pagaVelha.resultado === "paga, caso resolvido" && (await assinatura(n)).plano === "essencial", pagaVelha);

  const pedida = await trocar();
  let a = await assinatura(n);
  conferir("a troca fica pedida e vale o plano de hoje", pedida.resultado === "pedida" && a.plano === "essencial" && Number(a.valor_centavos) === 24805, { pedida, a });
  conferir(
    "guarda o plano pedido, o valor, a cotação e quem pediu",
    a.troca_plano === "completo" && a.troca_plano_nome === "Completo" && Number(a.troca_valor_centavos) === 31990 && a.troca_cotacao_id === c && a.troca_quem === "cliente" && a.troca_autor === null && a.troca_pedida_em !== null,
    a,
  );
  const t1 = await cobranca("pay_t1");
  conferir("só a mensalidade que espera pagamento sai com o valor novo", pedida.mudadas === 1 && Number(t1.valor_centavos) === 31990 && t1.plano_nome === "Completo" && Number((await cobranca("pay_t0")).valor_centavos) === 24805, { pedida, t1 });
  const ev = await ultimoPagamento(n);
  conferir("o histórico conta a troca pedida", ev.acao === "troca_pedida" && ev.de === "Essencial" && ev.plano === "Completo" && ev.valor === 31990 && ev.quem === "cliente", ev);
  conferir("pedir a mesma troca de novo não muda nada", (await trocar()).resultado === "igual");

  const outra = await trocar({ plano: "premium", plano_nome: "Premium", valor_centavos: 39990 });
  a = await assinatura(n);
  conferir(
    "um pedido novo substitui o anterior, sem empilhar",
    outra.resultado === "pedida" && a.troca_plano === "premium" && Number(a.troca_valor_centavos) === 39990 && a.plano === "essencial" && Number((await cobranca("pay_t1")).valor_centavos) === 39990,
    { outra, a },
  );
  const volta = await trocar({ plano: "essencial", plano_nome: "Essencial", valor_centavos: 24805 });
  a = await assinatura(n);
  const t1b = await cobranca("pay_t1");
  conferir("escolher o plano de hoje desiste da troca", volta.resultado === "desfeita" && a.troca_plano === null && a.troca_valor_centavos === null && a.troca_quem === null && a.troca_pedida_em === null, { volta, a });
  conferir("e a mensalidade volta ao valor do plano de hoje", Number(t1b.valor_centavos) === 24805 && t1b.plano_nome === "Essencial", t1b);
  conferir("o histórico conta a desistência", (await ultimoPagamento(n)).acao === "troca_desfeita");
  conferir("sem troca pedida, escolher o plano de hoje não muda nada", (await trocar({ plano: "essencial", plano_nome: "Essencial", valor_centavos: 24805 })).resultado === "igual");

  conferir("sem troca pedida, não há o que desfazer", (await desfazer()).resultado === "sem_troca");
  await trocar();
  const desfeita = await desfazer();
  conferir(
    "desfazer a troca pedida volta ao plano de hoje",
    desfeita.resultado === "desfeita" && (await assinatura(n)).troca_plano === null && Number((await cobranca("pay_t1")).valor_centavos) === 24805,
    desfeita,
  );
  const desfazerVencida = await tentar(`select public.desfazer_troca($1::jsonb)`, [JSON.stringify({ negociacao_id: n, quem: "cliente", reserva: randomUUID() })]);
  conferir("desfazer com a reserva de outro é recusado (PX005)", !desfazerVencida.ok && desfazerVencida.code === "PX005", desfazerVencida);

  const semAutor = await trocar({ quem: "equipe", autor: null });
  conferir("a equipe pede a troca com o nome de quem pediu", semAutor.code === "23514", semAutor);
  conferir("a recusa devolve a reserva", (await reservas(n)) === 0);
  const daEquipe = await trocar({ quem: "equipe", autor: vendedor });
  conferir("a troca pedida pela equipe leva o autor", daEquipe.resultado === "pedida" && (await assinatura(n)).troca_autor === vendedor && (await autorDoUltimo(n)) === vendedor, daEquipe);

  const criada = await avisar("PAYMENT_CREATED", "pay_t2", { subscription: p.asaas_id, value: 319.9, dueDate: await mes(primeiro, 2) });
  conferir("a mensalidade nova no valor da troca já é do plano pedido", criada.resultado === "mensalidade nova" && (await cobranca("pay_t2")).plano_nome === "Completo", criada);
  const pagaNova = await avisar("PAYMENT_RECEIVED", "pay_t1", { billingType: "PIX", value: 319.9 });
  a = await assinatura(n);
  conferir("paga a primeira no valor novo, o plano troca", pagaNova.resultado === "paga, plano trocado" && a.plano === "completo" && a.plano_nome === "Completo" && Number(a.valor_centavos) === 31990 && a.cotacao_id === c, { pagaNova, a });
  conferir("e a troca pedida sai", a.troca_plano === null && a.troca_valor_centavos === null && a.troca_autor === null, a);
  const trocado = await ultimoPagamento(n);
  conferir("o histórico conta a troca feita, e quem pediu", trocado.acao === "plano_trocado" && trocado.de === "Essencial" && trocado.plano === "Completo" && trocado.valor === 31990 && trocado.quem === "equipe", trocado);
  const outraPaga = await avisar("PAYMENT_RECEIVED", "pay_t2", { billingType: "PIX", value: 319.9 });
  conferir("a próxima mensalidade paga não troca de novo", outraPaga.resultado === "paga", outraPaga);
  vendaTrocada = n;
}
{
  const semVenda = await tentar(`select public.desfazer_troca($1::jsonb)`, [JSON.stringify({ negociacao_id: await negociacao("Sem Assinatura"), quem: "cliente" })]);
  conferir("sem mensalidade programada, não há troca a desfazer (P0002)", !semVenda.ok && semVenda.code === "P0002", semVenda);
}

// ------------------------------------------------------------ RF49: o reembolso em até 7 dias
let vendaDevolvida;
{
  const { n, c } = await vendaPaga("Cliente Arrependido");
  await programar(n, {
    reserva: await reservar(n, "programar"),
    cotacao_id: c,
    primeiro_vencimento: await dia(30),
    pagamentos: [{ id: "pay_a1", value: 248.05, dueDate: await dia(30), status: "PENDING" }],
  });
  await um(`select public.trocar_plano($1::jsonb) as r`, [
    JSON.stringify({ negociacao_id: n, cotacao_id: c, plano: "completo", plano_nome: "Completo", valor_centavos: 31990, quem: "cliente", reserva: await reservar(n, "trocar") }),
  ]);
  const r = await tentar(`select public.cancelar_protecao($1::jsonb) as r`, [
    JSON.stringify({ negociacao_id: n, quem: "cliente", autor: null, motivo: "preco", detalhe: "", reembolso_centavos: 54805, reserva: await reservar(n, "cancelar") }),
  ]);
  const a = await assinatura(n);
  conferir("com o pagamento devolvido, a proteção acaba hoje", r.ok && r.rows[0].r.vale_ate === hoje && Number(r.rows[0].r.reembolso_centavos) === 54805, r);
  conferir("guarda o reembolso e tira a troca pedida", Number(a.reembolso_centavos) === 54805 && a.troca_plano === null && a.troca_quem === null, a);
  conferir("a mensalidade em aberto sai", (await cobranca("pay_a1")).status === "cancelada");
  const ev = await ultimoPagamento(n);
  conferir("o histórico conta o reembolso", ev.acao === "cancelada" && ev.reembolso === 54805 && ev.vencimento === hoje, ev);
  conferir("a reserva do cancelamento acaba", (await reservas(n)) === 0);
  const desfazer = await tentar(`select public.desfazer_troca($1::jsonb)`, [JSON.stringify({ negociacao_id: n, quem: "cliente" })]);
  conferir("a proteção cancelada não tem troca a desfazer (PX004)", !desfazer.ok && desfazer.code === "PX004", desfazer);
  const primeira = (await um(`select asaas_id from public.cobrancas where negociacao_id = $1 and tipo = 'primeira'`, [n])).asaas_id;
  const negada = await avisar("PAYMENT_REFUND_DENIED", primeira);
  const evNegada = await ultimoPagamento(n);
  conferir(
    "a devolução negada entra no histórico, e o pagamento segue recebido",
    negada.resultado === "devolução negada" && evNegada.acao === "devolucao_negada" && evNegada.valor === 54805 && (await cobranca(primeira)).status === "paga",
    { negada, evNegada },
  );
  vendaDevolvida = n;
}
{
  const { n } = await vendaPaga("Cliente Zero");
  await programar(n, { primeiro_vencimento: await dia(30) });
  const r = await tentar(`select public.cancelar_protecao($1::jsonb) as r`, [
    JSON.stringify({ negociacao_id: n, quem: "cliente", motivo: "preco", reembolso_centavos: 0 }),
  ]);
  conferir("reembolso zero é como nenhum: vale até a véspera do vencimento", r.ok && r.rows[0].r.vale_ate === (await dia(29)) && r.rows[0].r.reembolso_centavos === null, r);
  const fora = await tentar(`update public.assinaturas set reembolso_centavos = 100 where negociacao_id = $1`, [vendaTrocada]);
  conferir("só há reembolso na proteção cancelada", !fora.ok && fora.code === "23514", fora);
}

// ------------------------------------------------------------ a contestação do cartão
let vendaContestada;
{
  const { n, c, primeira } = await vendaPaga("Cliente Contesta");
  const primeiro = await dia(30);
  const { asaas_id: sub } = await programar(n, {
    reserva: await reservar(n, "programar"),
    forma: "cartao",
    cotacao_id: c,
    cartao_bandeira: "VISA",
    cartao_final: "2220",
    automatica: true,
    primeiro_vencimento: primeiro,
    pagamentos: [
      { id: "pay_k1", value: 248.05, dueDate: primeiro, status: "PENDING" },
      { id: "pay_k2", value: 248.05, dueDate: await mes(primeiro, 1), status: "PENDING" },
      { id: "pay_k3", value: 248.05, dueDate: await mes(primeiro, 2), status: "PENDING" },
    ],
  });
  await avisar("PAYMENT_CONFIRMED", "pay_k1", { billingType: "CREDIT_CARD", value: 248.05, creditCard: { creditCardNumber: "2220", creditCardBrand: "VISA" } });

  const pendente = await avisar("PAYMENT_CHARGEBACK_REQUESTED", "pay_k2");
  conferir("a contestação de uma cobrança não paga não muda nada", pendente.resultado === "sem mudança" && (await cobranca("pay_k2")).contestada_em === null, pendente);
  const contestada = await avisar("PAYMENT_CHARGEBACK_REQUESTED", "pay_k1");
  const k1 = await cobranca("pay_k1");
  const caso = k1.caso_id;
  conferir("a contestação do cartão abre o caso na inadimplência", contestada.resultado === "contestada, caso aberto" && caso !== null && (await etapa(caso)).nome === "Vencida", { contestada, k1 });
  conferir("o pagamento contestado continua pago, marcado", k1.status === "paga" && k1.contestada_em !== null, k1);
  const ev = await ultimoPagamento(n);
  conferir("o histórico da venda conta a contestação, com o cartão", ev.acao === "contestado" && ev.tipo === "mensalidade" && ev.final === "2220" && ev.cartao === "VISA", ev);
  const aberto = await ultimoPagamento(caso);
  conferir("o caso conta que abriu por contestação", aberto.acao === "aberto" && aberto.motivo === "contestado" && aberto.tipo === "mensalidade", aberto);
  conferir("a disputa da mesma contestação não repete nada", (await avisar("PAYMENT_CHARGEBACK_DISPUTE", "pay_k1")).resultado === "sem mudança");

  const venceu = await avisar("PAYMENT_OVERDUE", "pay_k2");
  conferir("a vencida entra no caso aberto", venceu.resultado === "vencida, no caso aberto" && (await cobranca("pay_k2")).caso_id === caso, venceu);
  const pagou = await avisar("PAYMENT_RECEIVED", "pay_k2", { billingType: "PIX", value: 248.05 });
  conferir("paga a vencida, o caso segue aberto pela contestação", pagou.resultado === "paga" && (await etapa(caso)).nome === "Vencida", pagou);

  const revertida = await avisar("PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "pay_k1");
  conferir(
    "revertida a contestação, o caso se resolve",
    revertida.resultado === "contestação revertida, caso resolvido" && (await cobranca("pay_k1")).contestada_em === null && (await etapa(caso)).nome === "Regularizada",
    revertida,
  );
  conferir("o histórico conta a reversão", (await ultimoPagamento(n)).acao === "contestacao_revertida");
  conferir("a reversão repetida não muda nada", (await avisar("PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "pay_k1")).resultado === "sem mudança");

  await avisar("PAYMENT_CONFIRMED", "pay_k3", { billingType: "CREDIT_CARD", value: 248.05 });
  const deNovo = await avisar("PAYMENT_CHARGEBACK_REQUESTED", "pay_k3");
  const caso2 = (await cobranca("pay_k3")).caso_id;
  conferir("com o caso anterior resolvido, a nova contestação abre outro", deNovo.resultado === "contestada, caso aberto" && caso2 !== null && caso2 !== caso, deNovo);
  const daAdesao = await avisar("PAYMENT_CHARGEBACK_REQUESTED", primeira);
  conferir("a contestação da adesão entra no caso aberto", daAdesao.resultado === "contestada, no caso aberto" && (await cobranca(primeira)).caso_id === caso2, daAdesao);
  conferir("e o caso conta a contestação", (await ultimoPagamento(caso2)).acao === "contestado");
  const perdeu = await avisar("PAYMENT_REFUNDED", "pay_k3");
  const k3 = await cobranca("pay_k3");
  conferir("perdida a contestação, o pagamento fica devolvido e marcado", perdeu.resultado === "devolvida" && k3.status === "estornada" && k3.contestada_em !== null, { perdeu, k3 });
  await avisar("PAYMENT_AWAITING_CHARGEBACK_REVERSAL", primeira);
  const k4 = await avisar("PAYMENT_CREATED", "pay_k4", { subscription: sub, value: 248.05, dueDate: await mes(primeiro, 3) });
  await avisar("PAYMENT_OVERDUE", "pay_k4");
  const pagouK4 = await avisar("PAYMENT_RECEIVED", "pay_k4", { billingType: "PIX", value: 248.05 });
  conferir(
    "com a contestação perdida, o caso só sai pela mão da equipe",
    k4.resultado === "mensalidade nova" && pagouK4.resultado === "paga" && (await etapa(caso2)).tipo === "aberta",
    { k4, pagouK4, etapa: await etapa(caso2) },
  );
  vendaContestada = n;
}
{
  const n = await negociacao("Cliente Pendente");
  const k = await registrar(n, await cotar(n));
  const r = await tentar(`update public.cobrancas set contestada_em = now() where asaas_id = $1`, [k.asaas_id]);
  conferir("só o pagamento recebido pode ser contestado", !r.ok && r.code === "23514", r);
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
  const devolvida = pedidos.find((p) => p.id === vendaDevolvida);
  conferir("a área do cliente mostra o reembolso", Number(devolvida?.assinatura?.reembolso_centavos) === 54805, devolvida?.assinatura);
  const trocada = pedidos.find((p) => p.id === vendaTrocada);
  conferir("e o plano trocado, sem troca pedida", trocada?.assinatura?.plano === "completo" && trocada.assinatura.troca_plano === null && "troca_valor_centavos" in trocada.assinatura, trocada?.assinatura);
  const contestada = pedidos.find((p) => p.id === vendaContestada);
  conferir("e o pagamento contestado", contestada?.cobrancas.some((b) => b.status === "estornada" && b.contestada_em), contestada?.cobrancas);
}

// ------------------------------------------------------------ quem pode chamar
for (const papel of ["anon", "authenticated"]) {
  for (const chamada of [
    `select public.reservar_no_asaas(gen_random_uuid(), 'programar')`,
    `select public.liberar_no_asaas(gen_random_uuid(), gen_random_uuid())`,
    `select public.desfazer_troca('{}'::jsonb)`,
    `select * from privado.reservas_no_asaas`,
    `select privado.usar_reserva(gen_random_uuid(), gen_random_uuid())`,
    `select privado.caso_tem_pendencia(gen_random_uuid())`,
  ]) {
    await db.exec(`set role ${papel}`);
    const r = await tentar(chamada);
    await db.exec(`reset role`);
    conferir(`${papel} não chega a ${chamada.slice(7, 60)}`, !r.ok && r.code === "42501", r);
  }
}
{
  await db.exec(`set role service_role`);
  const n = vendaTrocada;
  const r = await tentar(`select public.reservar_no_asaas($1, 'trocar') as r`, [n]);
  const l = r.ok ? await tentar(`select public.liberar_no_asaas($1, $2)`, [n, r.rows[0].r]) : r;
  await db.exec(`reset role`);
  conferir("o servidor reserva e libera a venda", r.ok && typeof r.rows[0].r === "string" && l.ok && (await reservas(n)) === 0, { r, l });
}

console.log(falhas ? `\n${falhas} conferência(s) falharam` : "\ntudo conferido");
process.exit(falhas ? 1 : 0);
