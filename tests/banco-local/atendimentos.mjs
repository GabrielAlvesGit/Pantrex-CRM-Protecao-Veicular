// RF46 e RF53 (26/12) no banco: os atendimentos entre o cliente e o consultor, num Postgres na
// memória com todas as migrações. Nada aqui fala com o banco publicado.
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

/** Roda como um papel do Supabase, com o token que o PostgREST montaria. Só leitura: como a função STABLE roda lá */
async function como(papel, claims, sql, params = [], { soLeitura = false } = {}) {
  try {
    return await db.transaction(async (tx) => {
      if (soLeitura) await tx.query("set transaction read only");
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
const mesmos = (a, b) => a.length === b.length && [...a].sort((x, y) => x - y).every((x, i) => x === [...b].sort((p, q) => p - q)[i]);

// ------------------------------------------------------------ o cenário
await db.exec(`insert into public.bases (id, nome) values ('sp', 'São Paulo')`);
const [vera, rui, admin, ana, bia] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
await db.query(
  `insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
    ($1, 'v@x.example', '{}', '{}'), ($2, 'r@x.example', '{}', '{}'), ($3, 'a@x.example', '{}', '{}'),
    ($4, 'ana@cliente.example', '{"tipo":"cliente"}', '{"nome":"Ana"}'), ($5, 'bia@cliente.example', '{"tipo":"cliente"}', '{}')`,
  [vera, rui, admin, ana, bia],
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

const vendas = await um(`select id from public.pipelines where nome = 'Vendas'`);
const primeiraEtapa = (await um(`select id from public.etapas where pipeline_id = $1 order by ordem limit 1`, [vendas.id])).id;
async function pedido(vendedor, conta, nome) {
  const r = await um(
    `insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, cliente_nome, cliente_celular, conta_id)
     values ($1, $2, $3, $4, '11988887777', $5) returning id, numero`,
    [vendedor, vendas.id, primeiraEtapa, nome, conta],
  );
  return { id: r.id, numero: Number(r.numero) };
}
const daAna = await pedido(vera, ana, "Ana Souza");
const daAnaComORui = await pedido(rui, ana, "Ana Souza");
const daBia = await pedido(vera, bia, "Bia Lima");
const semConta = await pedido(vera, null, "Caio Reis");

// O servidor, com a chave dele, depois de conferir a sessão do cliente
const servidor = (fn, p) => como("service_role", { role: "service_role" }, `select public.${fn}($1::jsonb) as r`, [JSON.stringify(p)]);
const abrirCliente = (conta, numero, motivo, titulo, texto) => servidor("abrir_atendimento_do_cliente", { conta, pedido: numero, motivo, titulo, texto });
const responderCliente = (conta, numero, texto) => servidor("responder_atendimento_do_cliente", { conta, numero, texto });
const lerCliente = (conta, numero) => servidor("atendimento_do_cliente", { conta, numero });
const listaCliente = (conta) => como("service_role", { role: "service_role" }, `select public.atendimentos_do_cliente($1::uuid) as r`, [conta], { soLeitura: true });
// A equipe, com o token dela
const daEquipe = (token, fn, p) => como("authenticated", token, `select public.${fn}($1::jsonb) as r`, [JSON.stringify(p)]);
const listaEquipe = (token, p = {}) => como("authenticated", token, `select public.atendimentos_da_equipe($1::jsonb) as r`, [JSON.stringify(p)], { soLeitura: true });
const lerEquipe = (token, numero) => como("authenticated", token, `select public.atendimento_da_equipe($1::bigint) as r`, [numero], { soLeitura: true });
const esperando = (token) => como("authenticated", token, `select public.atendimentos_esperando() as r`, [], { soLeitura: true });
const responderEquipe = (token, numero, texto) => daEquipe(token, "responder_atendimento_da_equipe", { numero, texto });
const mudar = (token, numero, acao, extra = {}) => daEquipe(token, "mudar_atendimento", { numero, acao, ...extra });
const abrirEquipe = (token, negociacao, motivo, titulo, texto) => daEquipe(token, "abrir_atendimento_da_equipe", { negociacao, motivo, titulo, texto });

const r = (x) => (x.ok ? x.rows[0].r : null);
const linhaDo = (numero) => um(`select * from public.atendimentos where numero = $1`, [numero]);
const mensagensDo = async (numero) =>
  (await db.query(`select m.* from public.atendimento_mensagens m join public.atendimentos a on a.id = m.atendimento_id where a.numero = $1 order by m.id`, [numero])).rows;
const ultimaDo = async (numero) => Number((await mensagensDo(numero)).at(-1).id);
const eventosDe = async (negociacao) =>
  (await db.query(`select detalhe, autor_id from public.negociacao_eventos where negociacao_id = $1 and tipo = 'atendimento' order by id`, [negociacao])).rows.map((e) => ({
    ...JSON.parse(e.detalhe),
    autor_id: e.autor_id,
  }));
const temNovidade = async (numero) =>
  (await um(`select coalesce(novidade_em > coalesce(lido_pelo_cliente_em, '-infinity'), false) as n from public.atendimentos where numero = $1`, [numero])).n;
const lidoEm = async (numero) => (await um(`select lido_pelo_cliente_em::text as l from public.atendimentos where numero = $1`, [numero])).l;

// ------------------------------------------------------------ o cliente abre pelo pedido
const a1 = await abrirCliente(ana, daAna.numero, "pagamento", "  Boleto de janeiro  ", "  Não recebi o boleto.  ");
const n1 = r(a1)?.numero;
conferir("a cliente abre um atendimento no pedido dela", a1.ok && typeof n1 === "number" && r(a1).existente === false, a1);
const l1 = await linhaDo(n1);
conferir(
  "nasce em análise, aberto pela cliente, sem autor, com o título limpo",
  l1?.situacao === "em_analise" && l1.aberto_por === "cliente" && l1.aberto_por_id === null && l1.titulo === "Boleto de janeiro" && l1.ultima_de === "cliente",
  l1,
);
const m1 = await mensagensDo(n1);
conferir("a primeira mensagem entra limpa, da cliente", m1.length === 1 && m1[0].de === "cliente" && m1[0].autor_id === null && m1[0].texto === "Não recebi o boleto.", m1);
const ev1 = await eventosDe(daAna.id);
conferir(
  "o histórico do pedido ganha a abertura pela cliente, sem autor",
  ev1.length === 1 && ev1[0].acao === "aberto" && ev1[0].numero === n1 && ev1[0].motivo === "pagamento" && ev1[0].quem === "cliente" && ev1[0].autor_id === null,
  ev1,
);

const a2 = await abrirCliente(ana, daAna.numero, "pagamento", "Outro título", "Continuo sem o boleto.");
conferir("abrir de novo com o mesmo motivo continua o que está aberto", a2.ok && r(a2).numero === n1 && r(a2).existente === true, a2);
conferir("a mensagem entra nele e o título fica o primeiro", (await mensagensDo(n1)).length === 2 && (await linhaDo(n1)).titulo === "Boleto de janeiro", await mensagensDo(n1));
conferir("e o histórico não repete a abertura", (await eventosDe(daAna.id)).length === 1, await eventosDe(daAna.id));

const a3 = await abrirCliente(ana, daAna.numero, "plano", "Assistência 24 horas", "O guincho cobre quantos quilômetros?");
const n3 = r(a3)?.numero;
conferir("outro motivo abre outro atendimento no mesmo pedido", a3.ok && n3 !== n1 && r(a3).existente === false, a3);
const a4 = await abrirCliente(ana, daAnaComORui.numero, "veiculo", "Troquei de carro", "Vendi o Onix e comprei um HB20.");
const n4 = r(a4)?.numero;
conferir("a cliente abre no outro pedido dela, que é do Rui", a4.ok && r(a4).existente === false, a4);
const a5 = await abrirCliente(bia, daBia.numero, "outro", "Mudança de endereço", "Mudei para Campinas.");
const n5 = r(a5)?.numero;
conferir("outra cliente abre no pedido dela", a5.ok, a5);

const naoDela = await abrirCliente(bia, daAna.numero, "outro", "Pedido alheio", "Oi");
conferir("uma cliente não abre atendimento no pedido de outra", !naoDela.ok && naoDela.code === "P0002", naoDela);
const naoTemConta = await abrirCliente(ana, semConta.numero, "outro", "Sem conta", "Oi");
conferir("pedido sem conta não recebe atendimento de cliente", !naoTemConta.ok && naoTemConta.code === "P0002", naoTemConta);
const BASE = { conta: ana, pedido: daAna.numero, motivo: "troca", titulo: "Plano Completo", texto: "Quero trocar." };
for (const [nome, p, codigo] of [
  ["sem a conta", { ...BASE, conta: undefined }, "22023"],
  ["com uma conta que não é uuid", { ...BASE, conta: "ana" }, "22023"],
  ["com um pedido que não é número", { ...BASE, pedido: "1 or 1=1" }, "22023"],
  ["com o pedido zero", { ...BASE, pedido: 0 }, "22023"],
  ["com um motivo fora da lista", { ...BASE, motivo: "elogio" }, "23514"],
  ["com o título só de espaços e quebras", { ...BASE, titulo: " \n\t \n" }, "23514"],
  ["com o título curto", { ...BASE, titulo: "Oi" }, "23514"],
  ["com o título acima de 80", { ...BASE, titulo: "x".repeat(81) }, "23514"],
  ["com a mensagem vazia", { ...BASE, texto: "" }, "23514"],
  ["com a mensagem só de quebras", { ...BASE, texto: "\n\n\t" }, "23514"],
  ["com a mensagem acima de 2.000", { ...BASE, texto: "x".repeat(2001) }, "23514"],
  ["sem a mensagem", { ...BASE, texto: undefined }, "23502"],
]) {
  const x = await servidor("abrir_atendimento_do_cliente", p);
  conferir(`abrir ${nome} é recusado (${codigo})`, !x.ok && x.code === codigo, x);
}
conferir("nenhuma tentativa recusada deixou atendimento", Number((await um(`select count(*) as n from public.atendimentos`)).n) === 4, await um(`select count(*) as n from public.atendimentos`));

// ------------------------------------------------------------ o que o cliente vê
const listaAna = r(await listaCliente(ana));
conferir("a lista da cliente traz os atendimentos dos pedidos dela, de qualquer consultor", Array.isArray(listaAna) && mesmos(listaAna.map((x) => x.numero), [n1, n3, n4]), listaAna);
conferir("o mais recente primeiro, com o número do pedido", listaAna?.[0]?.numero === n4 && listaAna[0].pedido === daAnaComORui.numero && listaAna[2].numero === n1, listaAna);
conferir("e a lista roda só lendo", (await listaCliente(ana)).ok, await listaCliente(ana));
const lido = r(await lerCliente(ana, n1));
conferir(
  "a cliente lê o atendimento com as mensagens em ordem e o primeiro nome do consultor",
  lido?.atendimento?.numero === n1 && lido.atendimento.pedido === daAna.numero && lido.atendimento.vendedor === "Vera" && lido.mensagens.length === 2 &&
    lido.mensagens[0].texto === "Não recebi o boleto." && lido.mensagens[1].autor === null,
  lido,
);
const alheio = await lerCliente(bia, n1);
conferir("outra cliente não lê", !alheio.ok && alheio.code === "P0002", alheio);
const inexistente = await lerCliente(ana, 999999);
conferir("número que não existe", !inexistente.ok && inexistente.code === "P0002", inexistente);
const emoji = await responderCliente(ana, n3, "😀".repeat(2000));
conferir("2.000 emojis cabem (o limite conta letras, não bytes)", emoji.ok, emoji);
const emojiDemais = await responderCliente(ana, n3, "😀".repeat(2001));
conferir("2.001 não cabem", !emojiDemais.ok && emojiDemais.code === "23514", emojiDemais);
const respostaAlheia = await responderCliente(bia, n3, "Me intrometendo");
conferir("outra cliente não responde", !respostaAlheia.ok && respostaAlheia.code === "P0002", respostaAlheia);

// ------------------------------------------------------------ o que a equipe vê
const listaVera = r(await listaEquipe(tokenDaVera));
conferir("a vendedora vê os atendimentos das negociações dela", Array.isArray(listaVera) && mesmos(listaVera.map((x) => x.numero), [n1, n3, n5]), listaVera);
const listaRui = r(await listaEquipe(tokenDoRui));
conferir("o outro vendedor vê só o dele", Array.isArray(listaRui) && mesmos(listaRui.map((x) => x.numero), [n4]), listaRui);
const listaAdmin = r(await listaEquipe(tokenDoAdmin));
conferir("o administrador vê todos", Array.isArray(listaAdmin) && mesmos(listaAdmin.map((x) => x.numero), [n1, n3, n4, n5]), listaAdmin);
conferir(
  "cada um traz cliente, pedido, vendedor e se espera a equipe",
  listaAdmin?.every((x) => x.espera === true) && listaAdmin.find((x) => x.numero === n4)?.vendedor === "Rui" && listaAdmin.find((x) => x.numero === n5)?.cliente === "Bia Lima" &&
    listaAdmin.find((x) => x.numero === n1)?.pedido === daAna.numero,
  listaAdmin,
);
const doRui = r(await listaEquipe(tokenDoAdmin, { vendedor: rui }));
conferir("o administrador filtra por vendedor", mesmos(doRui?.map((x) => x.numero) ?? [], [n4]), doRui);
const veraPedindoORui = r(await listaEquipe(tokenDaVera, { vendedor: rui }));
conferir("o filtro de vendedor não abre os do outro para a vendedora", mesmos(veraPedindoORui?.map((x) => x.numero) ?? [], [n1, n3, n5]), veraPedindoORui);
const daNegociacao = r(await listaEquipe(tokenDaVera, { negociacao: daAna.id }));
conferir("filtra pela negociação", mesmos(daNegociacao?.map((x) => x.numero) ?? [], [n1, n3]), daNegociacao);
const espera = async (token) => r(await esperando(token));
conferir("o menu conta 3 esperando a vendedora, 1 o Rui e 4 o administrador", (await espera(tokenDaVera)) === 3 && (await espera(tokenDoRui)) === 1 && (await espera(tokenDoAdmin)) === 4, [
  await espera(tokenDaVera),
  await espera(tokenDoRui),
  await espera(tokenDoAdmin),
]);
const esperaDaCliente = await esperando(tokenDaAna);
conferir("para a cliente, com o token dela, a conta dá zero", esperaDaCliente.ok && r(esperaDaCliente) === 0, esperaDaCliente);

const lidoPelaVera = r(await lerEquipe(tokenDaVera, n1));
conferir("a vendedora abre o atendimento, só lendo", lidoPelaVera?.atendimento?.numero === n1 && lidoPelaVera.atendimento.cliente === "Ana Souza" && lidoPelaVera.atendimento.tem_conta === true && lidoPelaVera.mensagens.length === 2, lidoPelaVera);
const lidoPeloRui = await lerEquipe(tokenDoRui, n1);
conferir("o outro vendedor não abre", !lidoPeloRui.ok && lidoPeloRui.code === "P0002", lidoPeloRui);
conferir("o administrador abre qualquer um", (await lerEquipe(tokenDoAdmin, n1)).ok, await lerEquipe(tokenDoAdmin, n1));

// ------------------------------------------------------------ a equipe responde e a cliente lê
const resposta = await responderEquipe(tokenDaVera, n1, "  Mandei o boleto de novo, Ana.  ");
conferir("a vendedora responde", resposta.ok && r(resposta).situacao === "em_analise", resposta);
const mResposta = (await mensagensDo(n1)).at(-1);
conferir("a resposta sai limpa e com a autora", mResposta.de === "equipe" && mResposta.autor_id === vera && mResposta.texto === "Mandei o boleto de novo, Ana.", mResposta);
conferir("e acende a novidade para a cliente", (await linhaDo(n1)).ultima_de === "equipe" && (await temNovidade(n1)), await linhaDo(n1));
conferir("o respondido sai da conta dos que esperam", (await espera(tokenDaVera)) === 2, await espera(tokenDaVera));
const comAutor = r(await lerCliente(ana, n1));
conferir("a cliente vê o primeiro nome de quem respondeu", comAutor?.mensagens?.at(-1)?.autor === "Vera", comAutor?.mensagens);
conferir("ler apaga a novidade", !(await temNovidade(n1)), await linhaDo(n1));
const lido1 = await lidoEm(n1);
await lerCliente(ana, n1);
conferir("ler de novo, sem novidade, não grava nada", (await lidoEm(n1)) === lido1, [lido1, await lidoEm(n1)]);
const respostaDoRui = await responderEquipe(tokenDoRui, n1, "Intrometido");
conferir("o outro vendedor não responde", !respostaDoRui.ok && respostaDoRui.code === "P0002", respostaDoRui);

// ------------------------------------------------------------ resolver, reabrir e concluir
const vista = await ultimaDo(n1);
await responderCliente(ana, n1, "Recebi, obrigada!");
const resolverSemLer = await mudar(tokenDaVera, n1, "resolver", { ultima: vista });
conferir("resolver sem ter visto a mensagem nova da cliente é recusado (AT004)", !resolverSemLer.ok && resolverSemLer.code === "AT004", resolverSemLer);
conferir("a cliente escrevendo volta a esperar a equipe", (await espera(tokenDaVera)) === 3, await espera(tokenDaVera));
const resolverPeloRui = await mudar(tokenDoRui, n1, "resolver", { ultima: await ultimaDo(n1) });
conferir("o outro vendedor não resolve", !resolverPeloRui.ok && resolverPeloRui.code === "P0002", resolverPeloRui);
const resolver = await mudar(tokenDaVera, n1, "resolver", { ultima: await ultimaDo(n1) });
conferir("com a última mensagem vista, resolve", resolver.ok && r(resolver).situacao === "resolvido", resolver);
conferir("resolver acende a novidade para a cliente", await temNovidade(n1), await linhaDo(n1));
conferir("e o resolvido não espera a equipe", (await espera(tokenDaVera)) === 2, await espera(tokenDaVera));
const volta = await responderCliente(ana, n1, "Na verdade, o boleto veio com o valor errado.");
conferir("a cliente responde o resolvido e ele volta para análise", volta.ok && r(volta).situacao === "em_analise", volta);
conferir("e volta a esperar a equipe", (await espera(tokenDaVera)) === 3, await espera(tokenDaVera));
await mudar(tokenDaVera, n1, "resolver", { ultima: await ultimaDo(n1) });
const reabrir = await mudar(tokenDaVera, n1, "reabrir");
conferir("a equipe reabre o resolvido", reabrir.ok && r(reabrir).situacao === "em_analise", reabrir);
const reabrirDeNovo = await mudar(tokenDaVera, n1, "reabrir");
conferir("reabrir o que já está em análise: a situação mudou (AT003)", !reabrirDeNovo.ok && reabrirDeNovo.code === "AT003", reabrirDeNovo);
for (const [nome, extra] of [
  ["uma ação desconhecida", { acao: "apagar" }],
  ["sem ação", { acao: undefined }],
]) {
  const x = await daEquipe(tokenDaVera, "mudar_atendimento", { numero: n1, ...extra });
  conferir(`mudar com ${nome} é recusado (22023)`, !x.ok && x.code === "22023", x);
}
for (const [nome, extra] of [
  ["sem resumo", {}],
  ["com o resumo curto", { resumo: "Resolvido" }],
  ["com o resumo só de quebras", { resumo: "\n".repeat(12) }],
  ["com o resumo acima de 500", { resumo: "x".repeat(501) }],
]) {
  const x = await mudar(tokenDaVera, n1, "concluir", extra);
  conferir(`concluir ${nome} é recusado (22023)`, !x.ok && x.code === "22023", x);
}
const concluir = await mudar(tokenDaVera, n1, "concluir", { resumo: "  Boleto reemitido com o valor certo.  ", ultima: await ultimaDo(n1) });
conferir("conclui com o resumo", concluir.ok && r(concluir).situacao === "concluido", concluir);
const concluido = await linhaDo(n1);
conferir(
  "o concluído guarda o resumo limpo, quando e quem",
  concluido.situacao === "concluido" && concluido.resumo === "Boleto reemitido com o valor certo." && concluido.concluido_em !== null && concluido.concluido_por === vera,
  concluido,
);
const evConcluido = (await eventosDe(daAna.id)).at(-1);
conferir(
  "o histórico do pedido ganha a conclusão, com o resumo e a autora",
  evConcluido?.acao === "concluido" && evConcluido.numero === n1 && evConcluido.resumo === "Boleto reemitido com o valor certo." && evConcluido.autor_id === vera,
  evConcluido,
);
const vistoConcluido = r(await lerCliente(ana, n1));
conferir(
  "a cliente vê o concluído com o resumo e quem concluiu",
  vistoConcluido?.atendimento?.situacao === "concluido" && vistoConcluido.atendimento.resumo === "Boleto reemitido com o valor certo." && vistoConcluido.atendimento.concluido_por === "Vera",
  vistoConcluido?.atendimento,
);
const clienteNoConcluido = await responderCliente(ana, n1, "Mais uma coisa");
conferir("a cliente não escreve no concluído (AT001)", !clienteNoConcluido.ok && clienteNoConcluido.code === "AT001", clienteNoConcluido);
const equipeNoConcluido = await responderEquipe(tokenDaVera, n1, "Mais uma coisa");
conferir("a equipe também não (AT001)", !equipeNoConcluido.ok && equipeNoConcluido.code === "AT001", equipeNoConcluido);
for (const acao of ["resolver", "reabrir", "concluir"]) {
  const x = await mudar(tokenDaVera, n1, acao, { resumo: "Tentando mexer no concluído." });
  conferir(`${acao} o concluído: a situação mudou (AT003)`, !x.ok && x.code === "AT003", x);
}
const n6 = r(await abrirCliente(ana, daAna.numero, "pagamento", "Boleto de fevereiro", "Agora é o de fevereiro."));
conferir("com o de Pagamento concluído, abrir de novo com o mesmo motivo cria outro", n6 && n6.numero !== n1 && n6.existente === false, n6);

// ------------------------------------------------------------ a equipe chama o cliente pela negociação
const semArea = await abrirEquipe(tokenDaVera, semConta.id, "plano", "Sua cotação", "Oi, Caio!");
conferir("sem área do cliente, a equipe não abre atendimento (AT002)", !semArea.ok && semArea.code === "AT002", semArea);
const ruiNaDaVera = await abrirEquipe(tokenDoRui, daBia.id, "plano", "Sua cotação", "Oi, Bia!");
conferir("o vendedor não abre na negociação de outro", !ruiNaDaVera.ok && ruiNaDaVera.code === "P0002", ruiNaDaVera);
const pelaVera = await abrirEquipe(tokenDaVera, daBia.id, "troca", "  Plano Completo  ", "Bia, o Completo sai por menos este mês.");
const n7 = r(pelaVera)?.numero;
conferir("a vendedora abre na negociação dela, com a cliente na área", pelaVera.ok && r(pelaVera).existente === false, pelaVera);
const l7 = await linhaDo(n7);
conferir(
  "nasce aberto pela equipe, com a autora, sem esperar a equipe e com novidade para a cliente",
  l7?.aberto_por === "equipe" && l7.aberto_por_id === vera && l7.titulo === "Plano Completo" && l7.ultima_de === "equipe" && (await temNovidade(n7)),
  l7,
);
const ev7 = (await eventosDe(daBia.id)).at(-1);
conferir("o histórico conta a abertura pela equipe, com a autora", ev7?.acao === "aberto" && ev7.quem === "equipe" && ev7.autor_id === vera && ev7.motivo === "troca", ev7);
const listaBia = r(await listaCliente(bia));
conferir("a cliente vê na lista dela o que a vendedora abriu", mesmos(listaBia?.map((x) => x.numero) ?? [], [n5, n7]), listaBia);
const pelaAdmin = await abrirEquipe(tokenDoAdmin, daAnaComORui.id, "plano", "Revisão do plano", "Ana, podemos revisar o seu plano?");
const n8 = r(pelaAdmin)?.numero;
conferir("o administrador abre em qualquer negociação", pelaAdmin.ok && typeof n8 === "number", pelaAdmin);
for (const [nome, negociacao, codigo] of [
  ["com uma negociação que não é uuid", "nao-e-uuid", "22023"],
  ["com uma negociação que não existe", randomUUID(), "P0002"],
]) {
  const x = await abrirEquipe(tokenDaVera, negociacao, "plano", "Sua cotação", "Oi");
  conferir(`a equipe abrir ${nome} é recusado (${codigo})`, !x.ok && x.code === codigo, x);
}

// ------------------------------------------------------------ RF53: o cliente cancelou pela área
const aviso = await servidor("avisar_cancelamento", { conta: ana, pedido: daAnaComORui.numero, texto: "A cliente cancelou a proteção pela área dela. Vale até 25/01/2027." });
const n9 = r(aviso)?.numero;
conferir("cancelar pela área abre um atendimento de Cancelamento", aviso.ok && r(aviso).existente === false, aviso);
const l9 = await linhaDo(n9);
conferir(
  "com título fixo, aberto pelo sistema e esperando o consultor",
  l9?.motivo === "cancelamento" && l9.titulo === "Cancelamento da proteção" && l9.aberto_por === "sistema" && l9.aberto_por_id === null && l9.ultima_de === "sistema",
  l9,
);
const m9 = await mensagensDo(n9);
conferir("a mensagem é do sistema, sem autor", m9.length === 1 && m9[0].de === "sistema" && m9[0].autor_id === null, m9);
conferir("o consultor do pedido vê o aviso entre os que esperam", (await espera(tokenDoRui)) === 2, await espera(tokenDoRui));
const aviso2 = await servidor("avisar_cancelamento", { conta: ana, pedido: daAnaComORui.numero, texto: "Segundo aviso." });
conferir("um segundo aviso entra no mesmo atendimento", aviso2.ok && r(aviso2).numero === n9 && r(aviso2).existente === true, aviso2);
const avisoAlheio = await servidor("avisar_cancelamento", { conta: bia, pedido: daAnaComORui.numero, texto: "Intrusa" });
conferir("o aviso só vale para o pedido da própria conta", !avisoAlheio.ok && avisoAlheio.code === "P0002", avisoAlheio);

// ------------------------------------------------------------ a conversa longa
const id4 = (await linhaDo(n4)).id;
await db.query(`insert into public.atendimento_mensagens (atendimento_id, de, texto) select $1, 'cliente', 'mensagem ' || g from generate_series(1, 305) g`, [id4]);
const longa = r(await lerEquipe(tokenDoRui, n4));
conferir(
  "a conversa traz as 300 mensagens mais novas, em ordem",
  longa?.mensagens?.length === 300 && longa.mensagens[0].texto === "mensagem 6" && longa.mensagens.at(-1).texto === "mensagem 305",
  [longa?.mensagens?.length, longa?.mensagens?.[0]?.texto, longa?.mensagens?.at(-1)?.texto],
);
const ordem = r(await listaEquipe(tokenDoAdmin));
const primeiraQueNaoEspera = ordem.findIndex((x) => !x.espera);
conferir("na lista da equipe, quem espera vem primeiro", primeiraQueNaoEspera > 0 && ordem.slice(primeiraQueNaoEspera).every((x) => !x.espera), ordem.map((x) => [x.numero, x.espera]));

// ------------------------------------------------------------ as portas fechadas
const doCliente = {
  atendimentos_do_cliente: [`select public.atendimentos_do_cliente($1::uuid)`, [ana]],
  atendimento_do_cliente: [`select public.atendimento_do_cliente($1::jsonb)`, [JSON.stringify({ conta: ana, numero: n3 })]],
  abrir_atendimento_do_cliente: [`select public.abrir_atendimento_do_cliente($1::jsonb)`, [JSON.stringify({ ...BASE, titulo: "Intrusa" })]],
  responder_atendimento_do_cliente: [`select public.responder_atendimento_do_cliente($1::jsonb)`, [JSON.stringify({ conta: ana, numero: n3, texto: "Intrusa" })]],
  avisar_cancelamento: [`select public.avisar_cancelamento($1::jsonb)`, [JSON.stringify({ conta: ana, pedido: daAna.numero, texto: "Intrusa" })]],
};
for (const [papel, token, quem] of [
  ["anon", {}, "sem login"],
  ["authenticated", tokenDaAna, "a cliente, com o token dela,"],
  ["authenticated", tokenDoAdmin, "o administrador"],
]) {
  for (const [nome, [sql, params]] of Object.entries(doCliente)) {
    const x = await como(papel, token, sql, params);
    conferir(`${quem} não chama ${nome} direto`, !x.ok && x.code === "42501", x);
  }
}
const daEquipeSql = {
  atendimentos_da_equipe: [`select public.atendimentos_da_equipe('{}'::jsonb)`, []],
  atendimento_da_equipe: [`select public.atendimento_da_equipe($1::bigint)`, [n3]],
  abrir_atendimento_da_equipe: [`select public.abrir_atendimento_da_equipe($1::jsonb)`, [JSON.stringify({ negociacao: daAna.id, motivo: "outro", titulo: "Intrusa", texto: "Intrusa" })]],
  responder_atendimento_da_equipe: [`select public.responder_atendimento_da_equipe($1::jsonb)`, [JSON.stringify({ numero: n3, texto: "Intrusa" })]],
  mudar_atendimento: [`select public.mudar_atendimento($1::jsonb)`, [JSON.stringify({ numero: n3, acao: "resolver" })]],
};
for (const [nome, [sql, params]] of Object.entries(daEquipeSql)) {
  const pelaCliente = await como("authenticated", tokenDaAna, sql, params);
  conferir(`a cliente, com o token dela, não usa ${nome}`, !pelaCliente.ok && pelaCliente.code === "42501", pelaCliente);
  const semLogin = await como("anon", {}, sql, params);
  conferir(`sem login, nem chama ${nome}`, !semLogin.ok && semLogin.code === "42501", semLogin);
}
const contaSemLogin = await como("anon", {}, `select public.atendimentos_esperando()`);
conferir("sem login, nem conta os que esperam", !contaSemLogin.ok && contaSemLogin.code === "42501", contaSemLogin);
const id3 = (await linhaDo(n3)).id;
for (const [nome, sql, params] of [
  ["privado.abrir_ou_continuar", `select privado.abrir_ou_continuar($1, 'outro', 'Intrusa', 'Intrusa', 'equipe', $2)`, [daAna.id, vera]],
  ["privado.escrever_no_atendimento", `select privado.escrever_no_atendimento($1, 'cliente', null, 'Fingindo ser a cliente')`, [id3]],
  ["privado.atendimento_em_json", `select privado.atendimento_em_json($1)`, [id3]],
]) {
  const x = await como("authenticated", tokenDoAdmin, sql, params);
  conferir(`nem o administrador chama ${nome}`, !x.ok && x.code === "42501", x);
}
const diretas = {
  "inserir atendimento": [`insert into public.atendimentos (negociacao_id, motivo, titulo, aberto_por, ultima_de) values ($1, 'outro', 'Intruso', 'cliente', 'cliente')`, [daAna.id]],
  "mudar a situação": [`update public.atendimentos set situacao = 'resolvido'`, []],
  "apagar atendimento": [`delete from public.atendimentos`, []],
  "esvaziar os atendimentos": [`truncate public.atendimentos cascade`, []],
  "inserir mensagem": [`insert into public.atendimento_mensagens (atendimento_id, de, texto) values ($1, 'cliente', 'Fingindo')`, [id3]],
  "mudar mensagem": [`update public.atendimento_mensagens set texto = 'Trocado'`, []],
  "apagar mensagem": [`delete from public.atendimento_mensagens`, []],
  "esvaziar as mensagens": [`truncate public.atendimento_mensagens`, []],
};
for (const [nome, [sql, params]] of Object.entries(diretas)) {
  for (const [papel, token, quem] of [
    ["authenticated", tokenDoAdmin, "o administrador"],
    ["authenticated", tokenDaAna, "a cliente"],
    ["anon", {}, "sem login"],
  ]) {
    const x = await como(papel, token, sql, params);
    conferir(`${quem} não consegue ${nome} direto`, !x.ok && x.code === "42501", x);
  }
}
const veraLe = await como("authenticated", tokenDaVera, `select numero from public.atendimentos`);
conferir("a vendedora lê direto só os das negociações dela", veraLe.ok && mesmos(veraLe.rows.map((x) => Number(x.numero)), [n1, n3, n5, n6.numero, n7]), veraLe.rows);
const ruiLe = await como(
  "authenticated",
  tokenDoRui,
  `select count(*)::int as n from public.atendimento_mensagens m join public.atendimentos a on a.id = m.atendimento_id where a.negociacao_id = $1`,
  [daAna.id],
);
conferir("o outro vendedor não lê as mensagens dos atendimentos dela", ruiLe.ok && ruiLe.rows[0].n === 0, ruiLe);
const anaLe = await como("authenticated", tokenDaAna, `select (select count(*) from public.atendimentos)::int as a, (select count(*) from public.atendimento_mensagens)::int as m`);
conferir("a cliente não lê nada direto: ela lê pelo servidor", anaLe.ok && anaLe.rows[0].a === 0 && anaLe.rows[0].m === 0, anaLe);
const anonLe = await como("anon", {}, `select count(*) from public.atendimentos`);
conferir("sem login, nem lê", !anonLe.ok && anonLe.code === "42501", anonLe);

// ------------------------------------------------------------ as regras que o próprio banco guarda
for (const [nome, sql, params, codigo] of [
  ["dois abertos com o mesmo motivo no mesmo pedido", `insert into public.atendimentos (negociacao_id, motivo, titulo, aberto_por, ultima_de) values ($1, 'plano', 'Duplicado', 'cliente', 'cliente')`, [daAna.id], "23505"],
  ["concluído sem resumo", `update public.atendimentos set situacao = 'concluido' where numero = $1`, [n3], "23514"],
  ["mensagem da equipe sem autor", `insert into public.atendimento_mensagens (atendimento_id, de, texto) values ($1, 'equipe', 'Sem autor')`, [id3], "23514"],
  ["mensagem do cliente com autor", `insert into public.atendimento_mensagens (atendimento_id, de, autor_id, texto) values ($1, 'cliente', $2, 'Com autor')`, [id3, vera], "23514"],
]) {
  const x = await tentar(sql, params);
  conferir(`o banco recusa ${nome} (${codigo})`, !x.ok && x.code === codigo, x);
}
const intrusos = await um(
  `select (select count(*) from public.atendimentos where titulo in ('Intruso', 'Intrusa', 'Duplicado'))::int as a,
          (select count(*) from public.atendimento_mensagens where texto in ('Intrusa', 'Fingindo', 'Fingindo ser a cliente', 'Trocado', 'Me intrometendo', 'Intrometido', 'Mais uma coisa'))::int as m,
          (select count(*) from public.atendimentos)::int as total`,
);
conferir("nada do que foi recusado ficou gravado", intrusos.a === 0 && intrusos.m === 0 && intrusos.total === 8, intrusos);

console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo conferido");
process.exit(falhas ? 1 : 0);
