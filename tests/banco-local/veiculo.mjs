// RF47 (26/12) no banco: o cliente corrige ou informa o veículo pela área dele, num Postgres na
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
const ana = randomUUID();
const bia = randomUUID();
await db.query(
  `insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
    ($1, 'v@x.example', '{}', '{}'),
    ($2, 'ana@cliente.example', '{"tipo":"cliente"}', '{"nome":"Ana"}'),
    ($3, 'bia@cliente.example', '{"tipo":"cliente"}', '{}')`,
  [vendedor, ana, bia],
);
await db.query(`insert into public.perfis (id, nome, email, whatsapp, papel, base_id) values ($1, 'Vera Vendedora', 'v@x.example', '11999990000', 'vendedor', 'sp')`, [vendedor]);

// O de exemplo da cotação: os dois de exemplo nascem no mesmo instante, e a ordem pela data não decide
const formulario = await um(`select id, endereco from public.formularios where endereco = 'cotacao'`);
const etapa = (c, e, extra = {}) => tentar(`select public.registrar_etapa($1::jsonb)`, [JSON.stringify({ conversa: c, etapa: e, ...extra })]);
const ARROW = { tipo: "caminhao", marca: "ARROW", modelo: "2 Urban Cargo 85 7m³", ano_modelo: 2027, valor_fipe_centavos: 25_000_000 };
const STRADA = { tipo: "carro", marca: "Fiat", modelo: "Strada Freedom 1.3", ano_modelo: 2023, valor_fipe_centavos: 9_876_500 };

/** Um pedido pela conversa, na conta dada, com ou sem o veículo */
async function pedido(conta, veiculo = {}) {
  const c = (await um(`select public.iniciar_conversa($1) as c`, [formulario.endereco])).c;
  for (const [e, extra] of [["acordo"], ["nome", { nome: "Ana Souza" }], ["celular", { celular: "11988887777" }]]) await etapa(c, e, extra);
  await db.query(`update public.conversas set iniciada_em = now() - interval '1 minute' where id = $1`, [c]);
  const p = { conversa: c, cliente_nome: "Ana Souza", cliente_celular: "11988887777", cliente_email: "ana@cliente.example", uf: "SP", conta_id: conta, ...veiculo };
  const n = (await um(`select public.receber_formulario($1::jsonb) as r`, [JSON.stringify(p)])).r.negociacao;
  return { id: n.id, numero: Number(n.numero) };
}
let tokens = 0;
const cotacao = (negociacao, status) =>
  um(
    `insert into public.cotacoes (token, chave, negociacao_id, criado_por, status, data, valida_ate, mensalidade_centavos, retrato)
     values ($1, gen_random_uuid(), $2, $3, $4, current_date, case when $4 = 'ok' then current_date + 10 end, null, '{}') returning id`,
    [`token-do-teste-com-mais-de-22-caracteres-${++tokens}`, negociacao, vendedor, status],
  );
const corrigir = (conta, numero, veiculo) => tentar(`select public.corrigir_veiculo_do_cliente($1::jsonb) as r`, [JSON.stringify({ conta, numero, ...veiculo })]);
const linha = (id) => um(`select tipo, marca, modelo, ano_modelo, valor_fipe_centavos, etapa_id from public.negociacoes where id = $1`, [id]);
const eventos = async (id, tipo) =>
  (await db.query(`select detalhe, autor_id from public.negociacao_eventos where negociacao_id = $1 and tipo = $2 order by id`, [id, tipo])).rows;

// ------------------------------------------------------------ fora da tabela: o cliente corrige
const fora = await pedido(ana, ARROW);
await cotacao(fora.id, "fora_da_tabela");
const r1 = await corrigir(ana, fora.numero, STRADA);
const v1 = r1.ok ? r1.rows[0].r : null;
conferir("fora da tabela: o cliente corrige o veículo", r1.ok && v1.mudou === true && v1.corrigido === true, r1);
conferir("devolve o primeiro nome do vendedor e quem cota, com a base", v1?.vendedor === "Vera" && v1?.autor?.id === vendedor && v1?.autor?.base_id === "sp", v1);
conferir("devolve a negociação já com o veículo novo, para cotar", v1?.negociacao?.marca === "Fiat" && v1?.negociacao?.valor_fipe_centavos === 9_876_500, v1?.negociacao);
const depois = await linha(fora.id);
conferir(
  "o veículo novo fica gravado inteiro",
  depois.tipo === "carro" && depois.marca === "Fiat" && depois.modelo === "Strada Freedom 1.3" && depois.ano_modelo === 2023 && Number(depois.valor_fipe_centavos) === 9_876_500,
  depois,
);
const editadas = await eventos(fora.id, "editada");
const detalhe = editadas[0] ? JSON.parse(editadas[0].detalhe) : null;
conferir("o histórico ganha um evento, sem autor", editadas.length === 1 && editadas[0].autor_id === null, editadas);
conferir(
  "o evento conta de que veículo para qual",
  detalhe?.quem === "cliente" && detalhe?.acao === "veiculo" && detalhe?.de?.marca === "ARROW" && detalhe?.de?.ano_modelo === 2027 && detalhe?.para?.modelo === "Strada Freedom 1.3",
  detalhe,
);

const igual = await corrigir(ana, fora.numero, STRADA);
conferir("o mesmo veículo, com o mesmo valor, não grava nada", igual.ok && igual.rows[0].r.mudou === false && igual.rows[0].r.vendedor === "Vera", igual);
conferir("e não entra no histórico", (await eventos(fora.id, "editada")).length === 1, await eventos(fora.id, "editada"));
const outroValor = await corrigir(ana, fora.numero, { ...STRADA, valor_fipe_centavos: 9_900_000 });
conferir("o mesmo veículo com o valor do mês novo conta como mudança", outroValor.ok && outroValor.rows[0].r.mudou === true, outroValor);

// ------------------------------------------------------------ a cotação da área do cliente
const gravar = (negociacao, origem, status = "ok", retrato = {}) =>
  tentar(`select * from public.gravar_cotacao($1::jsonb)`, [
    JSON.stringify({
      token: `token-gravado-com-mais-de-22-caracteres-${++tokens}`, chave: randomUUID(), negociacao_id: negociacao, criado_por: vendedor, status,
      data: "2026-12-26", valida_ate: status === "ok" ? "2027-01-05" : null, mensalidade_centavos: null, retrato, ...(origem && { origem }),
    }),
  ]);
// Duas abas: a cotação da primeira correção chega depois da segunda, com um veículo que já não é o do pedido
const STRADA_HOJE = { ...STRADA, valor_fipe_centavos: 9_900_000 };
const cotacoesDe = async (id) => Number((await um(`select count(*) as n from public.cotacoes where negociacao_id = $1`, [id])).n);
const antes = await cotacoesDe(fora.id);
for (const [nome, veiculo] of [
  ["com o valor da FIPE de antes", STRADA],
  ["com outro ano", { ...STRADA_HOJE, ano_modelo: 2022 }],
  ["com outro modelo", { ...STRADA_HOJE, modelo: "Strada Volcano 1.3" }],
  ["com outra marca", { ...STRADA_HOJE, marca: "GM - Chevrolet" }],
  ["com outro tipo", { ...STRADA_HOJE, tipo: "moto" }],
  ["sem o veículo no retrato", undefined],
]) {
  const r = await gravar(fora.id, "area", "ok", veiculo ? { veiculo } : {});
  conferir(`a cotação da área ${nome} não entra: VC002`, !r.ok && r.code === "VC002", r);
}
conferir("e nenhuma dessas cotações fica gravada", (await cotacoesDe(fora.id)) === antes, await cotacoesDe(fora.id));
const g1 = await gravar(fora.id, "area", "ok", { veiculo: { ...STRADA_HOJE, placa: null, uf: "SP" } });
const cotou = (await eventos(fora.id, "cotacao")).at(-1);
conferir("a cotação da área do cliente entra no histórico como dela, sem autor", g1.ok && cotou?.detalhe === "area" && cotou?.autor_id === null, { g1, cotou });
const comProposta = await corrigir(ana, fora.numero, ARROW);
conferir("com proposta, o cliente já não corrige: VC001", !comProposta.ok && comProposta.code === "VC001", comProposta);

const outroPedido = await pedido(bia, ARROW);
for (const [origem, esperado, autor] of [["site", "site", null], [undefined, null, vendedor], ["qualquer", null, vendedor]]) {
  await gravar(outroPedido.id, origem, "fora_da_tabela");
  const e = (await eventos(outroPedido.id, "cotacao")).at(-1);
  conferir(`gravar_cotacao com origem ${origem ?? "nenhuma"}: detalhe ${esperado}, autor ${autor ? "o vendedor" : "nenhum"}`, e?.detalhe === esperado && e?.autor_id === autor, e);
}

// ------------------------------------------------------------ só antes de qualquer dinheiro
const comPix = await pedido(ana, ARROW);
const proposta = await cotacao(comPix.id, "ok");
const pix = await um(
  `insert into public.cobrancas (negociacao_id, tipo, cotacao_id, plano, plano_nome, mensalidade_centavos, asaas_id, valor_centavos, vencimento, status, link)
   values ($1, 'primeira', $2, 'essencial', 'Essencial', 24805, 'pay_veiculo1', 29805, current_date + 2, 'pendente', 'https://sandbox.asaas.com/i/v1') returning id`,
  [comPix.id, proposta.id],
);
// O consultor cotou de novo, com outro veículo, e saiu fora da tabela
await cotacao(comPix.id, "fora_da_tabela");
for (const status of ["pendente", "paga", "vencida", "estornada"]) {
  await db.query(`update public.cobrancas set status = $2, paga_em = case when $2 in ('paga', 'estornada') then now() end where id = $1`, [pix.id, status]);
  const r = await corrigir(ana, comPix.numero, STRADA);
  conferir(`com uma cobrança ${status}, não corrige: VC001`, !r.ok && r.code === "VC001", r);
}
await db.query(`update public.cobrancas set status = 'cancelada', paga_em = null where id = $1`, [pix.id]);
const soCancelada = await corrigir(ana, comPix.numero, STRADA);
conferir("só com a cobrança cancelada, corrige", soCancelada.ok && soCancelada.rows[0].r.mudou === true, soCancelada);

const comMensalidade = await pedido(ana, ARROW);
await cotacao(comMensalidade.id, "fora_da_tabela");
await db.query(`insert into public.assinaturas (negociacao_id, asaas_id, plano_nome, valor_centavos, primeiro_vencimento) values ($1, 'sub_veiculo1', 'Essencial', 24805, current_date + 30)`, [
  comMensalidade.id,
]);
const r2 = await corrigir(ana, comMensalidade.numero, STRADA);
conferir("com mensalidade, não corrige: VC001", !r2.ok && r2.code === "VC001", r2);

// ------------------------------------------------------------ só numa etapa aberta
const encerrado = await pedido(ana, ARROW);
await cotacao(encerrado.id, "fora_da_tabela");
const etapaAntes = (await linha(encerrado.id)).etapa_id;
for (const tipo of ["perdida", "ganha"]) {
  await db.query(
    `update public.negociacoes g set etapa_id = e.id, motivo_perda = case when $2 = 'perdida' then 'Achou mais barato' end
     from public.etapas e where g.id = $1 and e.pipeline_id = g.pipeline_id and e.tipo = $2`,
    [encerrado.id, tipo],
  );
  const r = await corrigir(ana, encerrado.numero, STRADA);
  conferir(`numa etapa ${tipo}, não corrige: VC001`, !r.ok && r.code === "VC001", r);
}
await db.query(`update public.negociacoes set etapa_id = $2, motivo_perda = null where id = $1`, [encerrado.id, etapaAntes]);
const reaberto = await corrigir(ana, encerrado.numero, STRADA);
conferir("de volta a uma etapa aberta, corrige", reaberto.ok && reaberto.rows[0].r.mudou === true, reaberto);

// ------------------------------------------------------------ informar o veículo
const semVeiculo = await pedido(ana);
const informou = await corrigir(ana, semVeiculo.numero, STRADA);
conferir("sem veículo e sem cotação: o cliente informa", informou.ok && informou.rows[0].r.mudou === true && informou.rows[0].r.corrigido === false, informou);
const informado = JSON.parse((await eventos(semVeiculo.id, "editada"))[0]?.detalhe ?? "null");
conferir("o evento de quem informou não tem veículo de antes", informado?.de === null && informado?.para?.marca === "Fiat", informado);
const esperandoConsultor = await pedido(ana, ARROW);
const r3 = await corrigir(ana, esperandoConsultor.numero, STRADA);
conferir("com o veículo e sem cotação, quem completa é o consultor: VC001", !r3.ok && r3.code === "VC001", r3);

// ------------------------------------------------------------ só o pedido da própria conta
const daBia = await corrigir(ana, outroPedido.numero, STRADA);
conferir("o número de um pedido de outra conta não acha nada: P0002", !daBia.ok && daBia.code === "P0002", daBia);
const contaQualquer = await corrigir(randomUUID(), fora.numero, STRADA);
conferir("conta que não existe não acha nada: P0002", !contaQualquer.ok && contaQualquer.code === "P0002", contaQualquer);
conferir("o veículo do pedido da outra conta continua o mesmo", (await linha(outroPedido.id)).marca === "ARROW", await linha(outroPedido.id));

// ------------------------------------------------------------ o que chega precisa estar inteiro
const numeroBom = semVeiculo.numero;
const ruins = {
  "tipo que não existe": { ...STRADA, tipo: "aviao" },
  "sem tipo": { ...STRADA, tipo: undefined },
  "marca vazia": { ...STRADA, marca: "   " },
  "marca comprida demais": { ...STRADA, marca: "x".repeat(121) },
  "modelo vazio": { ...STRADA, modelo: "" },
  "ano com letras": { ...STRADA, ano_modelo: "abc" },
  "ano de 5 dígitos": { ...STRADA, ano_modelo: 20231 },
  "ano antigo demais": { ...STRADA, ano_modelo: 1800 },
  "valor negativo": { ...STRADA, valor_fipe_centavos: -5 },
  "valor com expoente": { ...STRADA, valor_fipe_centavos: "1e3" },
  "valor com vírgula": { ...STRADA, valor_fipe_centavos: 98765.4 },
};
for (const [nome, veiculo] of Object.entries(ruins)) {
  const r = await corrigir(ana, numeroBom, veiculo);
  conferir(`${nome}: 22023`, !r.ok && r.code === "22023", r);
}
for (const [nome, conta, numero] of [["conta que não é uuid", "'; drop table x; --", numeroBom], ["número zero", ana, 0], ["número com letras", ana, "1 or 1=1"]]) {
  const r = await corrigir(conta, numero, STRADA);
  conferir(`${nome}: 22023`, !r.ok && r.code === "22023", r);
}

// ------------------------------------------------------------ só o servidor chama
const tokenDaAna = { sub: ana, role: "authenticated", app_metadata: { tipo: "cliente" } };
for (const [papel, claims] of [["anon", {}], ["authenticated", tokenDaAna]]) {
  const r = await como(papel, claims, `select public.corrigir_veiculo_do_cliente($1::jsonb)`, [JSON.stringify({ conta: ana, numero: fora.numero, ...ARROW })]);
  conferir(`${papel} não chama a correção`, !r.ok && r.code === "42501", r);
}

console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo conferido");
process.exit(falhas ? 1 : 0);
