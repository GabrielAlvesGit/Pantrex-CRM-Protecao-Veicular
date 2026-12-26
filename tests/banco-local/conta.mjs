// RF47 no banco: a conta do cliente, num Postgres na memória com todas as migrações.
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

/** Roda como um papel do Supabase, com o token que o PostgREST montaria */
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
const vendedor = randomUUID();
const admin = randomUUID();
const ana = randomUUID();
const bia = randomUUID();
const semTipo = randomUUID();
const espertinha = randomUUID();
await db.query(
  `insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
    ($1, 'v@x.example', '{}', '{}'), ($2, 'a@x.example', '{}', '{}'),
    ($3, 'ana@cliente.example', '{"tipo":"cliente"}', '{"nome":"Ana"}'),
    ($4, 'bia@cliente.example', '{"tipo":"cliente"}', '{}'),
    ($5, 'outra@x.example', '{}', '{}'),
    ($6, 'esperta@x.example', '{}', '{"tipo":"cliente"}')`,
  [vendedor, admin, ana, bia, semTipo, espertinha],
);
await db.query(
  `insert into public.perfis (id, nome, email, whatsapp, papel, base_id) values
    ($1, 'Vera Vendedora', 'v@x.example', '11999990000', 'vendedor', 'sp'), ($2, 'Ana Admin', 'a@x.example', '11999990001', 'admin', 'sp')`,
  [vendedor, admin],
);
const sessaoDaVera = (await um(`insert into auth.sessions (user_id) values ($1) returning id`, [vendedor])).id;
const tokenDaVera = { sub: vendedor, session_id: sessaoDaVera, role: "authenticated" };
const tokenDaAna = { sub: ana, role: "authenticated", app_metadata: { tipo: "cliente" } };
const tokenDaBia = { sub: bia, role: "authenticated", app_metadata: { tipo: "cliente" } };
// O user_metadata o próprio usuário muda: não pode valer como cliente
const tokenDaEsperta = { sub: espertinha, role: "authenticated", user_metadata: { tipo: "cliente" }, app_metadata: {} };

// ------------------------------------------------------------ que conta usa o e-mail
const tipo = async (email) => (await um(`select public.tipo_da_conta($1) as t`, [email])).t;
conferir("e-mail de cliente é cliente, sem diferença de maiúscula e espaço", (await tipo("  ANA@Cliente.example ")) === "cliente", await tipo("  ANA@Cliente.example "));
conferir("e-mail da equipe é equipe", (await tipo("v@x.example")) === "equipe", await tipo("v@x.example"));
conferir("e-mail de usuário sem marca é outra", (await tipo("outra@x.example")) === "outra", await tipo("outra@x.example"));
conferir("e-mail com tipo só no user_metadata é outra", (await tipo("esperta@x.example")) === "outra", await tipo("esperta@x.example"));
conferir("e-mail sem conta devolve null", (await tipo("ninguem@x.example")) === null, await tipo("ninguem@x.example"));
for (const papel of ["anon", "authenticated"]) {
  const r = await como(papel, papel === "anon" ? {} : tokenDaAna, `select public.tipo_da_conta('ana@cliente.example')`);
  conferir(`${papel} não pergunta que conta tem o e-mail`, !r.ok && r.code === "42501", r);
}

// ------------------------------------------------------------ a ordem das etapas, com a senha
// O de exemplo da cotação: os dois de exemplo nascem no mesmo instante, e a ordem pela data não decide
const formulario = await um(`select id, endereco, pede_veiculo from public.formularios where endereco = 'cotacao'`);
conferir("o formulário de exemplo pede o veículo", formulario?.pede_veiculo === true, formulario);
const conversa = async () => (await um(`select public.iniciar_conversa($1) as c`, [formulario.endereco])).c;
const etapa = (c, e, extra = {}) => tentar(`select public.registrar_etapa($1::jsonb)`, [JSON.stringify({ conversa: c, etapa: e, ...extra })]);
const etapaDa = async (c) => (await um(`select etapa from public.conversas where id = $1`, [c])).etapa;

const c1 = await conversa();
for (const [e, extra] of [["acordo"], ["nome", { nome: "Ana Souza" }], ["celular", { celular: "11988887777" }], ["email"], ["senha"], ["tipo"], ["marca"], ["modelo"], ["ano"], ["uf", { sem_veiculo: false }]]) {
  const r = await etapa(c1, e, extra);
  if (!r.ok) conferir(`conversa inteira, etapa ${e}`, false, r);
}
conferir("conversa inteira, com a senha, chega ao estado", (await etapaDa(c1)) === "uf", await etapaDa(c1));

const c2 = await conversa();
for (const [e, extra] of [["acordo"], ["nome", { nome: "Bia" }], ["celular", { celular: "11988887777" }], ["email"]]) await etapa(c2, e, extra);
const pulouSenha = await etapa(c2, "tipo");
conferir("sem o e-mail, do e-mail direto ao veículo (a senha não aparece)", pulouSenha.ok && (await etapaDa(c2)) === "tipo", pulouSenha);

const c3 = await conversa();
for (const [e, extra] of [["acordo"], ["nome", { nome: "Bia" }], ["celular", { celular: "11988887777" }]]) await etapa(c3, e, extra);
const senhaAntes = await etapa(c3, "senha");
conferir("a senha não vem antes do e-mail", !senhaAntes.ok && senhaAntes.code === "22023", senhaAntes);
await etapa(c3, "email");
const direto = await etapa(c3, "uf", { sem_veiculo: true });
conferir("do e-mail direto ao estado quando pula o veículo", direto.ok && (await etapaDa(c3)) === "uf", direto);
const enviou = await etapa(c3, "enviou");
conferir("enviou não se marca por aqui", !enviou.ok && enviou.code === "22023", enviou);
const doSenhaAoAno = await etapa(await conversa(), "ano");
conferir("ninguém pula para o meio do veículo", !doSenhaAoAno.ok && doSenhaAoAno.code === "22023", doSenhaAoAno);

// ------------------------------------------------------------ o pedido entra na conta
async function pedido(conta_id) {
  const c = await conversa();
  for (const [e, extra] of [["acordo"], ["nome", { nome: "Ana Souza" }], ["celular", { celular: "11988887777" }]]) await etapa(c, e, extra);
  await db.query(`update public.conversas set iniciada_em = now() - interval '1 minute' where id = $1`, [c]);
  const p = { conversa: c, cliente_nome: "Ana Souza", cliente_celular: "11988887777", cliente_email: "ana@cliente.example", uf: "SP", ...(conta_id !== undefined && { conta_id }) };
  const r = await tentar(`select public.receber_formulario($1::jsonb) as r`, [JSON.stringify(p)]);
  if (!r.ok) return r;
  const n = r.rows[0].r.negociacao;
  return { ok: true, id: n.id, conta: (await um(`select conta_id from public.negociacoes where id = $1`, [n.id])).conta_id };
}
const daAna = await pedido(ana);
conferir("pedido com a conta da cliente entra na conta", daAna.ok && daAna.conta === ana, daAna);
const daAna2 = await pedido(ana);
const daBia = await pedido(bia);
const semConta = await pedido(undefined);
conferir("pedido sem conta entra sem conta", semConta.ok && semConta.conta === null, semConta);
const daEquipe = await pedido(vendedor);
conferir("conta da equipe não vira dona de pedido: entra sem conta", daEquipe.ok && daEquipe.conta === null, daEquipe);
const daEsperta = await pedido(espertinha);
conferir("tipo só no user_metadata não liga o pedido", daEsperta.ok && daEsperta.conta === null, daEsperta);
const lixo = await pedido("'; drop table x; --");
conferir("conta_id que não é uuid: o pedido entra sem conta", lixo.ok && lixo.conta === null, lixo);
const inexistente = await pedido(randomUUID());
conferir("conta_id que não existe: o pedido entra sem conta", inexistente.ok && inexistente.conta === null, inexistente);

// Uma cotação e uma cobrança no pedido da Ana, para a área do cliente
const cot = await um(
  `insert into public.cotacoes (token, chave, negociacao_id, criado_por, status, data, valida_ate, mensalidade_centavos, retrato)
   values ('tokenDaAnaComMaisDeVinteEDoisCaracteres', gen_random_uuid(), $1, $2, 'ok', current_date, current_date + 10, 24805, '{}') returning id`,
  [daAna.id, vendedor],
);
await db.query(
  `insert into public.cobrancas (negociacao_id, tipo, cotacao_id, plano, plano_nome, mensalidade_centavos, asaas_id, valor_centavos, vencimento, status, link)
   values ($1, 'primeira', $2, 'essencial', 'Essencial', 24805, 'pay_ana1', 29805, current_date + 2, 'pendente', 'https://sandbox.asaas.com/i/ana1'),
          ($1, 'primeira', $2, 'essencial', 'Essencial', 24805, 'pay_ana0', 29805, current_date + 2, 'cancelada', 'https://sandbox.asaas.com/i/ana0')`,
  [daAna.id, cot.id],
);

// ------------------------------------------------------------ a área do cliente
const area = await como("authenticated", tokenDaAna, `select public.minha_conta() as m`);
const pedidos = area.ok ? area.rows[0].m.pedidos : [];
conferir("a cliente vê os pedidos dela", area.ok && pedidos.length === 2, area);
conferir("e só os dela", pedidos.every((p) => [daAna.id, daAna2.id].includes(p.id)), pedidos.map((p) => p.id));
const comCotacao = pedidos.find((p) => p.id === daAna.id);
conferir("o pedido traz o primeiro nome do consultor e o WhatsApp", comCotacao?.vendedor === "Vera" && comCotacao?.whatsapp === "11999990000", comCotacao);
conferir("o pedido traz o link da proposta mais nova", comCotacao?.cotacao?.token === "tokenDaAnaComMaisDeVinteEDoisCaracteres", comCotacao?.cotacao);
const pendente = comCotacao?.cobrancas.find((b) => b.status === "pendente");
const cancelada = comCotacao?.cobrancas.find((b) => b.status === "cancelada");
conferir("a cobrança pendente traz o link de pagamento", pendente?.link === "https://sandbox.asaas.com/i/ana1", pendente);
conferir("a cobrança cancelada não traz link", cancelada && cancelada.link === null, cancelada);
conferir("o pedido não traz nome, celular, e-mail nem origem", comCotacao && !("cliente_celular" in comCotacao) && !("origem" in comCotacao) && !("cliente_email" in comCotacao), comCotacao && Object.keys(comCotacao));
const daOutra = await como("authenticated", tokenDaBia, `select public.minha_conta() as m`);
conferir("a outra cliente vê só o pedido dela", daOutra.ok && daOutra.rows[0].m.pedidos.length === 1 && daOutra.rows[0].m.pedidos[0].id === daBia.id, daOutra);
const daVera = await como("authenticated", tokenDaVera, `select public.minha_conta()`);
conferir("a equipe não usa a área do cliente", !daVera.ok && daVera.code === "42501", daVera);
const esperta = await como("authenticated", tokenDaEsperta, `select public.minha_conta()`);
conferir("tipo só no user_metadata não abre a área do cliente", !esperta.ok && esperta.code === "42501", esperta);
const anonimo = await como("anon", {}, `select public.minha_conta()`);
conferir("sem login, a área não abre", !anonimo.ok && anonimo.code === "42501", anonimo);

// ------------------------------------------------------------ a cliente não alcança nada da equipe
for (const tabela of ["negociacoes", "cotacoes", "cobrancas", "perfis", "negociacao_eventos", "planos", "pipelines"]) {
  const r = await como("authenticated", tokenDaAna, `select count(*)::int as n from public.${tabela}`);
  conferir(`a cliente não lê ${tabela}`, r.ok && r.rows[0].n === 0, r);
}
const naVera = await como("authenticated", tokenDaVera, `select count(*)::int as n from public.negociacoes`);
conferir("a vendedora continua vendo as negociações dela", naVera.ok && naVera.rows[0].n > 0, naVera);
const mudaConta = await como("authenticated", tokenDaVera, `update public.negociacoes set conta_id = $1 where id = $2`, [bia, daAna.id]);
conferir("a vendedora não muda a conta do pedido", !mudaConta.ok && mudaConta.code === "42501", mudaConta);
const criaComConta = await como(
  "authenticated",
  tokenDaVera,
  `insert into public.negociacoes (pipeline_id, etapa_id, cliente_nome, cliente_celular, conta_id)
   select pipeline_id, etapa_id, 'Teste', '11988887777', $1 from public.negociacoes where id = $2`,
  [bia, daAna.id],
);
conferir("a vendedora não cria pedido na conta de uma cliente", !criaComConta.ok && criaComConta.code === "42501", criaComConta);
const leConta = await como("authenticated", tokenDaVera, `select conta_id from public.negociacoes where id = $1`, [daAna.id]);
conferir("a vendedora lê a conta do pedido dela, para saber que o cliente tem área", leConta.ok && leConta.rows[0]?.conta_id === ana, leConta);

// ------------------------------------------------------------ o link de nova senha (só o consultor do pedido)
const rui = randomUUID();
await db.query(`insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values ($1, 'rui@x.example', '{}', '{}')`, [rui]);
await db.query(`insert into public.perfis (id, nome, email, whatsapp, papel, base_id) values ($1, 'Rui Vendedor', 'rui@x.example', '11999990002', 'vendedor', 'sp')`, [rui]);
const tokenDoRui = { sub: rui, session_id: (await um(`insert into auth.sessions (user_id) values ($1) returning id`, [rui])).id, role: "authenticated" };
const tokenDoAdmin = { sub: admin, session_id: (await um(`insert into auth.sessions (user_id) values ($1) returning id`, [admin])).id, role: "authenticated" };
const linkPor = (token, negociacao) => como("authenticated", token, `select public.registrar_link_de_senha($1) as c`, [negociacao]);

const pelaVera = await linkPor(tokenDaVera, daAna.id);
conferir("a vendedora do pedido pede o link e recebe a conta da cliente", pelaVera.ok && pelaVera.rows[0].c === ana, pelaVera);
const evento = await um(`select tipo, detalhe, autor_id from public.negociacao_eventos where negociacao_id = $1 and tipo = 'conta' order by id desc limit 1`, [daAna.id]);
conferir("o pedido do link fica no histórico, com quem pediu", evento?.detalhe === "nova_senha" && evento?.autor_id === vendedor, evento);
const veEvento = await como("authenticated", tokenDaVera, `select count(*)::int as n from public.negociacao_eventos where negociacao_id = $1 and tipo = 'conta'`, [daAna.id]);
conferir("a vendedora vê o registro no histórico", veEvento.ok && veEvento.rows[0].n === 1, veEvento);
const peloAdmin = await linkPor(tokenDoAdmin, daAna.id);
conferir("o administrador também pede o link", peloAdmin.ok && peloAdmin.rows[0].c === ana, peloAdmin);
const peloRui = await linkPor(tokenDoRui, daAna.id);
conferir("outro vendedor não pede o link de um pedido que não é dele", !peloRui.ok && peloRui.code === "P0002", peloRui);
const semContaNoPedido = await linkPor(tokenDaVera, semConta.id);
conferir("pedido sem conta não tem link", !semContaNoPedido.ok && semContaNoPedido.code === "P0002", semContaNoPedido);
const pelaCliente = await linkPor(tokenDaBia, daAna.id);
conferir("uma cliente não pede o link da conta de outra", !pelaCliente.ok && pelaCliente.code === "P0002", pelaCliente);
const semLogin = await como("anon", {}, `select public.registrar_link_de_senha($1)`, [daAna.id]);
conferir("sem login, nem chama a função", !semLogin.ok && semLogin.code === "42501", semLogin);
const eventos = await um(`select count(*)::int as n from public.negociacao_eventos where tipo = 'conta'`);
conferir("só os dois pedidos que valeram ficaram no histórico", eventos.n === 2, eventos);

// ------------------------------------------------------------ as funções que qualquer logado chama, com a conta da cliente
const config = await como(
  "authenticated",
  tokenDaAna,
  `select count(*)::int as cheias from jsonb_each(public.ler_configuracao()) e where jsonb_typeof(e.value) = 'array' and jsonb_array_length(e.value) > 0`,
);
conferir("a cliente não lê a configuração de preços", config.ok && config.rows[0].cheias === 0, config);
const configDaVera = await como(
  "authenticated",
  tokenDaVera,
  `select count(*)::int as cheias from jsonb_each(public.ler_configuracao()) e where jsonb_typeof(e.value) = 'array' and jsonb_array_length(e.value) > 0`,
);
conferir("(a vendedora lê, para comparar)", configDaVera.ok && configDaVera.rows[0].cheias > 0, configDaVera);
const etapaQualquer = (await um(`select etapa_id from public.negociacoes where id = $1`, [daAna.id])).etapa_id;
const tentativas = {
  "salvar_negociacao": [`select public.salvar_negociacao($1::jsonb)`, [JSON.stringify({ cliente_nome: "Intrusa", cliente_celular: "11988887777" })]],
  "mover_negociacao": [`select public.mover_negociacao($1::uuid, $2::uuid)`, [daAna.id, etapaQualquer]],
  "salvar_base": [`select public.salvar_base($1::jsonb)`, [JSON.stringify({ id: "intrusa", nome: "Intrusa" })]],
  "salvar_plano": [`select public.salvar_plano($1::jsonb)`, [JSON.stringify({ id: "intruso", nome: "Intruso" })]],
  "salvar_pipeline": [`select public.salvar_pipeline($1::jsonb)`, [JSON.stringify({ nome: "Intrusa" })]],
  "funil_das_conversas": [`select public.funil_das_conversas(null, 30)`, []],
  "registrar_envio": [`select public.registrar_envio($1::uuid, 'whatsapp')`, [cot.id]],
};
for (const [nome, [sql, params]] of Object.entries(tentativas)) {
  const r = await como("authenticated", tokenDaAna, sql, params);
  conferir(`a cliente não usa ${nome}`, !r.ok, r);
}
const intactos = await um(
  `select (select count(*) from public.negociacoes where cliente_nome = 'Intrusa')::int as neg, (select count(*) from public.bases where id = 'intrusa')::int as base,
          (select etapa_id from public.negociacoes where id = $1) = $2 as mesma_etapa`,
  [daAna.id, etapaQualquer],
);
conferir("nada do que a cliente tentou ficou gravado", intactos.neg === 0 && intactos.base === 0 && intactos.mesma_etapa, intactos);

console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo conferido");
process.exit(falhas ? 1 : 0);
