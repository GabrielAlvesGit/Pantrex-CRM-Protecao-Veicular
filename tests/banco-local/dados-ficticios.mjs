// RQ05 no banco: a migration de 27/12 troca por dados fictícios os pedidos de teste feitos com dados
// reais, as conversas paradas com o mesmo celular e as contas desses pedidos, sem apagar nada e sem
// tocar no resto. Aqui os dados "reais" são inventados. Nada aqui fala com o banco publicado.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { montarBanco } from "./banco.mjs";

const MIGRATION = "20261227113000_pedidos_de_teste_com_dados_ficticios.sql";
const { db, aplicadas } = await montarBanco({ ate: "20261226200000_meus_dados.sql" });
let falhas = 0;
const conferir = (nome, ok, visto) => {
  if (!ok) falhas++;
  console.log(`${ok ? "ok  " : "FALHOU"} ${nome}${ok ? "" : `\n       visto: ${JSON.stringify(visto)}`}`);
};
const um = async (sql, params) => (await db.query(sql, params)).rows[0];
const todas = async (sql, params) => (await db.query(sql, params)).rows;
conferir("o banco sobe sem a migration nova", !aplicadas.includes(MIGRATION), aplicadas.at(-1));

// ------------------------------------------------------------ o cenário
await db.exec(`insert into public.bases (id, nome) values ('sp', 'São Paulo')`);
const vendedor = randomUUID();
await db.query(`insert into auth.users (id, email) values ($1, 'v@x.example')`, [vendedor]);
await db.query(
  `insert into public.perfis (id, nome, email, whatsapp, papel, base_id) values ($1, 'Vera Vendedora', 'v@x.example', '11999990000', 'vendedor', 'sp')`,
  [vendedor],
);
const vendas = await um(`select * from public.pipelines where nome = 'Vendas'`);
const etapa = (await um(`select id from public.etapas where pipeline_id = $1 order by ordem limit 1`, [vendas.id])).id;

const REAL = "11977776666";
// As contas: a do pedido 19 tem o e-mail real, embora o pedido já seja fictício; a 24 e a 30 têm o do pedido
const contas = { 19: randomUUID(), 24: randomUUID(), 30: randomUUID(), outra: randomUUID() };
const emailDaConta = { 19: "pessoa@real.test", 24: "pessoa24@real.test", 30: "pessoa30@real.test", outra: "bia@cliente.example" };
for (const [qual, id] of Object.entries(contas)) {
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
     values ($1, $2, '{"tipo":"cliente"}', jsonb_build_object('nome', $3::text, 'celular', $4::text, 'email_verified', true))`,
    [id, emailDaConta[qual], qual === "outra" ? "Bia Rocha" : "Pessoa Real", qual === "outra" ? "11900000777" : REAL],
  );
  await db.query(
    `insert into auth.identities (user_id, provider, identity_data)
     values ($1, 'email', jsonb_build_object('sub', $3::text, 'email', $2::text, 'email_verified', true, 'phone_verified', false))`,
    [id, emailDaConta[qual], id],
  );
}

// Os pedidos 1 a 30, na ordem: o número sai da identidade da tabela
const reais = { 24: "pessoa24@real.test", 25: "pessoa25@real.test", 27: "pessoa27@real.test", 30: "pessoa30@real.test" };
const ids = {};
for (let n = 1; n <= 30; n++) {
  const [nome, celular, email] = reais[n]
    ? ["Pessoa Real", REAL, reais[n]]
    : n === 26
      ? ["Pessoa Real", REAL, "pessoa26@real.test"] // fora da lista: fica como está
      : [`Cliente Exemplo ${n}`, `119000000${String(n).padStart(2, "0")}`, `cliente${n}@example.com`];
  const conta = contas[n] ?? null;
  ids[n] = (
    await um(
      `insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, cliente_nome, cliente_celular, cliente_email, conta_id)
       values ($1, $2, $3, $4, $5, $6, $7) returning id, numero`,
      [vendedor, vendas.id, etapa, nome, celular, email, conta],
    )
  );
}
conferir("os pedidos ganham os números 1 a 30", ids[30].numero == 30 && ids[24].numero == 24, ids[30]);

const formulario = (await um(`select id from public.formularios order by criado_em limit 1`)).id;
const conversa = async (etapaDaConversa, nome, celular, negociacao = null, quando = "now()") =>
  (
    await um(
      `insert into public.conversas (formulario_id, etapa, consentiu_em, cliente_nome, cliente_celular, negociacao_id, iniciada_em)
       values ($1, $2, now(), $3, $4, $5, ${quando}) returning id`,
      [formulario, etapaDaConversa, nome, celular, negociacao],
    )
  ).id;
const parada1 = await conversa("email", "Pessoa Real", REAL, null, "now() - interval '2 hours'");
const parada2 = await conversa("senha", "Pessoa Rea", REAL, null, "now() - interval '1 hour'");
const outraParada = await conversa("celular", "Outra Pessoa", "11900000999");
const enviada = await conversa("enviou", null, null, ids[24].id);

const contar = async () =>
  um(`select (select count(*) from public.negociacoes) as negociacoes, (select count(*) from public.conversas) as conversas,
             (select count(*) from auth.users) as contas, (select count(*) from auth.identities) as identidades,
             (select count(*) from public.negociacao_eventos) as eventos`);
const antes = await contar();
const foto = async () =>
  JSON.stringify(
    await todas(`select 'n' as t, numero::text as k, cliente_nome as a, cliente_email as b, cliente_celular as c from public.negociacoes
                 union all select 'c', id::text, cliente_nome, etapa, cliente_celular from public.conversas
                 union all select 'u', id::text, email, raw_user_meta_data::text, null from auth.users
                 union all select 'i', user_id::text, identity_data::text, provider, null from auth.identities
                 order by 1, 2`),
  );

// ------------------------------------------------------------ a migration
const sql = readFileSync(fileURLToPath(new URL(`../../supabase/migrations/${MIGRATION}`, import.meta.url)), "utf8");
await db.exec(sql);

const pedido = (n) => um(`select cliente_nome, cliente_email, cliente_celular, conta_id from public.negociacoes where numero = $1`, [n]);
{
  const trocados = await Promise.all([24, 25, 27, 30].map(pedido));
  conferir(
    "os pedidos 24, 25, 27 e 30 ficam com nome, e-mail e celular fictícios",
    trocados.every((p) => p.cliente_nome !== "Pessoa Real" && p.cliente_email.endsWith("@example.com") && p.cliente_celular.startsWith("1190000")),
    trocados,
  );
  conferir("cada um com uma pessoa e um celular diferentes", new Set(trocados.map((p) => p.cliente_celular)).size === 4 && new Set(trocados.map((p) => p.cliente_nome)).size === 4, trocados);
  conferir("o pedido 24 é o Rafael", JSON.stringify(trocados[0]).includes("Rafael Moreira Lima") && trocados[0].cliente_celular === "11900000124", trocados[0]);
  const [p26, p19, p1] = [await pedido(26), await pedido(19), await pedido(1)];
  conferir("o pedido fora da lista fica como está, mesmo com o mesmo celular", p26.cliente_nome === "Pessoa Real" && p26.cliente_celular === REAL, p26);
  conferir("o pedido 19, que já era fictício, também", p19.cliente_nome === "Cliente Exemplo 19" && p19.cliente_email === "cliente19@example.com", p19);
  conferir("e os outros pedidos de exemplo", p1.cliente_nome === "Cliente Exemplo 1", p1);
}

{
  const c = async (id) => um(`select cliente_nome, cliente_celular, etapa from public.conversas where id = $1`, [id]);
  const [a, b, outra, env] = [await c(parada1), await c(parada2), await c(outraParada), await c(enviada)];
  conferir("as duas conversas paradas com o celular real ficam fictícias", a.cliente_nome === "André Santos Pereira" && a.cliente_celular === "11900000301" && b.cliente_nome === "Camila Ribeiro Costa" && b.cliente_celular === "11900000302", { a, b });
  conferir("e continuam na etapa em que pararam", a.etapa === "email" && b.etapa === "senha", { a, b });
  conferir("a conversa parada de outra pessoa fica como está", outra.cliente_nome === "Outra Pessoa" && outra.cliente_celular === "11900000999", outra);
  conferir("a conversa que virou pedido segue sem dados", env.cliente_nome === null && env.cliente_celular === null, env);
}

{
  const conta = (id) => um(`select email, raw_user_meta_data as m from auth.users where id = $1`, [id]);
  const identidade = (id) => um(`select identity_data as d from auth.identities where user_id = $1`, [id]);
  for (const n of [19, 24, 30]) {
    const [p, u, i] = [await pedido(n), await conta(contas[n]), await identidade(contas[n])];
    conferir(
      `a conta do pedido ${n} fica com o e-mail, o nome e o celular do pedido`,
      u.email === p.cliente_email && u.m.nome === p.cliente_nome && u.m.celular === p.cliente_celular && u.m.email_verified === true,
      { u, p },
    );
    conferir(`e a identidade dela também`, i.d.email === p.cliente_email && i.d.sub === contas[n] && i.d.email_verified === true, i);
  }
  const outra = await conta(contas.outra);
  conferir("a conta de outro cliente fica como está", outra.email === "bia@cliente.example" && outra.m.nome === "Bia Rocha", outra);
}

{
  const depois = await contar();
  conferir("nada é apagado nem criado, e o histórico não ganha evento", JSON.stringify(depois) === JSON.stringify(antes), { antes, depois });
  const primeira = await foto();
  await db.exec(sql);
  conferir("rodar de novo não muda nada", (await foto()) === primeira);
}

console.log(falhas ? `\n${falhas} conferência(s) falharam` : "\ntudo conferido");
process.exit(falhas ? 1 : 0);
