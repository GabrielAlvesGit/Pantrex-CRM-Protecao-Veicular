// RF55 no banco: a fila do rodízio que o administrador vê é a mesma que receber_formulario usa.
// Cada pedido mandado pela conversa tem que cair no primeiro da fila. Nada aqui fala com o banco publicado.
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
async function como(papel, claims, sql, params = []) {
  try {
    return await db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [
        JSON.stringify(claims ?? {}),
        claims?.sub ?? "",
      ]);
      await tx.query(`set local role ${papel}`);
      return { ok: true, rows: (await tx.query(sql, params)).rows };
    });
  } catch (e) {
    return { ok: false, code: e.code, message: e.message };
  }
}

// ------------------------------------------------------------ o cenário
await db.exec(`insert into public.bases (id, nome) values ('sp', 'São Paulo'), ('rj', 'Rio de Janeiro')`);
const [vera, bruno, carla, davi, admin, cliente] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
await db.query(
  `insert into auth.users (id, email, raw_app_meta_data) values
    ($1, 'vera@x.example', '{}'), ($2, 'bruno@x.example', '{}'), ($3, 'carla@x.example', '{}'),
    ($4, 'davi@x.example', '{}'), ($5, 'admin@x.example', '{}'), ($6, 'cli@cliente.example', '{"tipo":"cliente"}')`,
  [vera, bruno, carla, davi, admin, cliente],
);
await db.query(
  `insert into public.perfis (id, nome, email, whatsapp, papel, base_id, ativo) values
    ($1, 'Vera Souza', 'vera@x.example', '11999990001', 'vendedor', 'sp', true),
    ($2, 'Bruno Lima', 'bruno@x.example', '11999990002', 'vendedor', 'sp', true),
    ($3, 'Carla Dias', 'carla@x.example', '21999990003', 'vendedor', 'rj', true),
    ($4, 'Davi Reis', 'davi@x.example', '11999990004', 'vendedor', 'sp', false),
    ($5, 'Ana Admin', 'admin@x.example', '11999990005', 'admin', 'sp', true)`,
  [vera, bruno, carla, davi, admin],
);
const sessao = async (quem) => (await um(`insert into auth.sessions (user_id) values ($1) returning id`, [quem])).id;
const tokenDoAdmin = { sub: admin, session_id: await sessao(admin), role: "authenticated" };
const tokenDaVera = { sub: vera, session_id: await sessao(vera), role: "authenticated" };
const tokenDoCliente = { sub: cliente, role: "authenticated", app_metadata: { tipo: "cliente" } };

// Um formulário só da base do Rio e um com vendedora fixa, além dos dois de exemplo (equipe toda)
await db.query(
  `insert into public.formularios (endereco, nome, titulo, texto, pipeline_id, etapa_id, pede_veiculo, base_id)
   select 'rio', 'Cotação do Rio', 'Quero uma cotação', 'Texto', pipeline_id, etapa_id, true, 'rj' from public.formularios where endereco = 'cotacao'`,
);
await db.query(
  `insert into public.formularios (endereco, nome, titulo, texto, pipeline_id, etapa_id, pede_veiculo, vendedor_id)
   select 'da-vera', 'Indicação da Vera', 'Fale com a Vera', 'Texto', pipeline_id, etapa_id, true, $1 from public.formularios where endereco = 'cotacao'`,
  [vera],
);

const fila = async () => {
  const r = await como("authenticated", tokenDoAdmin, `select public.fila_do_rodizio() as f`);
  if (!r.ok) throw new Error(`fila_do_rodizio: ${r.code} ${r.message}`);
  return r.rows[0].f;
};
const grupo = (f, base) => f.grupos.find((g) => (g.base?.id ?? null) === base);
const nomes = (g) => g.fila.map((v) => v.nome);

/** Um pedido pela conversa do formulário, como o site manda. Devolve quem recebeu */
async function mandar(endereco) {
  const c = (await um(`select public.iniciar_conversa($1) as c`, [endereco])).c;
  for (const [etapa, extra] of [["acordo"], ["nome", { nome: "Cliente de Teste" }], ["celular", { celular: "11988887777" }]]) {
    await db.query(`select public.registrar_etapa($1::jsonb)`, [JSON.stringify({ conversa: c, etapa, ...extra })]);
  }
  await db.query(`update public.conversas set iniciada_em = now() - interval '1 minute' where id = $1`, [c]);
  const r = await tentar(`select public.receber_formulario($1::jsonb) as r`, [
    JSON.stringify({ conversa: c, cliente_nome: "Cliente de Teste", cliente_celular: "11988887777", cliente_email: "cli@cliente.example", uf: "SP" }),
  ]);
  if (!r.ok) throw new Error(`receber_formulario ${endereco}: ${r.code} ${r.message}`);
  // O relógio do banco anda entre um pedido e outro, como no site
  await new Promise((pronto) => setTimeout(pronto, 5));
  const id = r.rows[0].r.negociacao.id;
  return (await um(`select p.nome from public.negociacoes n join public.perfis p on p.id = n.vendedor_id where n.id = $1`, [id])).nome;
}

// ------------------------------------------------------------ antes de qualquer pedido
const f0 = await fila();
const equipe0 = grupo(f0, null);
const rio0 = grupo(f0, "rj");
conferir("dois grupos: a equipe toda e a base do Rio", f0.grupos.length === 2 && equipe0 && rio0, f0.grupos.map((g) => g.base));
conferir("a equipe toda vem antes das bases", f0.grupos[0].base === null, f0.grupos.map((g) => g.base));
conferir(
  "a equipe toda atende os dois formulários de exemplo",
  JSON.stringify(equipe0.formularios.map((x) => x.endereco).sort()) === JSON.stringify(["cotacao", "reuniao"]),
  equipe0.formularios,
);
conferir("sem pedidos, a fila vai pelo nome, sem quem está inativo nem o administrador", JSON.stringify(nomes(equipe0)) === JSON.stringify(["Bruno Lima", "Carla Dias", "Vera Souza"]), nomes(equipe0));
conferir("ninguém recebeu ainda", equipe0.fila.every((v) => v.recebidos === 0 && v.ultimo_em === null && v.ultimo_pedido === null), equipe0.fila);
conferir("a base do Rio só tem a vendedora do Rio", JSON.stringify(nomes(rio0)) === JSON.stringify(["Carla Dias"]) && rio0.base.nome === "Rio de Janeiro", rio0);
conferir(
  "o formulário com vendedora fixa fica fora do rodízio",
  f0.fixos.length === 1 && f0.fixos[0].formulario === "Indicação da Vera" && f0.fixos[0].vendedor === "Vera Souza" && f0.fixos[0].ativo === true,
  f0.fixos,
);

// ------------------------------------------------------------ cada pedido cai no primeiro da fila
let certos = 0;
const envios = ["cotacao", "cotacao", "rio", "cotacao", "cotacao", "reuniao", "cotacao", "rio", "cotacao"];
for (const [i, endereco] of envios.entries()) {
  const antes = await fila();
  const base = endereco === "rio" ? "rj" : null;
  const primeiro = grupo(antes, base).fila[0]?.nome;
  const recebeu = await mandar(endereco);
  if (recebeu === primeiro) certos++;
  else conferir(`pedido ${i + 1} (${endereco}) cai no primeiro da fila`, false, { primeiro, recebeu });
}
conferir(`os ${envios.length} pedidos caíram no primeiro da fila, inclusive os do Rio e da reunião`, certos === envios.length, certos);

const f1 = await fila();
const equipe1 = grupo(f1, null);
const recebidos = Object.fromEntries(equipe1.fila.map((v) => [v.nome, v.recebidos]));
conferir("os pedidos de qualquer formulário contam para a vez", recebidos["Carla Dias"] >= 3, recebidos);
conferir(
  "a soma dos recebidos bate com os pedidos mandados",
  Object.values(recebidos).reduce((a, b) => a + b, 0) === envios.length,
  recebidos,
);
const ultimo = equipe1.fila.at(-1);
const maisNovo = await um(`select numero from public.negociacoes where formulario_id is not null order by criado_em desc limit 1`);
conferir("quem recebeu por último vai para o fim, com o número do pedido", ultimo.ultimo_pedido?.numero === Number(maisNovo.numero), { ultimo, maisNovo });

// Pedido de vendedora fixa também conta para a vez dela no rodízio, como em receber_formulario
const antesDaFixa = nomes(grupo(await fila(), null));
await mandar("da-vera");
const depoisDaFixa = nomes(grupo(await fila(), null));
conferir("o pedido do formulário fixo põe a Vera no fim da fila", depoisDaFixa.at(-1) === "Vera Souza", { antesDaFixa, depoisDaFixa });

// Vendedor inativado sai da fila na hora
await db.query(`update public.perfis set ativo = false where id = $1`, [bruno]);
conferir("vendedor inativado sai da fila", !nomes(grupo(await fila(), null)).includes("Bruno Lima"), nomes(grupo(await fila(), null)));

// ------------------------------------------------------------ só o administrador
for (const [quem, papel, token] of [
  ["vendedor", "authenticated", tokenDaVera],
  ["cliente", "authenticated", tokenDoCliente],
  ["anônimo", "anon", {}],
]) {
  const r = await como(papel, token, `select public.fila_do_rodizio()`);
  conferir(`${quem} não vê a fila do rodízio`, !r.ok && r.code === "42501", r);
}
const semSessao = await como("authenticated", { sub: admin, role: "authenticated", session_id: randomUUID() }, `select public.fila_do_rodizio()`);
conferir("administrador com sessão que não é a dele não vê", !semSessao.ok && semSessao.code === "42501", semSessao);

process.exit(falhas ? 1 : 0);
