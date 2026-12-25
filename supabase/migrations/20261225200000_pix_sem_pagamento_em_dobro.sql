-- RF44. O Pix da venda sem pagamento em dobro e sem o preço de uma proposta que já não vale,
-- depois das revisões de segurança de 25/12.
-- * Pagamento que chega por um Pix que já não valia (a venda já paga, Pix cancelado, proposta
--   antiga ou vencida) fica gravado "a conferir": a venda não fecha sozinha, e o vendedor aceita o
--   pagamento ou devolve pelo Asaas.
-- * O Pix da venda que vence sai do Asaas: o aviso devolve ao servidor o que ele apaga lá, e a
--   cobrança continua "vencida" aqui, para o vendedor saber que o cliente não pagou a tempo. Pago
--   o Pix da venda, os outros dela em aberto também saem.
-- * Toda função que mexe no Pix trava a negociação antes de qualquer outra linha, sempre nessa
--   ordem: o Pix de uma proposta que acabou de ficar antiga não entra, e dois pagamentos da mesma
--   venda não fecham a venda duas vezes.

-- ------------------------------------------------------------ o pagamento a conferir
-- dobro: outro Pix já tinha fechado a venda. cancelado: o Pix tinha saído do Asaas.
-- antigo: há uma proposta mais nova. fora_da_validade: pago depois da validade da proposta.
alter table public.cobrancas
  add column conferir text check (conferir in ('dobro', 'cancelado', 'antigo', 'fora_da_validade')),
  add constraint conferir_so_no_pix_pago check (conferir is null or (tipo = 'primeira' and status in ('paga', 'estornada')));

-- A cotação mais recente da negociação: só ela gera Pix, e só o Pix dela fecha a venda sozinho
create function privado.ultima_cotacao(negociacao uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.cotacoes where negociacao_id = negociacao order by numero desc limit 1
$$;
revoke execute on function privado.ultima_cotacao(uuid) from public;

-- Os Pix da venda ainda em aberto, que o servidor apaga no Asaas depois que a venda é paga
create function privado.pix_em_aberto(negociacao uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(asaas_id), '{}') from public.cobrancas
    where negociacao_id = negociacao and tipo = 'primeira' and status in ('pendente', 'vencida')
$$;
revoke execute on function privado.pix_em_aberto(uuid) from public;

-- ------------------------------------------------------------ a cotação
-- Igual à anterior, com duas mudanças: trava a negociação antes de gravar (o Pix que chega ao mesmo
-- tempo espera e vê a cotação nova) e recusa a chave que já foi usada em outra negociação.
create or replace function public.gravar_cotacao(p jsonb) returns table (id uuid, numero bigint, token text)
language plpgsql security invoker set search_path = '' as $$
declare
  c public.cotacoes;
  do_site boolean := p->>'origem' = 'site';
begin
  perform 1 from public.negociacoes g where g.id = (p->>'negociacao_id')::uuid for update;
  if not found then raise exception 'negociação não encontrada' using errcode = 'no_data_found'; end if;
  insert into public.cotacoes (token, chave, negociacao_id, criado_por, status, data, valida_ate, mensalidade_centavos, retrato)
    values (p->>'token', (p->>'chave')::uuid, (p->>'negociacao_id')::uuid, (p->>'criado_por')::uuid, p->>'status', (p->>'data')::date,
      (p->>'valida_ate')::date, (p->>'mensalidade_centavos')::bigint, p->'retrato')
    on conflict (chave) do nothing returning * into c;
  if c.id is null then
    select * into c from public.cotacoes x where x.chave = (p->>'chave')::uuid;
    -- A mesma chave só repete o pedido da mesma negociação
    if c.negociacao_id is distinct from (p->>'negociacao_id')::uuid then
      raise exception 'chave de outra negociação' using errcode = '22023';
    end if;
  else
    insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id)
      values (c.negociacao_id, c.id, 'cotacao', case when do_site then 'site' end, case when do_site then null else c.criado_por end);
    update public.negociacoes set atualizado_em = now() where negociacoes.id = c.negociacao_id;
    perform privado.avancar(c.negociacao_id, 'cotar');
  end if;
  return query select c.id, c.numero, c.token;
end $$;

-- ------------------------------------------------------------ o Pix
-- Igual ao anterior, com a conferência feita depois de travar a negociação.
-- PX001: a venda já foi paga. PX002: a cotação já não é a mais recente.
-- 23505: já há um Pix pendente nesta negociação (dois pedidos ao mesmo tempo).
create or replace function public.registrar_pix(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  autor uuid := (p->>'autor')::uuid;
  c public.cobrancas;
begin
  -- Trava a negociação: dois Pix, ou um Pix e uma cotação nova, entram em fila
  perform 1 from public.negociacoes where id = n for update;
  if not found then raise exception 'negociação não encontrada' using errcode = 'no_data_found'; end if;
  if exists (select from public.cobrancas where negociacao_id = n and tipo = 'primeira' and status = 'paga') then
    raise exception 'a venda já foi paga' using errcode = 'PX001';
  end if;
  if (p->>'cotacao_id')::uuid is distinct from privado.ultima_cotacao(n) then
    raise exception 'a cotação já não é a mais recente' using errcode = 'PX002';
  end if;
  update public.negociacoes set asaas_cliente = coalesce(asaas_cliente, p->>'asaas_cliente') where id = n;
  insert into public.cobrancas (negociacao_id, tipo, cotacao_id, plano, plano_nome, mensalidade_centavos, asaas_id, valor_centavos,
      vencimento, pix_copia_e_cola, pix_imagem, link, criado_por)
    values (n, 'primeira', (p->>'cotacao_id')::uuid, p->>'plano', p->>'plano_nome', (p->>'mensalidade_centavos')::bigint, p->>'asaas_id',
      (p->>'valor_centavos')::bigint, (p->>'vencimento')::date, p->>'pix_copia_e_cola', p->>'pix_imagem', p->>'link', autor)
    returning * into c;
  insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id)
    values (n, c.cotacao_id, 'pagamento',
      jsonb_build_object('acao', 'gerado', 'tipo', 'primeira', 'valor', c.valor_centavos, 'plano', c.plano_nome, 'vencimento', c.vencimento)::text,
      autor);
  if coalesce((p->>'avancar')::boolean, false) then perform privado.levar(n, 'cobrar', autor); end if;
  return c.id;
end $$;

-- Igual à anterior, travando a negociação antes da cobrança, na ordem do aviso do Asaas
create or replace function public.cancelar_cobranca(p_asaas text, p_autor uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  n uuid;
  c public.cobrancas;
begin
  select negociacao_id into n from public.cobrancas where asaas_id = p_asaas;
  if n is null then return; end if;
  perform 1 from public.negociacoes where id = n for update;
  update public.cobrancas set status = 'cancelada', atualizada_em = now()
    where asaas_id = p_asaas and status in ('pendente', 'vencida')
    returning * into c;
  if not found then return; end if;
  insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id)
    values (c.negociacao_id, c.cotacao_id, 'pagamento', jsonb_build_object('acao', 'cancelado', 'tipo', c.tipo, 'valor', c.valor_centavos)::text, p_autor);
end $$;

-- Igual à anterior, travando a negociação antes das mensalidades
create or replace function public.registrar_assinatura(p jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  a public.assinaturas;
  pg jsonb;
begin
  perform 1 from public.negociacoes where id = (p->>'negociacao_id')::uuid for update;
  insert into public.assinaturas (negociacao_id, asaas_id, plano_nome, valor_centavos, primeiro_vencimento)
    values ((p->>'negociacao_id')::uuid, p->>'asaas_id', p->>'plano_nome', (p->>'valor_centavos')::bigint, (p->>'primeiro_vencimento')::date)
    on conflict (negociacao_id) do nothing
    returning * into a;
  if a.negociacao_id is null then return false; end if;
  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
    values (a.negociacao_id, 'pagamento',
      jsonb_build_object('acao', 'programada', 'valor', a.valor_centavos, 'vencimento', a.primeiro_vencimento)::text);
  for pg in select * from jsonb_array_elements(coalesce(p->'pagamentos', '[]'::jsonb)) loop
    perform privado.mensalidade_vista(a, pg);
  end loop;
  return true;
end $$;

-- ------------------------------------------------------------ o aviso do Asaas
create or replace function public.receber_aviso_do_asaas(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  aviso text := p->>'event';
  pg jsonb := p->'payment';
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  dona uuid;
  c public.cobrancas;
  a public.assinaturas;
  venda public.negociacoes;
  caso public.negociacoes;
  destino public.etapas;
  feito text := 'sem mudança';
  programar uuid;
  -- As cobranças que o servidor apaga no Asaas depois deste aviso
  apagar text[];
  -- Por que este pagamento não fecha a venda sozinho
  motivo text;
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
      -- Mensalidade nova da assinatura: entra no primeiro aviso dela, seja ele qual for
      select * into a from public.assinaturas where asaas_id = pg->>'subscription';
      if found and pg->>'value' is not null and pg->>'dueDate' is not null then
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
      update public.cobrancas set status = 'paga', paga_em = now(), conferir = motivo, atualizada_em = now()
        where id = c.id returning * into c;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          (jsonb_build_object('acao', 'pago', 'tipo', c.tipo, 'valor', c.valor_centavos)
            || case when motivo is not null then jsonb_build_object('conferir', motivo) else '{}'::jsonb end)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'paga';
      if motivo is not null then
        -- A negociação não anda e nenhuma mensalidade é programada: o vendedor decide
        feito := 'paga, a conferir: ' || motivo;
      elsif c.tipo = 'primeira' then
        perform privado.levar(c.negociacao_id, 'pagar');
        programar := c.negociacao_id;
        -- Os outros Pix da venda saem do Asaas: ninguém paga duas vezes
        apagar := privado.pix_em_aberto(c.negociacao_id);
      elsif c.caso_id is not null and not exists (select from public.cobrancas where caso_id = c.caso_id and status = 'vencida') then
        -- Não sobrou mensalidade vencida: o caso se resolve sozinho
        insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
          values (c.caso_id, 'pagamento', jsonb_build_object('acao', 'regularizado', 'valor', c.valor_centavos)::text);
        perform privado.levar(c.caso_id, 'pagar');
        feito := 'paga, caso resolvido';
      end if;
    end if;

  elsif aviso = 'PAYMENT_OVERDUE' then
    if c.status = 'pendente' then
      update public.cobrancas set status = 'vencida', atualizada_em = now() where id = c.id returning * into c;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          jsonb_build_object('acao', 'vencido', 'tipo', c.tipo, 'valor', c.valor_centavos, 'vencimento', c.vencimento)::text);
      feito := 'vencida';
      if c.tipo = 'primeira' then
        -- O Pix da venda vale até o vencimento. Depois, sai do Asaas: o cliente gera outro pela
        -- proposta, se ela ainda valer, ou o vendedor gera pelo painel
        apagar := array[c.asaas_id];
      elsif c.tipo = 'mensalidade' then
        -- RF45: o caso aberto desta venda, ou um novo na pipeline que recebe as vencidas
        select g.* into caso from public.negociacoes g join public.etapas e on e.id = g.etapa_id
          where g.venda_id = c.negociacao_id and e.tipo = 'aberta'
          order by g.criado_em desc limit 1
          for update of g;
        if caso.id is null then
          select e.* into destino from public.pipelines pp join public.etapas e on e.id = pp.etapa_ao_vencer
            where not pp.arquivada and e.tipo = 'aberta';
          if destino.id is not null then
            select * into venda from public.negociacoes where id = c.negociacao_id;
            insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, venda_id, asaas_cliente, cliente_nome, cliente_celular,
                cliente_email, placa, tipo, marca, modelo, ano_modelo, valor_fipe_centavos, uf)
              values (venda.vendedor_id, destino.pipeline_id, destino.id, venda.id, venda.asaas_cliente, venda.cliente_nome,
                venda.cliente_celular, venda.cliente_email, venda.placa, venda.tipo, venda.marca, venda.modelo, venda.ano_modelo,
                venda.valor_fipe_centavos, venda.uf)
              returning * into caso;
            insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
              values (caso.id, 'pagamento',
                jsonb_build_object('acao', 'aberto', 'venda', venda.numero, 'valor', c.valor_centavos, 'vencimento', c.vencimento)::text);
            feito := 'vencida, caso aberto';
          end if;
        else
          insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
            values (caso.id, 'pagamento',
              jsonb_build_object('acao', 'vencido', 'tipo', 'mensalidade', 'valor', c.valor_centavos, 'vencimento', c.vencimento)::text);
          update public.negociacoes set atualizado_em = now() where id = caso.id;
          feito := 'vencida, no caso aberto';
        end if;
        if caso.id is not null then update public.cobrancas set caso_id = caso.id where id = c.id; end if;
      end if;
    end if;

  elsif aviso = 'PAYMENT_DELETED' then
    if c.status = 'pendente' or (c.status = 'vencida' and c.tipo = 'mensalidade') then
      update public.cobrancas set status = 'cancelada', atualizada_em = now() where id = c.id;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento', jsonb_build_object('acao', 'cancelado', 'tipo', c.tipo, 'valor', c.valor_centavos)::text);
      feito := 'cancelada';
    elsif c.status = 'vencida' then
      -- O Pix vencido que o próprio servidor tirou do Asaas: aqui ele continua vencido
      feito := 'vencida, fora do Asaas';
    end if;

  elsif aviso = 'PAYMENT_REFUNDED' then
    if c.status = 'paga' then
      update public.cobrancas set status = 'estornada', atualizada_em = now() where id = c.id;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento', jsonb_build_object('acao', 'estornado', 'tipo', c.tipo, 'valor', c.valor_centavos)::text);
      feito := 'devolvida';
    end if;

  elsif aviso = 'PAYMENT_UPDATED' then
    -- Valor ou vencimento mudados no painel do Asaas, enquanto não foi paga. Só a mensalidade volta a
    -- pendente: o Pix da venda tem um pendente por negociação, e outro pode já estar no lugar dele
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

-- ------------------------------------------------------------ o vendedor aceita o pagamento
-- O pagamento a conferir passa a valer como a venda: a negociação vai para a etapa de pago, e o
-- servidor programa a mensalidade e tira do Asaas os outros Pix em aberto, que voltam daqui.
-- PX001: outro Pix já fechou a venda, e este se devolve. PX003: o pagamento não está a conferir.
create function public.aceitar_pagamento(p_cobranca uuid, p_autor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n uuid;
  c public.cobrancas;
begin
  select negociacao_id into n from public.cobrancas where id = p_cobranca;
  if n is null then raise exception 'cobrança não encontrada' using errcode = 'no_data_found'; end if;
  perform 1 from public.negociacoes where id = n for update;
  select * into c from public.cobrancas where id = p_cobranca for update;
  if c.tipo <> 'primeira' or c.status <> 'paga' or c.conferir is null then
    raise exception 'este pagamento não está a conferir' using errcode = 'PX003';
  end if;
  if exists (select from public.cobrancas o where o.negociacao_id = n and o.tipo = 'primeira'
               and o.status = 'paga' and o.conferir is null and o.id <> c.id) then
    raise exception 'outro Pix já fechou a venda' using errcode = 'PX001';
  end if;
  update public.cobrancas set conferir = null, atualizada_em = now() where id = c.id;
  insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id)
    values (n, c.cotacao_id, 'pagamento', jsonb_build_object('acao', 'aceito', 'tipo', 'primeira', 'valor', c.valor_centavos)::text, p_autor);
  update public.negociacoes set atualizado_em = now() where id = n;
  perform privado.levar(n, 'pagar', p_autor);
  return jsonb_build_object('apagar', to_jsonb(privado.pix_em_aberto(n)));
end $$;

revoke execute on function public.registrar_pix(jsonb), public.cancelar_cobranca(text, uuid), public.registrar_assinatura(jsonb),
  public.receber_aviso_do_asaas(jsonb), public.aceitar_pagamento(uuid, uuid) from public, anon, authenticated;
grant execute on function public.registrar_pix(jsonb), public.cancelar_cobranca(text, uuid), public.registrar_assinatura(jsonb),
  public.receber_aviso_do_asaas(jsonb), public.aceitar_pagamento(uuid, uuid) to service_role;
