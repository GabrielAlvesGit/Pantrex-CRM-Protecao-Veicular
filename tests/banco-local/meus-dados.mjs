// RF58 no banco: o cliente muda o nome, o celular, o e-mail e a senha pela área dele, e a mudança chega
// aos pedidos da conta e ao histórico de cada um. Nada aqui fala com o banco publicado.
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
const [vendedor, cliente, outro] = [randomUUID(), randomUUID(), randomUUID()];
await db.query(
  `insert into auth.users (id, email, raw_app_meta_data) values
    ($1, 'v@x.example', '{}'), ($2, 'ana@cliente.example', '{"tipo":"cliente"}'), ($3, 'bia@cliente.example', '{"tipo":"cliente"}')`,
  [vendedor, cliente, outro],
);
await db.query(
  `insert into public.perfis (id, nome, email, whatsapp, papel, base_id) values ($1, 'Vera Vendedora', 'v@x.example', '11999990000', 'vendedor', 'sp')`,
  [vendedor],
);
const vendas = await um(`select * from public.pipelines where nome = 'Vendas'`);
const primeiraEtapa = (await um(`select id from public.etapas where pipeline_id = $1 order by ordem limit 1`, [vendas.id])).id;
async function pedido(conta, nome, email, asaas = null) {
  return (
    await um(
      `insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, cliente_nome, cliente_celular, cliente_email, conta_id, asaas_cliente)
       values ($1, $2, $3, $4, '11988887777', $5, $6, $7) returning id`,
      [vendedor, vendas.id, primeiraEtapa, nome, email, conta, asaas],
    )
  ).id;
}
const p1 = await pedido(cliente, "Ana Lima", "ana@cliente.example", "cus_ana1");
const p2 = await pedido(cliente, "Ana Lima", null);
const daOutra = await pedido(outro, "Bia Rocha", "bia@cliente.example", "cus_bia");
// Um pedido sem conta com o mesmo e-mail: não é da conta, e fica como está
const semConta = await pedido(null, "Ana Lima", "ana@cliente.example");
const formulario = (await um(`select id from public.formularios order by criado_em limit 1`)).id;
await db.query(
  `insert into public.conversas (formulario_id, etapa, consentiu_em, cliente_nome, cliente_celular, negociacao_id)
   values ($1, 'enviou', now(), 'Ana Lima', '11988887777', $2)`,
  [formulario, p1],
);

const atualizar = (p) => tentar(`select public.atualizar_dados_do_cliente($1::jsonb) as r`, [JSON.stringify(p)]);
const negociacao = (id) => um(`select cliente_nome, cliente_celular, cliente_email from public.negociacoes where id = $1`, [id]);
const eventos = async (id) =>
  (await db.query(`select tipo, detalhe, autor_id from public.negociacao_eventos where negociacao_id = $1 and tipo in ('editada', 'conta') order by criado_em`, [id])).rows;

// ------------------------------------------------------------ o nome e o celular
{
  const r = await atualizar({ conta: cliente, nome: "Ana Souza Lima", celular: "11912345678" });
  conferir("o nome e o celular mudam nos pedidos da conta", r.ok && r.rows[0].r.pedidos === 2, r);
  conferir("e devolve os clientes do Asaas desses pedidos", JSON.stringify(r.rows[0]?.r.clientes_no_asaas) === JSON.stringify(["cus_ana1"]), r.rows[0]?.r);
  const [n1, n2] = [await negociacao(p1), await negociacao(p2)];
  conferir("os dois pedidos ficam com os dados novos", n1.cliente_nome === "Ana Souza Lima" && n2.cliente_celular === "11912345678", { n1, n2 });
  conferir("o e-mail, que não veio, fica como estava", n1.cliente_email === "ana@cliente.example" && n2.cliente_email === null, { n1, n2 });
  const e1 = await eventos(p1);
  const d = JSON.parse(e1.at(-1)?.detalhe ?? "{}");
  conferir(
    "o histórico conta o que mudou, de quê para quê, e que foi o cliente",
    e1.length === 1 && e1[0].tipo === "editada" && e1[0].autor_id === null && d.quem === "cliente" && d.acao === "dados" &&
      d.de.nome === "Ana Lima" && d.para.nome === "Ana Souza Lima" && d.de.celular === "11988887777" && d.para.celular === "11912345678" && !("email" in d.para),
    e1,
  );
  const conversa = await um(`select cliente_nome, cliente_celular from public.conversas where negociacao_id = $1`, [p1]);
  conferir("a conversa do site que trouxe o pedido mostra os dados novos", conversa.cliente_nome === "Ana Souza Lima" && conversa.cliente_celular === "11912345678", conversa);
  const bia = await negociacao(daOutra);
  conferir("o pedido de outra conta não muda", bia.cliente_nome === "Bia Rocha" && bia.cliente_celular === "11988887777", bia);
  const solto = await negociacao(semConta);
  conferir("nem o pedido sem conta com o mesmo e-mail", solto.cliente_nome === "Ana Lima", solto);
  conferir("e nenhum dos dois ganha evento", (await eventos(daOutra)).length === 0 && (await eventos(semConta)).length === 0);

  const de_novo = await atualizar({ conta: cliente, nome: "Ana Souza Lima", celular: "11912345678" });
  conferir("chamar de novo com os mesmos dados não muda nada", de_novo.ok && de_novo.rows[0].r.pedidos === 0, de_novo);
  conferir("e não escreve outro evento", (await eventos(p1)).length === 1);

  // O consultor mudou o nome de um pedido: só ele volta ao nome da conta, com o próprio evento
  await db.query(`update public.negociacoes set cliente_nome = 'Ana S. Lima' where id = $1`, [p2]);
  const um_so = await atualizar({ conta: cliente, nome: "Ana Souza Lima" });
  conferir("só o pedido diferente muda", um_so.rows[0]?.r.pedidos === 1 && (await eventos(p2)).length === 2 && (await eventos(p1)).length === 1, um_so);
  const so_nome = JSON.parse((await eventos(p2)).at(-1).detalhe);
  conferir("e o evento traz só o nome", Object.keys(so_nome.para).join() === "nome" && so_nome.de.nome === "Ana S. Lima", so_nome);
}

// ------------------------------------------------------------ o e-mail
{
  const r = await atualizar({ conta: cliente, email: "  Ana.Nova@Cliente.Example " });
  conferir("o e-mail novo vai aos pedidos, em minúsculas", r.ok && r.rows[0].r.pedidos === 2, r);
  const [n1, n2] = [await negociacao(p1), await negociacao(p2)];
  conferir("inclusive ao pedido que não tinha e-mail", n1.cliente_email === "ana.nova@cliente.example" && n2.cliente_email === "ana.nova@cliente.example", { n1, n2 });
  const d = JSON.parse((await eventos(p2)).at(-1).detalhe);
  conferir("o histórico mostra o e-mail de antes, mesmo vazio", d.de.email === null && d.para.email === "ana.nova@cliente.example" && !("nome" in d.para), d);
  conferir("o pedido sem conta segue com o e-mail de antes", (await negociacao(semConta)).cliente_email === "ana@cliente.example");
}

// ------------------------------------------------------------ o que o banco recusa
{
  for (const [nome, p] of [
    ["sem nada para mudar", { conta: cliente }],
    ["o celular fora da regra", { conta: cliente, celular: "1199" }],
    ["o nome curto demais", { conta: cliente, nome: "A" }],
    ["o e-mail sem domínio", { conta: cliente, email: "ana@" }],
    ["a conta sem o formato de id", { conta: "123", nome: "Ana Lima" }],
  ]) {
    const r = await atualizar(p);
    conferir(`recusa ${nome} (22023)`, !r.ok && r.code === "22023", r);
  }
  const equipe = await atualizar({ conta: vendedor, nome: "Vera Nova" });
  conferir("recusa uma conta da equipe (P0002)", !equipe.ok && equipe.code === "P0002", equipe);
  const fantasma = await atualizar({ conta: randomUUID(), nome: "Ninguém Mais" });
  conferir("recusa uma conta que não existe (P0002)", !fantasma.ok && fantasma.code === "P0002", fantasma);
  conferir("a equipe segue com o nome de antes", (await um(`select nome from public.perfis where id = $1`, [vendedor])).nome === "Vera Vendedora");
}

// ------------------------------------------------------------ a senha
{
  const r = await tentar(`select public.registrar_senha_do_cliente($1) as n`, [cliente]);
  conferir("a troca de senha entra no histórico de cada pedido da conta", r.ok && r.rows[0].n === 2, r);
  const ultimo = (await eventos(p1)).at(-1);
  conferir("como evento da área, sem nada da senha", ultimo.tipo === "conta" && ultimo.detalhe === "senha_trocada" && ultimo.autor_id === null, ultimo);
  conferir("o pedido de outra conta não ganha o evento", (await eventos(daOutra)).length === 0);
}

// ------------------------------------------------------------ quem pode chamar
for (const papel of ["anon", "authenticated"]) {
  for (const chamada of [
    `select public.atualizar_dados_do_cliente('{"conta":"${cliente}","nome":"Intruso Silva"}'::jsonb)`,
    `select public.registrar_senha_do_cliente('${cliente}')`,
  ]) {
    await db.exec(`set role ${papel}`);
    const r = await tentar(chamada);
    await db.exec(`reset role`);
    conferir(`${papel} não chega a ${chamada.slice(14, 47)}`, !r.ok && r.code === "42501", r);
  }
}
conferir("e nada mudou por eles", (await negociacao(p1)).cliente_nome === "Ana Souza Lima");
{
  await db.exec(`set role service_role`);
  const r = await atualizar({ conta: cliente, celular: "11955554444" });
  await db.exec(`reset role`);
  conferir("o servidor chama a função", r.ok && r.rows[0].r.pedidos === 2, r);
}

console.log(falhas ? `\n${falhas} conferência(s) falharam` : "\ntudo conferido");
process.exit(falhas ? 1 : 0);
