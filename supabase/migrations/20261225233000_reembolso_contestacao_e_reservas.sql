-- Revisão de segurança do cartão, do cancelamento e da troca de plano (RF48 a RF50), com o de
-- acordo do Gabriel em 25/12:
-- * Uma operação no Asaas por venda de cada vez. Programar a mensalidade, trocar de plano e cancelar
--   reservam a venda antes de falar com o Asaas e só gravam com a reserva: dois pedidos ao mesmo
--   tempo não se cruzam, e a mensalidade não sai em dobro.
-- * A troca de plano fica pedida: o plano novo vale quando a primeira mensalidade no valor novo é
--   paga. Até lá vale o plano de hoje. Um pedido novo substitui o anterior, e dá para desistir.
-- * Direito de arrependimento: cancelada em até 7 dias do primeiro pagamento, a proteção acaba no
--   dia, e o servidor devolve o pagamento pelo Asaas antes de gravar.
-- * A contestação do cartão (o cliente pede ao banco do cartão para desfazer o pagamento) entra no
--   histórico e na inadimplência. Se o banco do cartão der razão à Pantrex, ela sai.
-- * A devolução que o Asaas não conseguiu fazer entra no histórico da venda.
-- * As tabelas de privado ligam o RLS, como privado.acessos: só as funções do servidor as usam.

-- ------------------------------------------------------------ a reserva da venda no Asaas
create table privado.reservas_no_asaas (
  negociacao_id uuid primary key references public.negociacoes on delete cascade,
  operacao text not null check (operacao in ('programar', 'trocar', 'desfazer', 'cancelar')),
  reserva uuid not null default gen_random_uuid(),
  reservada_em timestamptz not null default now()
);
alter table privado.reservas_no_asaas enable row level security;
revoke all on privado.reservas_no_asaas from public, anon, authenticated;
-- O IP do cartão também: só as funções do servidor leem e gravam
alter table privado.ip_do_cartao enable row level security;
revoke all on privado.ip_do_cartao from anon, authenticated;

-- Reserva a venda para uma operação no Asaas. Null: outra operação desta venda está no Asaas agora.
-- Cada chamada ao Asaas espera no máximo 15 segundos: uma reserva de mais de 5 minutos é de um
-- pedido que morreu no meio, e dá lugar à nova.
create function public.reservar_no_asaas(p_negociacao uuid, p_operacao text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r uuid;
begin
  perform 1 from public.negociacoes where id = p_negociacao for update;
  if not found then raise exception 'negociação não encontrada' using errcode = 'no_data_found'; end if;
  delete from privado.reservas_no_asaas where negociacao_id = p_negociacao and reservada_em < now() - interval '5 minutes';
  insert into privado.reservas_no_asaas (negociacao_id, operacao) values (p_negociacao, p_operacao)
    on conflict (negociacao_id) do nothing
    returning reserva into r;
  return r;
end $$;

-- A operação acabou ou desistiu (o Asaas recusou, ou caiu): a venda fica livre. Repetir não faz mal.
create function public.liberar_no_asaas(p_negociacao uuid, p_reserva uuid) returns void
language sql security definer set search_path = '' as $$
  delete from privado.reservas_no_asaas where negociacao_id = p_negociacao and reserva = p_reserva
$$;

-- Dentro da gravação, com a venda já travada: a reserva tem de ser a desta operação, e acaba aqui.
-- Sem reserva (o site publicado antes desta versão), segue como antes.
-- PX005: a reserva venceu ou é de outra operação.
create function privado.usar_reserva(p_negociacao uuid, p_reserva uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_reserva is null then return; end if;
  delete from privado.reservas_no_asaas where negociacao_id = p_negociacao and reserva = p_reserva;
  if not found then raise exception 'a reserva desta operação venceu' using errcode = 'PX005'; end if;
end $$;

-- ------------------------------------------------------------ as colunas novas
alter table public.cobrancas
  -- O cliente pediu ao banco do cartão para desfazer o pagamento. Null: nenhuma contestação aberta
  add column contestada_em timestamptz,
  add constraint contestacao_so_no_pago check (contestada_em is null or status in ('paga', 'estornada'));

alter table public.assinaturas
  -- RF50: a troca pedida, que vale quando a primeira mensalidade no valor novo é paga
  add column troca_plano text check (char_length(troca_plano) <= 80),
  add column troca_plano_nome text check (char_length(troca_plano_nome) <= 120),
  add column troca_valor_centavos bigint check (troca_valor_centavos > 0),
  add column troca_cotacao_id uuid references public.cotacoes on delete restrict,
  add column troca_pedida_em timestamptz,
  add column troca_quem text check (troca_quem in ('cliente', 'equipe')),
  add column troca_autor uuid references public.perfis on delete restrict,
  -- RF49: o que voltou para o cliente no cancelamento em até 7 dias
  add column reembolso_centavos bigint check (reembolso_centavos > 0),
  add constraint troca_inteira check (
    (troca_plano is null and troca_plano_nome is null and troca_valor_centavos is null and troca_cotacao_id is null
      and troca_pedida_em is null and troca_quem is null and troca_autor is null)
    or (troca_plano_nome is not null and troca_valor_centavos is not null and troca_pedida_em is not null and troca_quem is not null
      and (troca_quem = 'cliente') = (troca_autor is null))
  ),
  add constraint reembolso_so_no_cancelamento check (reembolso_centavos is null or cancelada_em is not null);
create index on public.assinaturas (troca_cotacao_id) where troca_cotacao_id is not null;
create index on public.assinaturas (troca_autor) where troca_autor is not null;

-- ------------------------------------------------------------ a inadimplência
-- O caso tem o que cobrar: mensalidade vencida ou pagamento contestado no cartão. A contestação
-- perdida (o banco do cartão devolveu o dinheiro ao cliente) continua contando: o caso só sai pela
-- mão da equipe
create function privado.caso_tem_pendencia(p_caso uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.cobrancas
    where caso_id = p_caso and (status = 'vencida' or contestada_em is not null)
  )
$$;

-- RF45: o caso aberto desta venda, ou um novo na pipeline que recebe as vencidas. A cobrança entra
-- nele. motivo: 'vencida' ou 'contestado'. Sem pipeline para as vencidas, nada acontece.
create function privado.caso_de_inadimplencia(c public.cobrancas, motivo text, out o_caso uuid, out o_novo boolean)
language plpgsql security definer set search_path = '' as $$
declare
  caso public.negociacoes;
  destino public.etapas;
  venda public.negociacoes;
begin
  o_novo := false;
  select g.* into caso from public.negociacoes g join public.etapas e on e.id = g.etapa_id
    where g.venda_id = c.negociacao_id and e.tipo = 'aberta'
    order by g.criado_em desc limit 1
    for update of g;
  if caso.id is null then
    select e.* into destino from public.pipelines pp join public.etapas e on e.id = pp.etapa_ao_vencer
      where not pp.arquivada and e.tipo = 'aberta';
    if destino.id is null then return; end if;
    select * into venda from public.negociacoes where id = c.negociacao_id;
    insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, venda_id, asaas_cliente, cliente_nome, cliente_celular,
        cliente_email, placa, tipo, marca, modelo, ano_modelo, valor_fipe_centavos, uf)
      values (venda.vendedor_id, destino.pipeline_id, destino.id, venda.id, venda.asaas_cliente, venda.cliente_nome,
        venda.cliente_celular, venda.cliente_email, venda.placa, venda.tipo, venda.marca, venda.modelo, venda.ano_modelo,
        venda.valor_fipe_centavos, venda.uf)
      returning * into caso;
    insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
      values (caso.id, 'pagamento',
        (jsonb_build_object('acao', 'aberto', 'venda', venda.numero, 'valor', c.valor_centavos, 'vencimento', c.vencimento)
          || case when motivo = 'contestado' then jsonb_build_object('motivo', 'contestado', 'tipo', c.tipo) else '{}'::jsonb end)::text);
    o_novo := true;
  else
    insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
      values (caso.id, 'pagamento',
        jsonb_build_object('acao', case when motivo = 'contestado' then 'contestado' else 'vencido' end,
          'tipo', c.tipo, 'valor', c.valor_centavos, 'vencimento', c.vencimento)::text);
    update public.negociacoes set atualizado_em = now() where id = caso.id;
  end if;
  update public.cobrancas set caso_id = caso.id where id = c.id;
  o_caso := caso.id;
end $$;

-- ------------------------------------------------------------ a mensalidade programada
-- Igual à anterior: com a troca pedida, a mensalidade no valor novo já é do plano novo
create or replace function privado.mensalidade_vista(a public.assinaturas, pg jsonb) returns public.cobrancas
language plpgsql security definer set search_path = '' as $$
declare
  c public.cobrancas;
  valor bigint := round((pg->>'value')::numeric * 100)::bigint;
begin
  insert into public.cobrancas (negociacao_id, tipo, forma, plano_nome, asaas_id, valor_centavos, vencimento, link)
    values (a.negociacao_id, 'mensalidade', a.forma,
      case when a.troca_valor_centavos = valor then a.troca_plano_nome else a.plano_nome end,
      pg->>'id', valor, (pg->>'dueDate')::date, case when pg->>'invoiceUrl' ~ '^https://' then left(pg->>'invoiceUrl', 300) end)
    on conflict (asaas_id) do nothing
    returning * into c;
  if c.id is null then select * into c from public.cobrancas where asaas_id = pg->>'id' for update; end if;
  return c;
end $$;

-- Igual à anterior, com a reserva: só grava quem reservou a venda para programar, e duas tentativas
-- ao mesmo tempo não deixam duas assinaturas no Asaas
create or replace function public.registrar_assinatura(p jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  a public.assinaturas;
  pg jsonb;
begin
  perform 1 from public.negociacoes where id = n for update;
  perform privado.usar_reserva(n, nullif(p->>'reserva', '')::uuid);
  insert into public.assinaturas (negociacao_id, asaas_id, plano_nome, valor_centavos, primeiro_vencimento, forma, plano, cotacao_id,
      cartao_bandeira, cartao_final, automatica)
    values (n, p->>'asaas_id', p->>'plano_nome', (p->>'valor_centavos')::bigint, (p->>'primeiro_vencimento')::date,
      coalesce(p->>'forma', 'pix'), p->>'plano', (p->>'cotacao_id')::uuid,
      case when p->>'cartao_bandeira' ~ '^[A-Z_]{2,30}$' then p->>'cartao_bandeira' end,
      case when p->>'cartao_final' ~ '^[0-9]{4}$' then p->>'cartao_final' end,
      coalesce((p->>'automatica')::boolean, false))
    on conflict (negociacao_id) do nothing
    returning * into a;
  if a.negociacao_id is null then return false; end if;
  delete from privado.ip_do_cartao i using public.cobrancas c where c.id = i.cobranca_id and c.negociacao_id = n;
  delete from privado.ip_do_cartao where criado_em < now() - interval '7 days';
  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
    values (n, 'pagamento',
      jsonb_build_object('acao', 'programada', 'forma', a.forma, 'automatica', a.automatica, 'valor', a.valor_centavos,
        'vencimento', a.primeiro_vencimento)::text);
  for pg in select * from jsonb_array_elements(coalesce(p->'pagamentos', '[]'::jsonb)) loop
    perform privado.mensalidade_vista(a, pg);
  end loop;
  return true;
end $$;

-- ------------------------------------------------------------ o aviso do Asaas
-- Igual à anterior, com quatro mudanças: a mensalidade paga no valor da troca pedida troca o plano;
-- a contestação do cartão abre (ou entra no) caso de inadimplência, e sai dele se for revertida; o
-- caso se resolve sozinho só sem mensalidade vencida e sem contestação; e a devolução negada entra
-- no histórico.
create or replace function public.receber_aviso_do_asaas(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  aviso text := p->>'event';
  pg jsonb := p->'payment';
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  dona uuid;
  c public.cobrancas;
  a public.assinaturas;
  caso uuid;
  novo boolean;
  feito text := 'sem mudança';
  programar uuid;
  -- As cobranças que o servidor apaga no Asaas depois deste aviso
  apagar text[];
  -- Por que este pagamento não fecha a venda sozinho
  motivo text;
  -- Como o cliente pagou, pelo que o Asaas conta
  forma_paga text;
  valor_pago bigint;
begin
  if coalesce(p->>'id', '') = '' or coalesce(aviso, '') = '' then
    raise exception 'aviso sem id' using errcode = '22023';
  end if;
  insert into public.asaas_eventos (id, evento, pagamento) values (left(p->>'id', 100), left(aviso, 60), left(pg->>'id', 80))
    on conflict (id) do nothing;
  if not found then return jsonb_build_object('resultado', 'repetido'); end if;

  if pg->>'id' is not null then
    -- A negociação antes da cobrança, na ordem do Pix e da cotação: dois avisos da mesma venda entram
    -- em fila, e o segundo pagamento vê o primeiro
    select k.negociacao_id into dona from public.cobrancas k where k.asaas_id = pg->>'id';
    if dona is null and pg->>'subscription' is not null then
      select s.negociacao_id into dona from public.assinaturas s where s.asaas_id = pg->>'subscription';
    end if;
    if dona is not null then perform 1 from public.negociacoes where id = dona for update; end if;

    select * into c from public.cobrancas where asaas_id = pg->>'id' for update;
    if not found and pg->>'subscription' is not null then
      -- Mensalidade nova da assinatura: entra no primeiro aviso dela, seja ele qual for. Depois do
      -- cancelamento, nenhuma entra
      select * into a from public.assinaturas where asaas_id = pg->>'subscription';
      if found and a.cancelada_em is null and pg->>'value' is not null and pg->>'dueDate' is not null then
        c := privado.mensalidade_vista(a, pg);
        feito := 'mensalidade nova';
      end if;
    end if;
  end if;
  if c.id is null then
    update public.asaas_eventos set resultado = 'cobrança de fora do sistema' where id = left(p->>'id', 100);
    return jsonb_build_object('resultado', 'desconhecida');
  end if;

  if aviso in ('PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED') then
    if c.status not in ('paga', 'estornada') then
      if c.tipo = 'primeira' then
        motivo := case
          when exists (select from public.cobrancas o where o.negociacao_id = c.negociacao_id and o.tipo = 'primeira'
                         and o.status = 'paga' and o.conferir is null and o.id <> c.id) then 'dobro'
          when c.status = 'cancelada' then 'cancelado'
          when c.cotacao_id is distinct from privado.ultima_cotacao(c.negociacao_id) then 'antigo'
          when hoje > (select x.valida_ate from public.cotacoes x where x.id = c.cotacao_id) then 'fora_da_validade'
        end;
      end if;
      forma_paga := case pg->>'billingType' when 'CREDIT_CARD' then 'cartao' when 'PIX' then 'pix' else c.forma end;
      -- Do cartão, só a bandeira e os 4 últimos números. O que não tiver o formato esperado fica de
      -- fora: um aviso recusado pelo banco travaria a fila do Asaas
      update public.cobrancas set status = 'paga', paga_em = now(), conferir = motivo, forma = forma_paga,
          cartao_bandeira = case when forma_paga = 'cartao' and pg->'creditCard'->>'creditCardBrand' ~ '^[A-Z_]{2,30}$'
            then pg->'creditCard'->>'creditCardBrand' end,
          cartao_final = case when forma_paga = 'cartao' and pg->'creditCard'->>'creditCardNumber' ~ '^[0-9]{4}$'
            then pg->'creditCard'->>'creditCardNumber' end,
          comprovante = case when pg->>'transactionReceiptUrl' ~ '^https://' and char_length(pg->>'transactionReceiptUrl') <= 300
            then pg->>'transactionReceiptUrl' end,
          atualizada_em = now()
        where id = c.id returning * into c;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          (jsonb_build_object('acao', 'pago', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos)
            || case when c.cartao_final is not null then jsonb_build_object('cartao', c.cartao_bandeira, 'final', c.cartao_final) else '{}'::jsonb end
            || case when motivo is not null then jsonb_build_object('conferir', motivo) else '{}'::jsonb end)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'paga';
      if motivo is not null then
        -- A negociação não anda e nenhuma mensalidade é programada: o vendedor decide
        feito := 'paga, a conferir: ' || motivo;
      elsif c.tipo = 'primeira' then
        perform privado.levar(c.negociacao_id, 'pagar');
        programar := c.negociacao_id;
        -- As outras cobranças da venda saem do Asaas: ninguém paga duas vezes
        apagar := privado.pix_em_aberto(c.negociacao_id);
      else
        -- RF50: a troca pedida vale quando a primeira mensalidade no valor novo é paga
        valor_pago := coalesce(round((pg->>'value')::numeric * 100)::bigint, c.valor_centavos);
        select * into a from public.assinaturas where negociacao_id = c.negociacao_id for update;
        if a.troca_valor_centavos is not null and a.cancelada_em is null and valor_pago = a.troca_valor_centavos then
          update public.assinaturas set plano = a.troca_plano, plano_nome = a.troca_plano_nome, valor_centavos = a.troca_valor_centavos,
              cotacao_id = coalesce(a.troca_cotacao_id, a.cotacao_id), troca_plano = null, troca_plano_nome = null,
              troca_valor_centavos = null, troca_cotacao_id = null, troca_pedida_em = null, troca_quem = null, troca_autor = null,
              atualizada_em = now()
            where negociacao_id = c.negociacao_id;
          insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
            values (c.negociacao_id, a.troca_cotacao_id, 'pagamento',
              jsonb_build_object('acao', 'plano_trocado', 'de', a.plano_nome, 'plano', a.troca_plano_nome, 'valor', a.troca_valor_centavos,
                'quem', a.troca_quem)::text);
          feito := 'paga, plano trocado';
        end if;
        if c.caso_id is not null and not privado.caso_tem_pendencia(c.caso_id) then
          -- Não sobrou mensalidade vencida nem contestação: o caso se resolve sozinho
          insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
            values (c.caso_id, 'pagamento', jsonb_build_object('acao', 'regularizado', 'valor', c.valor_centavos)::text);
          perform privado.levar(c.caso_id, 'pagar');
          feito := 'paga, caso resolvido';
        end if;
      end if;
    end if;

  elsif aviso in ('PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS') then
    -- O cartão não passou. A cobrança continua em aberto: dá para tentar outro cartão no mesmo link
    if c.status in ('pendente', 'vencida') then
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          jsonb_build_object('acao', 'recusado', 'tipo', c.tipo, 'forma', 'cartao', 'valor', c.valor_centavos)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'cartão recusado';
    end if;

  elsif aviso in ('PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE') then
    -- O cliente pediu ao banco do cartão para desfazer o pagamento: o dinheiro pode voltar para ele.
    -- A venda vai para a inadimplência, como uma mensalidade vencida, e alguém fala com o cliente
    if c.status = 'paga' and c.contestada_em is null then
      update public.cobrancas set contestada_em = now(), atualizada_em = now() where id = c.id returning * into c;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          (jsonb_build_object('acao', 'contestado', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos)
            || case when c.cartao_final is not null then jsonb_build_object('cartao', c.cartao_bandeira, 'final', c.cartao_final) else '{}'::jsonb end)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'contestada';
      select x.o_caso, x.o_novo into caso, novo from privado.caso_de_inadimplencia(c, 'contestado') x;
      if caso is not null then feito := case when novo then 'contestada, caso aberto' else 'contestada, no caso aberto' end; end if;
    end if;

  elsif aviso = 'PAYMENT_AWAITING_CHARGEBACK_REVERSAL' then
    -- O banco do cartão deu razão à Pantrex: o pagamento vale de novo
    if c.status = 'paga' and c.contestada_em is not null then
      update public.cobrancas set contestada_em = null, atualizada_em = now() where id = c.id returning * into c;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          jsonb_build_object('acao', 'contestacao_revertida', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'contestação revertida';
      if c.caso_id is not null and not privado.caso_tem_pendencia(c.caso_id) then
        insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
          values (c.caso_id, 'pagamento', jsonb_build_object('acao', 'regularizado', 'valor', c.valor_centavos)::text);
        perform privado.levar(c.caso_id, 'pagar');
        feito := 'contestação revertida, caso resolvido';
      end if;
    end if;

  elsif aviso = 'PAYMENT_OVERDUE' then
    if c.status = 'pendente' then
      update public.cobrancas set status = 'vencida', atualizada_em = now() where id = c.id returning * into c;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          jsonb_build_object('acao', 'vencido', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos, 'vencimento', c.vencimento)::text);
      feito := 'vencida';
      if c.tipo = 'primeira' then
        -- A cobrança da venda vale até o vencimento. Depois, sai do Asaas: o cliente gera outra pela
        -- proposta, se ela ainda valer, ou o vendedor gera pelo painel
        apagar := array[c.asaas_id];
      elsif c.tipo = 'mensalidade' then
        select x.o_caso, x.o_novo into caso, novo from privado.caso_de_inadimplencia(c, 'vencida') x;
        if caso is not null then feito := case when novo then 'vencida, caso aberto' else 'vencida, no caso aberto' end; end if;
      end if;
    end if;

  elsif aviso = 'PAYMENT_DELETED' then
    if c.status = 'pendente' or (c.status = 'vencida' and c.tipo = 'mensalidade') then
      update public.cobrancas set status = 'cancelada', atualizada_em = now() where id = c.id;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          jsonb_build_object('acao', 'cancelado', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos)::text);
      feito := 'cancelada';
    elsif c.status = 'vencida' then
      -- A cobrança vencida que o próprio servidor tirou do Asaas: aqui ela continua vencida
      feito := 'vencida, fora do Asaas';
    end if;

  elsif aviso = 'PAYMENT_REFUNDED' then
    if c.status = 'paga' then
      update public.cobrancas set status = 'estornada', atualizada_em = now() where id = c.id;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          jsonb_build_object('acao', 'estornado', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos)::text);
      feito := 'devolvida';
    end if;

  elsif aviso = 'PAYMENT_REFUND_DENIED' then
    -- A devolução não aconteceu (no Pix, quando ela é cancelada): o dinheiro não voltou para o
    -- cliente, e a equipe precisa saber para devolver de outro jeito
    if c.status = 'paga' then
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          jsonb_build_object('acao', 'devolucao_negada', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'devolução negada';
    end if;

  elsif aviso = 'PAYMENT_UPDATED' then
    -- Valor ou vencimento mudados no painel do Asaas, enquanto não foi paga. Só a mensalidade volta a
    -- pendente: a cobrança da venda tem uma pendente por negociação, e outra pode já estar no lugar
    if c.status in ('pendente', 'vencida') and pg->>'value' is not null and pg->>'dueDate' is not null then
      update public.cobrancas set valor_centavos = round((pg->>'value')::numeric * 100)::bigint, vencimento = (pg->>'dueDate')::date,
          status = case when c.status = 'vencida' and c.tipo = 'mensalidade' and (pg->>'dueDate')::date >= hoje then 'pendente' else c.status end, atualizada_em = now()
        where id = c.id and (valor_centavos, vencimento) is distinct from (round((pg->>'value')::numeric * 100)::bigint, (pg->>'dueDate')::date);
      if found then feito := 'atualizada'; end if;
    end if;
  end if;

  update public.asaas_eventos set resultado = left(feito, 60) where id = left(p->>'id', 100);
  return jsonb_build_object('resultado', feito, 'programar', programar, 'apagar', to_jsonb(apagar));
end $$;

-- ------------------------------------------------------------ RF50: a troca de plano
-- A troca pedida sai: vale o plano de hoje, e as mensalidades que esperam pagamento voltam ao valor
-- dele, como no Asaas
create function privado.desfazer_troca(a public.assinaturas, quem text, autor uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  mudadas int;
begin
  update public.assinaturas set troca_plano = null, troca_plano_nome = null, troca_valor_centavos = null, troca_cotacao_id = null,
      troca_pedida_em = null, troca_quem = null, troca_autor = null, atualizada_em = now()
    where negociacao_id = a.negociacao_id;
  update public.cobrancas set plano_nome = a.plano_nome, valor_centavos = a.valor_centavos, atualizada_em = now()
    where negociacao_id = a.negociacao_id and tipo = 'mensalidade' and status = 'pendente';
  get diagnostics mudadas = row_count;
  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe, autor_id)
    values (a.negociacao_id, 'pagamento',
      jsonb_build_object('acao', 'troca_desfeita', 'de', a.troca_plano_nome, 'plano', a.plano_nome, 'valor', a.valor_centavos,
        'quem', quem)::text,
      case when quem = 'equipe' then autor end);
  update public.negociacoes set atualizado_em = now() where id = a.negociacao_id;
  return mudadas;
end $$;

-- Depois que o servidor mudou o valor da assinatura no Asaas. O plano vem da cotação mais recente
-- da venda, e o valor, do retrato dela, lido no servidor. A troca fica pedida: vale quando a primeira
-- mensalidade no valor novo é paga, e até lá vale o plano de hoje. Um pedido novo substitui o
-- anterior; escolher o plano de hoje é desistir da troca.
-- P0002: a venda não tem mensalidade programada. PX002: a cotação já não é a mais recente.
-- PX004: a proteção está cancelada. PX005: a reserva venceu.
create or replace function public.trocar_plano(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  cotacao uuid := (p->>'cotacao_id')::uuid;
  valor bigint := (p->>'valor_centavos')::bigint;
  quem text := coalesce(p->>'quem', 'cliente');
  autor uuid := case when coalesce(p->>'quem', 'cliente') = 'equipe' then (p->>'autor')::uuid end;
  a public.assinaturas;
  mudadas int;
begin
  perform 1 from public.negociacoes where id = n for update;
  perform privado.usar_reserva(n, nullif(p->>'reserva', '')::uuid);
  select * into a from public.assinaturas where negociacao_id = n for update;
  if not found then raise exception 'a venda não tem mensalidade programada' using errcode = 'P0002'; end if;
  if a.cancelada_em is not null then raise exception 'a proteção está cancelada' using errcode = 'PX004'; end if;
  if cotacao is distinct from privado.ultima_cotacao(n) then
    raise exception 'a cotação já não é a mais recente' using errcode = 'PX002';
  end if;
  if a.plano is not distinct from p->>'plano' and a.valor_centavos = valor then
    if a.troca_valor_centavos is null then return jsonb_build_object('resultado', 'igual', 'mudadas', 0); end if;
    mudadas := privado.desfazer_troca(a, quem, autor);
    return jsonb_build_object('resultado', 'desfeita', 'mudadas', mudadas);
  end if;
  if a.troca_plano is not distinct from p->>'plano' and a.troca_valor_centavos = valor then
    return jsonb_build_object('resultado', 'igual', 'mudadas', 0);
  end if;

  update public.assinaturas set troca_plano = p->>'plano', troca_plano_nome = p->>'plano_nome', troca_valor_centavos = valor,
      troca_cotacao_id = cotacao, troca_pedida_em = now(), troca_quem = quem, troca_autor = autor, atualizada_em = now()
    where negociacao_id = n;
  -- As mensalidades que esperam pagamento já saem com o valor novo, como no Asaas
  update public.cobrancas set plano_nome = p->>'plano_nome', valor_centavos = valor, atualizada_em = now()
    where negociacao_id = n and tipo = 'mensalidade' and status = 'pendente';
  get diagnostics mudadas = row_count;
  insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id)
    values (n, cotacao, 'pagamento',
      jsonb_build_object('acao', 'troca_pedida', 'de', a.plano_nome, 'plano', p->>'plano_nome', 'valor', valor, 'quem', quem)::text,
      autor);
  update public.negociacoes set atualizado_em = now() where id = n;
  return jsonb_build_object('resultado', 'pedida', 'mudadas', mudadas);
end $$;

-- Desistir da troca pedida, antes de ela valer. Depois que o servidor voltou o valor no Asaas.
-- P0002: a venda não tem mensalidade programada. PX004: a proteção está cancelada. PX005: a reserva venceu.
create function public.desfazer_troca(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  quem text := coalesce(p->>'quem', 'cliente');
  a public.assinaturas;
  mudadas int;
begin
  perform 1 from public.negociacoes where id = n for update;
  perform privado.usar_reserva(n, nullif(p->>'reserva', '')::uuid);
  select * into a from public.assinaturas where negociacao_id = n for update;
  if not found then raise exception 'a venda não tem mensalidade programada' using errcode = 'P0002'; end if;
  if a.cancelada_em is not null then raise exception 'a proteção está cancelada' using errcode = 'PX004'; end if;
  if a.troca_valor_centavos is null then return jsonb_build_object('resultado', 'sem_troca', 'mudadas', 0); end if;
  mudadas := privado.desfazer_troca(a, quem, case when quem = 'equipe' then (p->>'autor')::uuid end);
  return jsonb_build_object('resultado', 'desfeita', 'mudadas', mudadas);
end $$;

-- ------------------------------------------------------------ RF49: o cancelamento
-- Igual ao anterior, com a reserva e o direito de arrependimento: com o pagamento devolvido (em até
-- 7 dias do primeiro, o servidor devolve pelo Asaas antes de gravar), a proteção acaba no dia. A
-- troca pedida sai junto.
-- P0002: a venda não tem mensalidade programada. PX004: a proteção já estava cancelada. PX005: a reserva venceu.
create or replace function public.cancelar_protecao(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  autor uuid := (p->>'autor')::uuid;
  quem text := p->>'quem';
  reembolso bigint := nullif((p->>'reembolso_centavos')::bigint, 0);
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  a public.assinaturas;
  ate date;
  abertas int;
  caso record;
  perdida public.etapas;
begin
  perform 1 from public.negociacoes where id = n for update;
  perform privado.usar_reserva(n, nullif(p->>'reserva', '')::uuid);
  select * into a from public.assinaturas where negociacao_id = n for update;
  if not found then raise exception 'a venda não tem mensalidade programada' using errcode = 'P0002'; end if;
  if a.cancelada_em is not null then raise exception 'a proteção já estava cancelada' using errcode = 'PX004'; end if;

  if reembolso is not null then
    -- O pagamento voltou para o cliente: a proteção acaba hoje
    ate := hoje;
  else
    -- A adesão e a 1ª mensalidade cobrem até a véspera do primeiro vencimento da assinatura; cada
    -- mensalidade paga, até a véspera do vencimento do mês seguinte
    ate := greatest(a.primeiro_vencimento,
      coalesce((select max((b.vencimento + interval '1 month')::date) from public.cobrancas b
                 where b.negociacao_id = n and b.tipo = 'mensalidade' and b.status = 'paga'), a.primeiro_vencimento)) - 1;
  end if;

  update public.assinaturas set cancelada_em = now(), quem_cancelou = quem, cancelada_por = case when quem = 'equipe' then autor end,
      motivo_do_cancelamento = p->>'motivo', detalhe_do_cancelamento = nullif(btrim(p->>'detalhe'), ''), vale_ate = ate,
      reembolso_centavos = reembolso, troca_plano = null, troca_plano_nome = null, troca_valor_centavos = null,
      troca_cotacao_id = null, troca_pedida_em = null, troca_quem = null, troca_autor = null, atualizada_em = now()
    where negociacao_id = n;

  update public.cobrancas set status = 'cancelada', atualizada_em = now()
    where negociacao_id = n and tipo = 'mensalidade' and status in ('pendente', 'vencida');
  get diagnostics abertas = row_count;

  for caso in select g.id, g.pipeline_id from public.negociacoes g join public.etapas e on e.id = g.etapa_id
                where g.venda_id = n and e.tipo = 'aberta' for update of g loop
    select * into perdida from public.etapas where pipeline_id = caso.pipeline_id and tipo = 'perdida' order by ordem limit 1;
    if perdida.id is not null then
      update public.negociacoes set etapa_id = perdida.id, motivo_perda = 'Proteção cancelada', atualizado_em = now() where id = caso.id;
      insert into public.negociacao_eventos (negociacao_id, tipo, detalhe, autor_id)
        values (caso.id, 'etapa', perdida.nome || ': Proteção cancelada', autor);
    end if;
  end loop;

  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe, autor_id)
    values (n, 'pagamento',
      (jsonb_build_object('acao', 'cancelada', 'quem', quem, 'motivo', p->>'motivo', 'vencimento', ate, 'abertas', abertas)
        || case when reembolso is not null then jsonb_build_object('reembolso', reembolso) else '{}'::jsonb end)::text,
      case when quem = 'equipe' then autor end);
  update public.negociacoes set atualizado_em = now() where id = n;
  return jsonb_build_object('vale_ate', ate, 'abertas', abertas, 'reembolso_centavos', reembolso);
end $$;

-- ------------------------------------------------------------ a área do cliente
-- Igual à anterior, com a contestação de cada cobrança e, na mensalidade, a troca pedida e o reembolso.
create or replace function public.minha_conta() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  eu uuid := (select auth.uid());
begin
  if eu is null or coalesce((select auth.jwt()) -> 'app_metadata' ->> 'tipo', '') <> 'cliente' then
    raise exception 'só a conta do cliente' using errcode = '42501';
  end if;
  return jsonb_build_object('pedidos', coalesce((
    select jsonb_agg(to_jsonb(x) order by x.criado_em desc)
    from (
      select g.id, g.numero, g.criado_em, g.tipo, g.marca, g.modelo, g.ano_modelo, g.uf,
        e.tipo as etapa_tipo,
        split_part(v.nome, ' ', 1) as vendedor,
        v.whatsapp,
        (select jsonb_build_object('token', ct.token, 'valida_ate', ct.valida_ate, 'status', ct.status)
           from public.cotacoes ct where ct.negociacao_id = g.id order by ct.numero desc limit 1) as cotacao,
        coalesce((
          select jsonb_agg(jsonb_build_object(
              'id', b.id, 'tipo', b.tipo, 'forma', b.forma, 'status', b.status, 'conferir', b.conferir, 'vencimento', b.vencimento,
              'valor_centavos', b.valor_centavos, 'paga_em', b.paga_em, 'criada_em', b.criada_em,
              'plano_nome', b.plano_nome, 'mensalidade_centavos', b.mensalidade_centavos,
              'cartao_bandeira', b.cartao_bandeira, 'cartao_final', b.cartao_final,
              'comprovante', case when b.status = 'paga' then b.comprovante end,
              'link', case when b.status in ('pendente', 'vencida') then b.link end,
              'contestada_em', b.contestada_em
            ) order by b.criada_em desc, b.vencimento desc)
          from (select * from public.cobrancas cb where cb.negociacao_id = g.id order by cb.criada_em desc, cb.vencimento desc limit 24) b
        ), '[]'::jsonb) as cobrancas,
        (select jsonb_build_object('plano', a.plano, 'plano_nome', a.plano_nome, 'valor_centavos', a.valor_centavos,
             'primeiro_vencimento', a.primeiro_vencimento, 'forma', a.forma, 'automatica', a.automatica,
             'cartao_bandeira', a.cartao_bandeira, 'cartao_final', a.cartao_final,
             'cancelada_em', a.cancelada_em, 'quem_cancelou', a.quem_cancelou, 'vale_ate', a.vale_ate,
             'reembolso_centavos', a.reembolso_centavos,
             'troca_plano', a.troca_plano, 'troca_plano_nome', a.troca_plano_nome, 'troca_valor_centavos', a.troca_valor_centavos)
           from public.assinaturas a where a.negociacao_id = g.id) as assinatura
      from public.negociacoes g
      join public.etapas e on e.id = g.etapa_id
      join public.perfis v on v.id = g.vendedor_id
      where g.conta_id = eu
      order by g.criado_em desc
      limit 50
    ) x
  ), '[]'::jsonb));
end $$;

revoke execute on function privado.usar_reserva(uuid, uuid), privado.caso_tem_pendencia(uuid),
  privado.caso_de_inadimplencia(public.cobrancas, text), privado.desfazer_troca(public.assinaturas, text, uuid) from public;
revoke execute on function public.reservar_no_asaas(uuid, text), public.liberar_no_asaas(uuid, uuid), public.desfazer_troca(jsonb)
  from public, anon, authenticated;
grant execute on function public.reservar_no_asaas(uuid, text), public.liberar_no_asaas(uuid, uuid), public.desfazer_troca(jsonb)
  to service_role;
