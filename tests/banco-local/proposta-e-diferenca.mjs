// RF51 e RF52 (26/12) no banco: a área do cliente criada pela proposta e a diferença acertada pela
// equipe, num Postgres na memória com todas as migrações. Nada aqui fala com o banco publicado.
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
await db.exec(`insert into public.bases (id, nome) values ('sp', 'São Paulo')`);
const [vera, rui, admin, ana, bia, esperta] = Array.from({ length: 6 }, () => randomUUID());
await db.query(
  `insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
    ($1, 'v@x.example', '{}', '{}'), ($2, 'r@x.example', '{}', '{}'), ($3, 'a@x.example', '{}', '{}'),
    ($4, 'ana@cliente.example', '{"tipo":"cliente"}', '{}'), ($5, 'bia@cliente.example', '{"tipo":"cliente"}', '{}'),
    ($6, 'esperta@x.example', '{}', '{"tipo":"cliente"}')`,
  [vera, rui, admin, ana, bia, esperta],
);
await db.query(
  `insert into public.perfis (id, nome, email, whatsapp, papel, base_id) values
    ($1, 'Vera Vendedora', 'v@x.example', '11999990000', 'vendedor', 'sp'),
    ($2, 'Rui Vendedor', 'r@x.example', '11999990002', 'vendedor', 'sp'),
    ($3, 'Ana Admin', 'a@x.example', '11999990001', 'admin', 'sp')`,
  [vera, rui, admin],
);
const equipe = async (id) => ({ sub: id, session_id: (await um(`insert into auth.sessions (user_id) values ($1) returning id`, [id])).id, role: "authenticated" });
const tokenDaVera = await equipe(vera);
const tokenDoRui = await equipe(rui);
const tokenDoAdmin = await equipe(admin);
const tokenDaAna = { sub: ana, role: "authenticated", app_metadata: { tipo: "cliente" } };

const pipeline = async (nome) => (await um(`select id from public.pipelines where nome = $1`, [nome])).id;
const etapa = async (pipelineId, nome) => (await um(`select id from public.etapas where pipeline_id = $1 and nome = $2`, [pipelineId, nome])).id;
const vendas = await pipeline("Vendas");
const inadimplencia = await pipeline("Inadimplência");
const primeiraDeVendas = (await um(`select id from public.etapas where pipeline_id = $1 order by ordem limit 1`, [vendas])).id;
async function pedido({ vendedor = vera, conta = null, email = null, nome = "Ana Souza" } = {}) {
  const r = await um(
    `insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, cliente_nome, cliente_celular, cliente_email, conta_id)
     values ($1, $2, $3, $4, '11988887777', $5, $6) returning id, numero`,
    [vendedor, vendas, primeiraDeVendas, nome, email, conta],
  );
  return { id: r.id, numero: Number(r.numero) };
}
let tokens = 0;
async function proposta(negociacao) {
  const token = `proposta-do-teste-com-mais-de-22-${++tokens}`;
  await db.query(
    `insert into public.cotacoes (token, chave, negociacao_id, criado_por, status, data, valida_ate, mensalidade_centavos, retrato)
     values ($1, gen_random_uuid(), $2, $3, 'ok', current_date, current_date + 10, null, '{}')`,
    [token, negociacao, vera],
  );
  return token;
}

// ------------------------------------------------------------ RF51: a área do cliente pela proposta
const vincular = (token, email) =>
  como("service_role", { role: "service_role" }, `select public.vincular_conta_pela_proposta($1::jsonb) as r`, [JSON.stringify({ token, email })]);
const r = (x) => (x.ok ? x.rows[0].r : null);
const linha = (id) => um(`select conta_id, cliente_email from public.negociacoes where id = $1`, [id]);
const eventos = async (id, tipo) => (await db.query(`select detalhe, autor_id from public.negociacao_eventos where negociacao_id = $1 and tipo = $2 order by id`, [id, tipo])).rows;

// O link circula: sem e-mail anotado, quem o usasse primeiro ficaria com o pedido (revisão de segurança, 26/12)
const semEmail = await pedido();
const tSemEmail = await proposta(semEmail.id);
const v0 = await vincular(tSemEmail, "ana@cliente.example");
conferir("o pedido sem e-mail anotado não entra em conta nenhuma pelo link (CT003)", !v0.ok && v0.code === "CT003", v0);
const l0 = await linha(semEmail.id);
conferir("e continua sem conta e sem e-mail", l0.conta_id === null && l0.cliente_email === null, l0);
const emBranco = await pedido({ email: "   " });
const vBranco = await vincular(await proposta(emBranco.id), "ana@cliente.example");
conferir("e-mail em branco vale como sem e-mail (CT003)", !vBranco.ok && vBranco.code === "CT003", vBranco);

const daAna = await pedido({ email: "ana@cliente.example" });
const tDaAna = await proposta(daAna.id);
const v1 = await vincular(tDaAna, "  ANA@cliente.example ");
conferir("o pedido com o e-mail da cliente entra na conta dela", v1.ok && r(v1).numero === daAna.numero && r(v1).ja_estava === false, v1);
const l1 = await linha(daAna.id);
conferir("e o e-mail anotado fica como estava", l1.conta_id === ana && l1.cliente_email === "ana@cliente.example", l1);
const ev1 = await eventos(daAna.id, "conta");
conferir("o histórico conta que a área nasceu na proposta, sem autor", ev1.length === 1 && ev1[0].detalhe === "proposta" && ev1[0].autor_id === null, ev1);
conferir("e não registra uma edição do pedido", (await eventos(daAna.id, "editada")).length === 0, await eventos(daAna.id, "editada"));
const v2 = await vincular(tDaAna, "ana@cliente.example");
conferir("ligar de novo à mesma conta não muda nada", v2.ok && r(v2).ja_estava === true && (await eventos(daAna.id, "conta")).length === 1, v2);
const v3 = await vincular(tDaAna, "bia@cliente.example");
conferir("o pedido que já está numa conta não passa para outra (CT001)", !v3.ok && v3.code === "CT001", v3);
conferir("e continua na primeira", (await linha(daAna.id)).conta_id === ana, await linha(daAna.id));

const comEmail = await pedido({ email: "Ana@Cliente.example " });
const tComEmail = await proposta(comEmail.id);
const outroEmail = await pedido({ email: "outra@x.example" });
const tOutroEmail = await proposta(outroEmail.id);
const v4 = await vincular(tOutroEmail, "ana@cliente.example");
conferir("com o e-mail anotado, a conta de outro e-mail não fica com o pedido (CT002)", !v4.ok && v4.code === "CT002", v4);
conferir("e o pedido continua sem conta", (await linha(outroEmail.id)).conta_id === null, await linha(outroEmail.id));
const v5 = await vincular(tComEmail, "ana@cliente.example");
conferir("o e-mail anotado vale sem diferença de maiúscula e espaço", v5.ok && r(v5).ja_estava === false && (await linha(comEmail.id)).conta_id === ana, v5);
conferir("e o e-mail anotado pelo vendedor fica como estava", (await linha(comEmail.id)).cliente_email === "Ana@Cliente.example ", await linha(comEmail.id));

const daBia = await pedido({ conta: bia, nome: "Bia Lima" });
const tDaBia = await proposta(daBia.id);
conferir("a proposta do pedido que já é da conta só confirma", r(await vincular(tDaBia, "bia@cliente.example"))?.ja_estava === true, await vincular(tDaBia, "bia@cliente.example"));
const livre = await pedido();
const tLivre = await proposta(livre.id);
for (const [nome, token, email, codigo] of [
  ["com a conta de alguém da equipe", tLivre, "v@x.example", "P0002"],
  ["com uma conta marcada como cliente só no user_metadata", tLivre, "esperta@x.example", "P0002"],
  ["com um e-mail sem conta", tLivre, "ninguem@x.example", "P0002"],
  ["com uma proposta que não existe", "proposta-que-nao-existe-em-lugar-nenhum", "ana@cliente.example", "P0002"],
  ["com um link incompleto", "curto", "ana@cliente.example", "22023"],
  ["com um link com caracteres de fora", "proposta-com-'aspas'-e-mais-22-caracteres", "ana@cliente.example", "22023"],
  ["sem e-mail", tLivre, "", "22023"],
  ["com um e-mail sem @", tLivre, "anacliente.com", "22023"],
]) {
  const x = await vincular(token, email);
  conferir(`ligar ${nome} é recusado (${codigo})`, !x.ok && x.code === codigo, x);
}
conferir("nenhuma recusa ligou o pedido", (await linha(livre.id)).conta_id === null, await linha(livre.id));
for (const [papel, token, quem] of [
  ["anon", {}, "sem login"],
  ["authenticated", tokenDaAna, "a cliente, com o token dela,"],
  ["authenticated", tokenDoAdmin, "o administrador"],
]) {
  const x = await como(papel, token, `select public.vincular_conta_pela_proposta($1::jsonb)`, [JSON.stringify({ token: tLivre, email: "ana@cliente.example" })]);
  conferir(`${quem} não liga pedido a conta direto`, !x.ok && x.code === "42501", x);
}
const area = await como("service_role", { role: "service_role" }, `select public.abrir_atendimento_do_cliente($1::jsonb) as r`, [
  JSON.stringify({ conta: ana, pedido: daAna.numero, motivo: "plano", titulo: "Dúvida do plano", texto: "Cobre vidro?" }),
]);
conferir("ligado, o pedido já abre atendimento pela área da cliente", area.ok && r(area).existente === false, area);

// ------------------------------------------------------------ RF52: a diferença acertada
const vencidaInad = await etapa(inadimplencia, "Vencida");
const canceladaInad = await etapa(inadimplencia, "Cancelada");
const nomeDaEtapa = async (id) => (await um(`select e.nome from public.negociacoes g join public.etapas e on e.id = g.etapa_id where g.id = $1`, [id])).nome;
async function caso(venda, etapaId = vencidaInad, vendedor = vera) {
  return (
    await um(
      `insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, venda_id, cliente_nome, cliente_celular, motivo_perda)
       values ($1, $2, $3, $4, 'Ana Souza', '11988887777', $5) returning id`,
      [vendedor, inadimplencia, etapaId, venda, etapaId === canceladaInad ? "Cliente desistiu da proteção" : null],
    )
  ).id;
}
let pagamentos = 0;
async function mensalidade(venda, { caso: casoId = null, status = "paga", valor = 20000, esperado = null } = {}) {
  return (
    await um(
      `insert into public.cobrancas (negociacao_id, caso_id, tipo, plano_nome, asaas_id, valor_centavos, vencimento, status, paga_em, valor_esperado_centavos)
       values ($1, $2, 'mensalidade', 'Essencial', $3, $4, current_date - 5, $5, case when $5 = 'paga' then now() end, $6) returning id`,
      [venda, casoId, `pay_teste_${++pagamentos}`, valor, status, esperado],
    )
  ).id;
}
const acertar = (token, cobranca) => como("authenticated", token, `select public.acertar_diferenca($1::uuid) as r`, [cobranca]);
const cobranca = (id) => um(`select diferenca_acertada_em, diferenca_acertada_por from public.cobrancas where id = $1`, [id]);
const pagamentoDe = async (id) => (await eventos(id, "pagamento")).map((e) => ({ ...JSON.parse(e.detalhe), autor_id: e.autor_id }));

const venda = await pedido({ conta: ana });
const k = await caso(venda.id);
const diferente = await mensalidade(venda.id, { caso: k, esperado: 24805 });
const vencida = await mensalidade(venda.id, { caso: k, status: "vencida" });
const pendencia = async (casoId) => (await um(`select privado.caso_tem_pendencia($1) as p`, [casoId])).p;
conferir("(antes: o caso tem pendência)", await pendencia(k), await pendencia(k));

const peloRui = await acertar(tokenDoRui, diferente);
conferir("o vendedor de outra venda não acerta a diferença", !peloRui.ok && peloRui.code === "P0002", peloRui);
const pelaCliente = await acertar(tokenDaAna, diferente);
conferir("a cliente, com o token dela, não acerta", !pelaCliente.ok && pelaCliente.code === "42501", pelaCliente);
const semLogin = await como("anon", {}, `select public.acertar_diferenca($1::uuid)`, [diferente]);
conferir("sem login, nem chama", !semLogin.ok && semLogin.code === "42501", semLogin);
conferir("nada mudou na cobrança", (await cobranca(diferente)).diferenca_acertada_em === null, await cobranca(diferente));

const a1 = await acertar(tokenDaVera, diferente);
conferir("a vendedora acerta a diferença", a1.ok && r(a1).regularizado === false, a1);
const c1 = await cobranca(diferente);
conferir("a cobrança guarda quando e quem acertou", c1.diferenca_acertada_em !== null && c1.diferenca_acertada_por === vera, c1);
const evVenda = (await pagamentoDe(venda.id)).at(-1);
const evCaso = (await pagamentoDe(k)).at(-1);
conferir(
  "a venda e o caso contam o acerto, com os dois valores e a autora",
  evVenda?.acao === "diferenca_acertada" && evVenda.valor === 20000 && evVenda.esperado === 24805 && evVenda.autor_id === vera && evCaso?.acao === "diferenca_acertada",
  { evVenda, evCaso },
);
conferir("com a mensalidade vencida ainda aberta, o caso continua na Vencida", (await nomeDaEtapa(k)) === "Vencida" && (await pendencia(k)), await nomeDaEtapa(k));
const deNovo = await acertar(tokenDaVera, diferente);
conferir("acertar de novo: não há o que acertar (DF001)", !deNovo.ok && deNovo.code === "DF001", deNovo);

await db.query(`update public.cobrancas set status = 'paga', paga_em = now() where id = $1`, [vencida]);
const outraDiferenca = await mensalidade(venda.id, { caso: k, valor: 30000, esperado: 24805 });
const a2 = await acertar(tokenDoAdmin, outraDiferenca);
conferir("acertada a última pendência, o caso se regulariza", a2.ok && r(a2).regularizado === true, a2);
conferir("e vai para a Regularizada", (await nomeDaEtapa(k)) === "Regularizada", await nomeDaEtapa(k));
const doCaso = await pagamentoDe(k);
conferir("o caso conta que se regularizou pelo acerto, com o autor", doCaso.at(-1)?.acao === "regularizado" && doCaso.at(-1).acerto === true && doCaso.at(-1).autor_id === admin, doCaso.at(-1));
const etapaNoCaso = (await eventos(k, "etapa")).at(-1);
conferir("e a mudança de etapa sai no nome de quem acertou", etapaNoCaso?.detalhe === "Regularizada" && etapaNoCaso.autor_id === admin, etapaNoCaso);

const semDiferenca = await mensalidade(venda.id, { caso: k });
const nada = await acertar(tokenDaVera, semDiferenca);
conferir("mensalidade paga no valor certo: não há o que acertar (DF001)", !nada.ok && nada.code === "DF001", nada);
const inexistente = await acertar(tokenDaVera, randomUUID());
conferir("cobrança que não existe", !inexistente.ok && inexistente.code === "P0002", inexistente);

const vendaSemCaso = await pedido({ conta: ana });
const soNaVenda = await mensalidade(vendaSemCaso.id, { esperado: 24805 });
const a3 = await acertar(tokenDaVera, soNaVenda);
conferir("sem caso aberto, o acerto vale só para a venda", a3.ok && r(a3).regularizado === false && (await pagamentoDe(vendaSemCaso.id)).filter((e) => e.acao === "diferenca_acertada").length === 1, a3);

const vendaCancelada = await pedido({ conta: ana });
const kCancelado = await caso(vendaCancelada.id, canceladaInad);
const noCancelado = await mensalidade(vendaCancelada.id, { caso: kCancelado, esperado: 24805 });
const a4 = await acertar(tokenDaVera, noCancelado);
conferir("o caso já cancelado não volta a andar com o acerto", a4.ok && r(a4).regularizado === false && (await nomeDaEtapa(kCancelado)) === "Cancelada", { a4, etapa: await nomeDaEtapa(kCancelado) });

const vendaDoRui = await pedido({ vendedor: rui, conta: bia, nome: "Bia Lima" });
const kDoRuiComVera = await caso(vendaDoRui.id, vencidaInad, vera);
const doCasoDaVera = await mensalidade(vendaDoRui.id, { caso: kDoRuiComVera, esperado: 24805 });
conferir("quem cuida do caso acerta, mesmo sendo a venda de outro", (await acertar(tokenDaVera, doCasoDaVera)).ok, null);

for (const [nome, sql, params, codigo] of [
  ["acerto sem quem acertou", `update public.cobrancas set diferenca_acertada_em = now() where id = $1`, [semDiferenca], "23514"],
  ["acerto em mensalidade sem diferença", `update public.cobrancas set diferenca_acertada_em = now(), diferenca_acertada_por = $2 where id = $1`, [semDiferenca, vera], "23514"],
]) {
  const x = await tentar(sql, params);
  conferir(`o banco recusa ${nome} (${codigo})`, !x.ok && x.code === codigo, x);
}
const direto = await como("authenticated", tokenDoAdmin, `update public.cobrancas set diferenca_acertada_em = now(), diferenca_acertada_por = $2 where id = $1`, [diferente, admin]);
conferir("nem o administrador grava o acerto direto na tabela", !direto.ok && direto.code === "42501", direto);

console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo conferido");
process.exit(falhas ? 1 : 0);
