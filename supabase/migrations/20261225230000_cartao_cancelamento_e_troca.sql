-- RF48, RF49 e RF50: o cartão, o cancelamento e a troca de plano.
-- * A primeira cobrança pode ser no Pix ou no cartão. No cartão, o cliente digita os dados na
--   página segura do Asaas: o sistema guarda só a bandeira e os 4 últimos números, para mostrar
--   "Visa final 2220". Nunca o número inteiro, a validade, o código de segurança ou o token.
-- * Cada pagamento recebido guarda o link do comprovante do Asaas.
-- * A proteção pode ser cancelada pelo cliente, na área dele, ou pela equipe, no painel. O
--   servidor tira a assinatura do Asaas antes; aqui ela fica cancelada, com quem, por que e até
--   quando vale.
-- * O cliente troca de plano entre os da proposta mais recente, ainda válida: a mensalidade nova
--   vale a partir da próxima cobrança, sem outra adesão.

-- ------------------------------------------------------------ a forma de pagamento
alter table public.cobrancas
  add column forma text not null default 'pix' check (forma in ('pix', 'cartao')),
  add column cartao_bandeira text check (cartao_bandeira ~ '^[A-Z_]{2,30}$'),
  add column cartao_final text check (cartao_final ~ '^[0-9]{4}$'),
  add column comprovante text check (comprovante ~ '^https://' and char_length(comprovante) <= 300),
  add constraint cartao_so_no_cartao check (forma = 'cartao' or (cartao_bandeira is null and cartao_final is null));

-- O IP de quem pediu o cartão: o Asaas pede o IP do cliente para cobrar o cartão todo mês. Fica
-- fora de public, onde a equipe não lê, e sai assim que a mensalidade é programada.
create table privado.ip_do_cartao (
  cobranca_id uuid primary key references public.cobrancas on delete cascade,
  ip inet not null,
  criado_em timestamptz not null default now()
);
revoke all on privado.ip_do_cartao from public;

alter table public.assinaturas
  add column forma text not null default 'pix' check (forma in ('pix', 'cartao')),
  add column plano text check (char_length(plano) <= 80),
  add column cotacao_id uuid references public.cotacoes on delete restrict,
  add column cartao_bandeira text check (cartao_bandeira ~ '^[A-Z_]{2,30}$'),
  add column cartao_final text check (cartao_final ~ '^[0-9]{4}$'),
  -- O Asaas cobra o cartão sozinho todo mês. false: cada mensalidade chega com o link para pagar
  add column automatica boolean not null default false,
  add column cancelada_em timestamptz,
  add column quem_cancelou text check (quem_cancelou in ('cliente', 'equipe')),
  add column cancelada_por uuid references public.perfis on delete restrict,
  add column motivo_do_cancelamento text
    check (motivo_do_cancelamento in ('preco', 'vendeu', 'outra_protecao', 'nao_usa', 'atendimento', 'inadimplencia', 'outro')),
  add column detalhe_do_cancelamento text check (char_length(detalhe_do_cancelamento) <= 500),
  -- O último dia que a proteção cobre: o que foi pago até o cancelamento
  add column vale_ate date,
  add column atualizada_em timestamptz not null default now(),
  add constraint cancelamento_inteiro check (
    (cancelada_em is null and quem_cancelou is null and cancelada_por is null and motivo_do_cancelamento is null
      and detalhe_do_cancelamento is null and vale_ate is null)
    or (cancelada_em is not null and quem_cancelou is not null and motivo_do_cancelamento is not null and vale_ate is not null
      and (quem_cancelou = 'cliente') = (cancelada_por is null))
  );
create index on public.assinaturas (cotacao_id);
create index on public.assinaturas (cancelada_por) where cancelada_por is not null;

-- As mensalidades programadas antes desta versão: o plano e a cotação vêm do pagamento da venda
update public.assinaturas a set plano = c.plano, cotacao_id = c.cotacao_id
  from (select distinct on (negociacao_id) negociacao_id, plano, cotacao_id from public.cobrancas
          where tipo = 'primeira' and status = 'paga' and conferir is null order by negociacao_id, paga_em) c
  where c.negociacao_id = a.negociacao_id;

-- ------------------------------------------------------------ a primeira cobrança
-- Igual a registrar_pix, com a forma: no cartão não há QR Code, só o link da página do Asaas.
-- PX001: a venda já foi paga. PX002: a cotação já não é a mais recente.
-- 23505: já há uma cobrança pendente nesta negociação (dois pedidos ao mesmo tempo).
create function public.registrar_cobranca(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  autor uuid := (p->>'autor')::uuid;
  c public.cobrancas;
  ip_lido inet;
begin
  -- Trava a negociação: duas cobranças, ou uma cobrança e uma cotação nova, entram em fila
  perform 1 from public.negociacoes where id = n for update;
  if not found then raise exception 'negociação não encontrada' using errcode = 'no_data_found'; end if;
  if exists (select from public.cobrancas where negociacao_id = n and tipo = 'primeira' and status = 'paga') then
    raise exception 'a venda já foi paga' using errcode = 'PX001';
  end if;
  if (p->>'cotacao_id')::uuid is distinct from privado.ultima_cotacao(n) then
    raise exception 'a cotação já não é a mais recente' using errcode = 'PX002';
  end if;
  update public.negociacoes set asaas_cliente = coalesce(asaas_cliente, p->>'asaas_cliente') where id = n;
  insert into public.cobrancas (negociacao_id, tipo, forma, cotacao_id, plano, plano_nome, mensalidade_centavos, asaas_id, valor_centavos,
      vencimento, pix_copia_e_cola, pix_imagem, link, criado_por)
    values (n, 'primeira', coalesce(p->>'forma', 'pix'), (p->>'cotacao_id')::uuid, p->>'plano', p->>'plano_nome',
      (p->>'mensalidade_centavos')::bigint, p->>'asaas_id', (p->>'valor_centavos')::bigint, (p->>'vencimento')::date,
      p->>'pix_copia_e_cola', p->>'pix_imagem', p->>'link', autor)
    returning * into c;
  -- O IP das cobranças anteriores desta venda já não serve, e nenhum fica mais de uma semana
  delete from privado.ip_do_cartao i using public.cobrancas k where k.id = i.cobranca_id and k.negociacao_id = n;
  delete from privado.ip_do_cartao where criado_em < now() - interval '7 days';
  if c.forma = 'cartao' and coalesce(p->>'ip', '') <> '' then
    begin
      ip_lido := (p->>'ip')::inet;
    exception when others then
      -- Um IP que não se lê não impede a cobrança: a mensalidade sai com o link, sem o cartão
      ip_lido := null;
    end;
    if ip_lido is not null then insert into privado.ip_do_cartao (cobranca_id, ip) values (c.id, ip_lido); end if;
  end if;
  insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id)
    values (n, c.cotacao_id, 'pagamento',
      jsonb_build_object('acao', 'gerado', 'tipo', 'primeira', 'forma', c.forma, 'valor', c.valor_centavos, 'plano', c.plano_nome,
        'vencimento', c.vencimento)::text,
      autor);
  if coalesce((p->>'avancar')::boolean, false) then perform privado.levar(n, 'cobrar', autor); end if;
  return c.id;
end $$;

-- O site publicado antes desta versão chama registrar_pix: continua valendo, sempre no Pix
create or replace function public.registrar_pix(p jsonb) returns uuid
language sql security definer set search_path = '' as $$
  select public.registrar_cobranca((p - 'ip') || jsonb_build_object('forma', 'pix'))
$$;

-- O IP do cartão desta venda, para o servidor programar a mensalidade no cartão
create function public.ip_do_cartao(p_negociacao uuid) returns text
language sql stable security definer set search_path = '' as $$
  select host(i.ip) from privado.ip_do_cartao i join public.cobrancas c on c.id = i.cobranca_id
    where c.negociacao_id = p_negociacao and c.tipo = 'primeira' and c.status = 'paga' and c.conferir is null
    order by c.paga_em limit 1
$$;

-- ------------------------------------------------------------ a mensalidade programada
-- Igual à anterior, com a forma da assinatura
create or replace function privado.mensalidade_vista(a public.assinaturas, pg jsonb) returns public.cobrancas
language plpgsql security definer set search_path = '' as $$
declare c public.cobrancas;
begin
  insert into public.cobrancas (negociacao_id, tipo, forma, plano_nome, asaas_id, valor_centavos, vencimento, link)
    values (a.negociacao_id, 'mensalidade', a.forma, a.plano_nome, pg->>'id', round((pg->>'value')::numeric * 100)::bigint,
      (pg->>'dueDate')::date, case when pg->>'invoiceUrl' ~ '^https://' then left(pg->>'invoiceUrl', 300) end)
    on conflict (asaas_id) do nothing
    returning * into c;
  if c.id is null then select * into c from public.cobrancas where asaas_id = pg->>'id' for update; end if;
  return c;
end $$;

-- Igual à anterior, com a forma, o plano, o cartão (bandeira e final) e se o Asaas cobra sozinho.
-- O IP do cartão sai daqui: já serviu.
create or replace function public.registrar_assinatura(p jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  a public.assinaturas;
  pg jsonb;
begin
  perform 1 from public.negociacoes where id = n for update;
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
-- Igual à anterior, com três mudanças: o pagamento guarda a forma, o cartão (bandeira e final) e
-- o comprovante; o cartão recusado entra no histórico; e a assinatura cancelada não cria
-- mensalidade nova.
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
  -- Como o cliente pagou, pelo que o Asaas conta
  forma_paga text;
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
      elsif c.caso_id is not null and not exists (select from public.cobrancas where caso_id = c.caso_id and status = 'vencida') then
        -- Não sobrou mensalidade vencida: o caso se resolve sozinho
        insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
          values (c.caso_id, 'pagamento', jsonb_build_object('acao', 'regularizado', 'valor', c.valor_centavos)::text);
        perform privado.levar(c.caso_id, 'pagar');
        feito := 'paga, caso resolvido';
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

-- ------------------------------------------------------------ RF49: o cancelamento
-- Depois que o servidor tirou a assinatura do Asaas. A proteção vale até o último dia pago; as
-- mensalidades em aberto saem junto (o Asaas apaga as dele), e o caso de inadimplência aberto desta
-- venda vai para a etapa perdida da pipeline dele. A venda continua na etapa em que está.
-- P0002: a venda não tem mensalidade programada. PX004: a proteção já estava cancelada.
create function public.cancelar_protecao(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  autor uuid := (p->>'autor')::uuid;
  quem text := p->>'quem';
  a public.assinaturas;
  ate date;
  abertas int;
  caso record;
  perdida public.etapas;
begin
  perform 1 from public.negociacoes where id = n for update;
  select * into a from public.assinaturas where negociacao_id = n for update;
  if not found then raise exception 'a venda não tem mensalidade programada' using errcode = 'P0002'; end if;
  if a.cancelada_em is not null then raise exception 'a proteção já estava cancelada' using errcode = 'PX004'; end if;

  -- A adesão e a 1ª mensalidade cobrem até a véspera do primeiro vencimento da assinatura; cada
  -- mensalidade paga, até a véspera do vencimento do mês seguinte
  ate := greatest(a.primeiro_vencimento,
    coalesce((select max((b.vencimento + interval '1 month')::date) from public.cobrancas b
               where b.negociacao_id = n and b.tipo = 'mensalidade' and b.status = 'paga'), a.primeiro_vencimento)) - 1;

  update public.assinaturas set cancelada_em = now(), quem_cancelou = quem, cancelada_por = case when quem = 'equipe' then autor end,
      motivo_do_cancelamento = p->>'motivo', detalhe_do_cancelamento = nullif(btrim(p->>'detalhe'), ''), vale_ate = ate, atualizada_em = now()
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
      jsonb_build_object('acao', 'cancelada', 'quem', quem, 'motivo', p->>'motivo', 'vencimento', ate, 'abertas', abertas)::text,
      case when quem = 'equipe' then autor end);
  update public.negociacoes set atualizado_em = now() where id = n;
  return jsonb_build_object('vale_ate', ate, 'abertas', abertas);
end $$;

-- ------------------------------------------------------------ RF50: a troca de plano
-- Depois que o servidor mudou o valor da assinatura no Asaas. O plano vem da cotação mais recente
-- da venda, e o valor, do retrato dela, lido no servidor. As mensalidades que esperam pagamento
-- já saem com o valor novo; as vencidas ficam como foram cobradas.
-- P0002: a venda não tem mensalidade programada. PX002: a cotação já não é a mais recente.
-- PX004: a proteção está cancelada.
create function public.trocar_plano(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  cotacao uuid := (p->>'cotacao_id')::uuid;
  valor bigint := (p->>'valor_centavos')::bigint;
  a public.assinaturas;
  mudadas int;
begin
  perform 1 from public.negociacoes where id = n for update;
  select * into a from public.assinaturas where negociacao_id = n for update;
  if not found then raise exception 'a venda não tem mensalidade programada' using errcode = 'P0002'; end if;
  if a.cancelada_em is not null then raise exception 'a proteção está cancelada' using errcode = 'PX004'; end if;
  if cotacao is distinct from privado.ultima_cotacao(n) then
    raise exception 'a cotação já não é a mais recente' using errcode = 'PX002';
  end if;
  if a.plano is not distinct from p->>'plano' and a.cotacao_id is not distinct from cotacao and a.valor_centavos = valor then
    return jsonb_build_object('resultado', 'igual', 'mudadas', 0);
  end if;

  update public.assinaturas set plano = p->>'plano', plano_nome = p->>'plano_nome', valor_centavos = valor, cotacao_id = cotacao,
      atualizada_em = now()
    where negociacao_id = n;
  update public.cobrancas set plano_nome = p->>'plano_nome', valor_centavos = valor, atualizada_em = now()
    where negociacao_id = n and tipo = 'mensalidade' and status = 'pendente';
  get diagnostics mudadas = row_count;
  insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id)
    values (n, cotacao, 'pagamento',
      jsonb_build_object('acao', 'plano_trocado', 'de', a.plano_nome, 'plano', p->>'plano_nome', 'valor', valor,
        'quem', coalesce(p->>'quem', 'cliente'))::text,
      (p->>'autor')::uuid);
  update public.negociacoes set atualizado_em = now() where id = n;
  return jsonb_build_object('resultado', 'trocado', 'mudadas', mudadas);
end $$;

-- ------------------------------------------------------------ a área do cliente
-- Igual à anterior, com a forma e o cartão (bandeira e final) de cada cobrança, o comprovante dos
-- pagamentos recebidos e, na mensalidade, o plano, o cartão e o cancelamento.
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
              'link', case when b.status in ('pendente', 'vencida') then b.link end
            ) order by b.criada_em desc, b.vencimento desc)
          from (select * from public.cobrancas cb where cb.negociacao_id = g.id order by cb.criada_em desc, cb.vencimento desc limit 24) b
        ), '[]'::jsonb) as cobrancas,
        (select jsonb_build_object('plano', a.plano, 'plano_nome', a.plano_nome, 'valor_centavos', a.valor_centavos,
             'primeiro_vencimento', a.primeiro_vencimento, 'forma', a.forma, 'automatica', a.automatica,
             'cartao_bandeira', a.cartao_bandeira, 'cartao_final', a.cartao_final,
             'cancelada_em', a.cancelada_em, 'quem_cancelou', a.quem_cancelou, 'vale_ate', a.vale_ate)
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

revoke execute on function public.registrar_cobranca(jsonb), public.ip_do_cartao(uuid), public.cancelar_protecao(jsonb),
  public.trocar_plano(jsonb) from public, anon, authenticated;
grant execute on function public.registrar_cobranca(jsonb), public.ip_do_cartao(uuid), public.cancelar_protecao(jsonb),
  public.trocar_plano(jsonb) to service_role;
