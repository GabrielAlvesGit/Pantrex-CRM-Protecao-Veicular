// RF57 no banco: a trava de cada cobrança no cartão. Uma tentativa de cada vez na operadora, separada
// da reserva da venda, que o aviso de pago usa para programar a mensalidade. Nada aqui fala com o banco
// publicado.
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

// ------------------------------------------------------------ o cenário
await db.exec(`insert into public.bases (id, nome) values ('sp', 'São Paulo')`);
const vendedor = randomUUID();
await db.query(`insert into auth.users (id, email) values ($1, 'v@x.example')`, [vendedor]);
await db.query(
  `insert into public.perfis (id, nome, email, whatsapp, papel, base_id) values ($1, 'Vera Vendedora', 'v@x.example', '11999990000', 'vendedor', 'sp')`,
  [vendedor],
);
const vendas = await um(`select * from public.pipelines where nome = 'Vendas'`);
const primeiraEtapa = (await um(`select id from public.etapas where pipeline_id = $1 order by ordem limit 1`, [vendas.id])).id;
const n = (
  await um(
    `insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, cliente_nome, cliente_celular)
     values ($1, $2, $3, 'Cliente Cartão', '11988887777') returning id`,
    [vendedor, vendas.id, primeiraEtapa],
  )
).id;
const cot = await um(
  `insert into public.cotacoes (token, chave, negociacao_id, criado_por, status, data, valida_ate, mensalidade_centavos, retrato)
   values ('tokenDoCartaoComMaisDeVinteEDoisCaracteres', gen_random_uuid(), $1, $2, 'ok', current_date, current_date + 10, 24805, '{}') returning id`,
  [n, vendedor],
);
const [c1, c2] = (
  await db.query(
    `insert into public.cobrancas (negociacao_id, tipo, cotacao_id, plano, plano_nome, mensalidade_centavos, asaas_id, valor_centavos, vencimento, status, forma)
     values ($1, 'primeira', $2, 'essencial', 'Essencial', 24805, 'pay_cartao1', 29805, current_date + 2, 'pendente', 'cartao'),
            ($1, 'primeira', $2, 'essencial', 'Essencial', 24805, 'pay_cartao2', 29805, current_date + 2, 'cancelada', 'cartao')
     returning id`,
    [n, cot.id],
  )
).rows.map((r) => r.id);

const reservar = async (c) => (await um(`select public.reservar_pagamento_no_cartao($1) as r`, [c])).r;
const liberar = (c, reserva) => db.query(`select public.liberar_pagamento_no_cartao($1, $2)`, [c, reserva]);
const travas = async (c) => (await um(`select count(*)::int as n from privado.pagamentos_no_cartao where cobranca_id = $1`, [c])).n;

// ------------------------------------------------------------ uma tentativa de cada vez
{
  const r1 = await reservar(c1);
  conferir("a cobrança livre é reservada para o cartão", typeof r1 === "string" && r1.length === 36, r1);
  conferir("com a cobrança reservada, a outra tentativa espera", (await reservar(c1)) === null);
  const r2 = await reservar(c2);
  conferir("a trava é de cada cobrança: outra cobrança do mesmo pedido segue livre", typeof r2 === "string" && r2 !== r1, { r1, r2 });
  const venda = await um(`select public.reservar_no_asaas($1, 'programar') as r`, [n]);
  conferir("a venda segue livre para programar a mensalidade durante o pagamento", typeof venda.r === "string", venda);
  await db.query(`select public.liberar_no_asaas($1, $2)`, [n, venda.r]);

  await liberar(c1, randomUUID());
  conferir("liberar com a reserva de outro não solta a cobrança", (await travas(c1)) === 1);
  await liberar(c1, r1);
  conferir("liberar deixa a cobrança livre", (await travas(c1)) === 0);
  await liberar(c1, r1);
  conferir("liberar de novo não faz mal", (await travas(c1)) === 0);

  const r3 = await reservar(c1);
  await db.query(`update privado.pagamentos_no_cartao set reservada_em = now() - interval '3 minutes' where cobranca_id = $1`, [c1]);
  const r4 = await reservar(c1);
  conferir("a reserva de mais de 2 minutos dá lugar à nova", typeof r4 === "string" && r4 !== r3, { r3, r4 });
  await db.query(`update privado.pagamentos_no_cartao set reservada_em = now() - interval '90 seconds' where cobranca_id = $1`, [c1]);
  conferir("antes dos 2 minutos, a reserva segue valendo", (await reservar(c1)) === null);
  await liberar(c1, r4);
  await liberar(c2, r2);

  const fantasma = await tentar(`select public.reservar_pagamento_no_cartao($1)`, [randomUUID()]);
  conferir("reservar uma cobrança que não existe é recusado", !fantasma.ok && fantasma.code === "P0002", fantasma);

  const r5 = await reservar(c2);
  await db.query(`delete from public.cobrancas where id = $1`, [c2]);
  conferir("a trava sai junto com a cobrança", (await travas(c2)) === 0, r5);
}

// ------------------------------------------------------------ quem pode chamar
for (const papel of ["anon", "authenticated"]) {
  for (const chamada of [
    `select public.reservar_pagamento_no_cartao(gen_random_uuid())`,
    `select public.liberar_pagamento_no_cartao(gen_random_uuid(), gen_random_uuid())`,
    `select * from privado.pagamentos_no_cartao`,
  ]) {
    await db.exec(`set role ${papel}`);
    const r = await tentar(chamada);
    await db.exec(`reset role`);
    conferir(`${papel} não chega a ${chamada.slice(7, 60)}`, !r.ok && r.code === "42501", r);
  }
}
{
  await db.exec(`set role service_role`);
  const r = await tentar(`select public.reservar_pagamento_no_cartao($1) as r`, [c1]);
  const l = r.ok ? await tentar(`select public.liberar_pagamento_no_cartao($1, $2)`, [c1, r.rows[0].r]) : r;
  await db.exec(`reset role`);
  conferir("o servidor reserva e libera a cobrança", r.ok && typeof r.rows[0].r === "string" && l.ok && (await travas(c1)) === 0, { r, l });
}

console.log(falhas ? `\n${falhas} conferência(s) falharam` : "\ntudo conferido");
process.exit(falhas ? 1 : 0);
