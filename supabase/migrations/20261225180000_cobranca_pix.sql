-- RF44 e RF45: cobrança Pix pelo Asaas (sandbox no teste) e pipeline de inadimplência.
-- O servidor conversa com o Asaas e grava aqui as cobranças e a mensalidade programada. O CPF não
-- fica no banco: vai direto ao Asaas, e a negociação guarda só o id do cliente lá.

-- ------------------------------------------------------------ marcas das pipelines
-- etapa_ao_cobrar: gerar o Pix leva a negociação para lá, e levar o card para lá gera o Pix.
-- etapa_ao_pagar: para onde ela vai quando o pagamento chega. etapa_ao_vencer: onde nasce o caso
-- de inadimplência quando uma mensalidade vence. Só uma pipeline recebe as vencidas.
alter table public.pipelines
  add column etapa_ao_cobrar uuid,
  add column etapa_ao_pagar uuid,
  add column etapa_ao_vencer uuid,
  add constraint etapa_ao_cobrar_da_pipeline foreign key (id, etapa_ao_cobrar)
    references public.etapas (pipeline_id, id) on delete set null (etapa_ao_cobrar) deferrable initially deferred,
  add constraint etapa_ao_pagar_da_pipeline foreign key (id, etapa_ao_pagar)
    references public.etapas (pipeline_id, id) on delete set null (etapa_ao_pagar) deferrable initially deferred,
  add constraint etapa_ao_vencer_da_pipeline foreign key (id, etapa_ao_vencer)
    references public.etapas (pipeline_id, id) on delete set null (etapa_ao_vencer) deferrable initially deferred;
create unique index so_uma_recebe_as_vencidas on public.pipelines ((true)) where etapa_ao_vencer is not null;

-- ------------------------------------------------------------ Vendas ganha "Aguardando pagamento"
-- Entra antes da primeira etapa ganha. As negociações que já estão em Venda e Perdida ficam onde estão.
do $$
declare
  v uuid := (select id from public.pipelines where nome = 'Vendas' order by criada_em limit 1);
  venda public.etapas;
  aguardando uuid := gen_random_uuid();
begin
  if v is null then return; end if;
  select * into venda from public.etapas where pipeline_id = v and tipo = 'ganha' order by ordem limit 1;
  if venda.id is null then return; end if;
  update public.etapas set ordem = ordem + 1 where pipeline_id = v and ordem >= venda.ordem;
  insert into public.etapas (id, pipeline_id, nome, tipo, ordem) values (aguardando, v, 'Aguardando pagamento', 'aberta', venda.ordem);
  update public.pipelines set etapa_ao_cobrar = aguardando, etapa_ao_pagar = venda.id where id = v;
end $$;

-- ------------------------------------------------------------ pipeline Inadimplência
do $$
declare p uuid := gen_random_uuid(); vencida uuid := gen_random_uuid(); regularizada uuid := gen_random_uuid();
begin
  if exists (select from public.pipelines where nome = 'Inadimplência') then return; end if;
  insert into public.pipelines (id, nome, ordem) values (p, 'Inadimplência', coalesce((select max(ordem) + 1 from public.pipelines), 0));
  insert into public.etapas (id, pipeline_id, nome, tipo, ordem) values
    (vencida, p, 'Vencida', 'aberta', 0),
    (gen_random_uuid(), p, 'Cobrada', 'aberta', 1),
    (gen_random_uuid(), p, 'Negociando', 'aberta', 2),
    (regularizada, p, 'Regularizada', 'ganha', 3),
    (gen_random_uuid(), p, 'Cancelada', 'perdida', 4);
  update public.pipelines set etapa_ao_vencer = vencida, etapa_ao_pagar = regularizada where id = p;
end $$;

-- ------------------------------------------------------------ negociações
-- O id do cliente no Asaas e, no caso de inadimplência, a venda de onde ele veio. Só o servidor grava:
-- as colunas novas não entram na permissão de escrita de quem está logado.
alter table public.negociacoes
  add column asaas_cliente text check (asaas_cliente ~ '^cus_\w{1,60}$'),
  add column venda_id uuid references public.negociacoes on delete restrict;
create index on public.negociacoes (venda_id) where venda_id is not null;

-- ------------------------------------------------------------ cobranças
create table public.cobrancas (
  id uuid primary key default gen_random_uuid(),
  negociacao_id uuid not null references public.negociacoes on delete restrict,
  -- RF45: o caso de inadimplência em que a mensalidade vencida entrou
  caso_id uuid references public.negociacoes on delete set null,
  -- primeira: a adesão e a 1ª mensalidade, da cotação. mensalidade: as que o Asaas cria todo mês
  tipo text not null check (tipo in ('primeira', 'mensalidade')),
  cotacao_id uuid references public.cotacoes on delete restrict,
  plano text check (char_length(plano) <= 80),
  plano_nome text check (char_length(plano_nome) <= 120),
  -- Na primeira: a mensalidade que o Asaas passa a cobrar depois do pagamento
  mensalidade_centavos bigint check (mensalidade_centavos > 0),
  asaas_id text not null unique check (asaas_id ~ '^pay_\w{1,60}$'),
  valor_centavos bigint not null check (valor_centavos > 0),
  vencimento date not null,
  status text not null default 'pendente' check (status in ('pendente', 'paga', 'vencida', 'cancelada', 'estornada')),
  pix_copia_e_cola text check (char_length(pix_copia_e_cola) <= 2000),
  -- O QR Code em PNG, como o Asaas manda (base64)
  pix_imagem text check (char_length(pix_imagem) <= 200000),
  -- A página de pagamento do Asaas, que também mostra o Pix
  link text check (link ~ '^https://' and char_length(link) <= 300),
  paga_em timestamptz,
  criado_por uuid references public.perfis on delete restrict,
  criada_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now(),
  check (tipo <> 'primeira' or (cotacao_id is not null and plano is not null and mensalidade_centavos is not null)),
  check (status <> 'paga' or paga_em is not null)
);
-- Um Pix pendente por negociação: dois pedidos ao mesmo tempo não geram duas cobranças
create unique index um_pix_pendente on public.cobrancas (negociacao_id) where tipo = 'primeira' and status = 'pendente';
create index on public.cobrancas (negociacao_id, criada_em desc);
create index on public.cobrancas (caso_id) where caso_id is not null;
create index on public.cobrancas (cotacao_id);
create index on public.cobrancas (criado_por);

-- ------------------------------------------------------------ mensalidade programada
create table public.assinaturas (
  negociacao_id uuid primary key references public.negociacoes on delete restrict,
  asaas_id text not null unique check (asaas_id ~ '^sub_\w{1,60}$'),
  plano_nome text not null check (char_length(plano_nome) <= 120),
  valor_centavos bigint not null check (valor_centavos > 0),
  primeiro_vencimento date not null,
  criada_em timestamptz not null default now()
);

-- ------------------------------------------------------------ avisos do Asaas
-- O Asaas pode mandar o mesmo aviso mais de uma vez: o id fica guardado, e o repetido é ignorado
create table public.asaas_eventos (
  id text primary key check (char_length(id) between 1 and 100),
  evento text not null check (char_length(evento) <= 60),
  pagamento text check (char_length(pagamento) <= 80),
  -- O que o aviso fez, para o administrador conferir em Configuração, Pagamentos
  resultado text check (char_length(resultado) <= 60),
  recebido_em timestamptz not null default now()
);
create index on public.asaas_eventos (recebido_em desc);

-- ------------------------------------------------------------ acesso
do $$
declare t text;
begin
  foreach t in array array['cobrancas', 'assinaturas', 'asaas_eventos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
-- Quem vê a negociação vê as cobranças dela (a política da negociação decide). Só o servidor grava.
create policy ler on public.cobrancas for select to authenticated
  using (negociacao_id in (select id from public.negociacoes) or caso_id in (select id from public.negociacoes));
create policy ler on public.assinaturas for select to authenticated
  using (negociacao_id in (select id from public.negociacoes));
create policy ler on public.asaas_eventos for select to authenticated
  using ((select privado.papel()) = 'admin');

-- O histórico ganha os pagamentos. O detalhe é um JSON pequeno, que a tela conta em português.
alter table public.negociacao_eventos drop constraint negociacao_eventos_tipo_check;
alter table public.negociacao_eventos add constraint negociacao_eventos_tipo_check
  check (tipo in ('criada', 'editada', 'cotacao', 'envio', 'etapa', 'pipeline', 'visualizacao', 'pagamento'));

-- ------------------------------------------------------------ funções internas
-- Leva a negociação para a etapa marcada da pipeline dela e escreve no histórico. O histórico
-- automático só conta o que alguém logado faz; aqui quem move é o sistema, o cliente ou o servidor.
create function privado.levar(negociacao uuid, marco text, autor uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare alvo public.etapas;
begin
  select e.* into alvo
    from public.negociacoes g
    join public.pipelines p on p.id = g.pipeline_id
    join public.etapas atual on atual.id = g.etapa_id
    join public.etapas e on e.id = case marco when 'cobrar' then p.etapa_ao_cobrar when 'pagar' then p.etapa_ao_pagar end
    where g.id = negociacao and e.id <> g.etapa_id
      and case marco
        -- O Pix só leva para a frente, e só de uma etapa aberta
        when 'cobrar' then atual.tipo = 'aberta' and atual.ordem < e.ordem
        -- O pagamento leva de qualquer etapa que não seja ganha: dinheiro na conta é venda
        else atual.tipo <> 'ganha' end;
  if not found then return; end if;
  update public.negociacoes set etapa_id = alvo.id where id = negociacao;
  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe, autor_id) values (negociacao, 'etapa', alvo.nome, autor);
end $$;
revoke execute on function privado.levar(uuid, text, uuid) from public;

-- Uma mensalidade da assinatura, na primeira vez que o servidor ouve falar dela
create function privado.mensalidade_vista(a public.assinaturas, pg jsonb) returns public.cobrancas
language plpgsql security definer set search_path = '' as $$
declare c public.cobrancas;
begin
  insert into public.cobrancas (negociacao_id, tipo, plano_nome, asaas_id, valor_centavos, vencimento, link)
    values (a.negociacao_id, 'mensalidade', a.plano_nome, pg->>'id', round((pg->>'value')::numeric * 100)::bigint, (pg->>'dueDate')::date,
      case when pg->>'invoiceUrl' ~ '^https://' then left(pg->>'invoiceUrl', 300) end)
    on conflict (asaas_id) do nothing
    returning * into c;
  if c.id is null then select * into c from public.cobrancas where asaas_id = pg->>'id' for update; end if;
  return c;
end $$;
revoke execute on function privado.mensalidade_vista(public.assinaturas, jsonb) from public;

-- ------------------------------------------------------------ funções do servidor
-- RF44: grava o Pix que o servidor acabou de criar no Asaas. avancar: a negociação anda para a etapa
-- do Pix (quem gerou foi o cliente, na proposta, ou o vendedor, sem mover). Quando o vendedor leva o
-- card para uma etapa, ele mesmo move, com o histórico no nome dele.
-- 23505: já há um Pix pendente nesta negociação (dois pedidos ao mesmo tempo).
create function public.registrar_pix(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  autor uuid := (p->>'autor')::uuid;
  c public.cobrancas;
begin
  -- Trava a negociação: dois Pix ao mesmo tempo entram em fila
  perform 1 from public.negociacoes where id = n for update;
  if not found then raise exception 'negociação não encontrada' using errcode = 'no_data_found'; end if;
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

-- O Pix foi cancelado no Asaas (troca de plano, ou o vendedor gerou de novo)
create function public.cancelar_cobranca(p_asaas text, p_autor uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.cobrancas;
begin
  update public.cobrancas set status = 'cancelada', atualizada_em = now()
    where asaas_id = p_asaas and status in ('pendente', 'vencida')
    returning * into c;
  if not found then return; end if;
  insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id)
    values (c.negociacao_id, c.cotacao_id, 'pagamento', jsonb_build_object('acao', 'cancelado', 'tipo', c.tipo, 'valor', c.valor_centavos)::text, p_autor);
end $$;

-- RF44: a mensalidade programada no Asaas depois do primeiro pagamento, com as cobranças que ele já
-- criou. false: já estava programada (outro aviso chegou antes), e o servidor apaga a repetida.
create function public.registrar_assinatura(p jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  a public.assinaturas;
  pg jsonb;
begin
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

-- RF44 e RF45: um aviso do Asaas. O servidor já conferiu o token. Aqui o aviso repetido é ignorado e
-- a cobrança muda de situação, com o que vem junto: a venda anda, o caso de inadimplência abre ou se
-- resolve. Devolve o que o servidor ainda faz fora do banco: programar a mensalidade no Asaas.
-- Qualquer erro desfaz tudo, inclusive o registro do aviso, e o Asaas manda de novo.
create function public.receber_aviso_do_asaas(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  aviso text := p->>'event';
  pg jsonb := p->'payment';
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  c public.cobrancas;
  a public.assinaturas;
  venda public.negociacoes;
  caso public.negociacoes;
  destino public.etapas;
  feito text := 'sem mudança';
  programar uuid;
begin
  if coalesce(p->>'id', '') = '' or coalesce(aviso, '') = '' then
    raise exception 'aviso sem id' using errcode = '22023';
  end if;
  insert into public.asaas_eventos (id, evento, pagamento) values (left(p->>'id', 100), left(aviso, 60), left(pg->>'id', 80))
    on conflict (id) do nothing;
  if not found then return jsonb_build_object('resultado', 'repetido'); end if;

  if pg->>'id' is not null then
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
      update public.cobrancas set status = 'paga', paga_em = now(), atualizada_em = now() where id = c.id returning * into c;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento', jsonb_build_object('acao', 'pago', 'tipo', c.tipo, 'valor', c.valor_centavos)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'paga';
      if c.tipo = 'primeira' then
        perform privado.levar(c.negociacao_id, 'pagar');
        programar := c.negociacao_id;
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
      if c.tipo = 'mensalidade' then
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
    if c.status in ('pendente', 'vencida') then
      update public.cobrancas set status = 'cancelada', atualizada_em = now() where id = c.id;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento', jsonb_build_object('acao', 'cancelado', 'tipo', c.tipo, 'valor', c.valor_centavos)::text);
      feito := 'cancelada';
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
  return jsonb_build_object('resultado', feito, 'programar', programar);
end $$;

-- Só o servidor chama, com a chave secreta, depois de falar com o Asaas ou de conferir o token do aviso
revoke execute on function public.registrar_pix(jsonb), public.cancelar_cobranca(text, uuid), public.registrar_assinatura(jsonb),
  public.receber_aviso_do_asaas(jsonb) from public, anon, authenticated;
grant execute on function public.registrar_pix(jsonb), public.cancelar_cobranca(text, uuid), public.registrar_assinatura(jsonb),
  public.receber_aviso_do_asaas(jsonb) to service_role;

-- ------------------------------------------------------------ salvar a pipeline com as marcas do Pix
-- Igual à anterior, com as três marcas novas. A etapa do Pix e a das vencidas são abertas; o
-- pagamento leva para aberta ou ganha. Marcar as vencidas aqui tira a marca da outra pipeline.
-- Sem a chave no pedido (a tela de antes desta versão), a marca fica como está.
create or replace function public.salvar_pipeline(p jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  pid uuid := coalesce((p->>'id')::uuid, gen_random_uuid());
  listadas uuid[] := array(select (e->>'id')::uuid from jsonb_array_elements(p->'etapas') e);
  saiu record;
  destino public.etapas;
begin
  if (select privado.papel()) is distinct from 'admin' then
    raise exception 'Só o administrador muda as pipelines.' using errcode = '42501';
  end if;

  if not exists (select from jsonb_array_elements(p->'etapas') e where e->>'tipo' = 'aberta') then
    raise exception 'A pipeline precisa de pelo menos uma etapa aberta.' using errcode = 'P0001';
  end if;

  insert into public.pipelines (id, nome, arquivada, ordem)
    values (pid, btrim(p->>'nome'), coalesce((p->>'arquivada')::boolean, false),
      coalesce((select max(ordem) + 1 from public.pipelines), 0))
    on conflict (id) do update set nome = excluded.nome, arquivada = excluded.arquivada;

  -- Uma etapa com negociações não muda de tipo: as perdidas ficariam sem motivo, e as ganhas, com ele
  if exists (
    select from jsonb_array_elements(p->'etapas') e join public.etapas atual on atual.id = (e->>'id')::uuid
    where atual.tipo <> e->>'tipo' and exists (select from public.negociacoes n where n.etapa_id = atual.id)
  ) then
    raise exception 'Uma etapa com negociações não pode mudar de tipo. Crie outra etapa e mova as negociações para ela.' using errcode = 'P0001';
  end if;

  insert into public.etapas (id, pipeline_id, nome, tipo, ordem)
    select (x.e->>'id')::uuid, pid, btrim(x.e->>'nome'), x.e->>'tipo', x.i - 1
    from jsonb_array_elements(p->'etapas') with ordinality as x(e, i)
    on conflict (id) do update set nome = excluded.nome, tipo = excluded.tipo, ordem = excluded.ordem
      where etapas.pipeline_id = pid;
  if (select count(*) from public.etapas where pipeline_id = pid and id = any(listadas)) <> cardinality(listadas) then
    raise exception 'Uma das etapas é de outra pipeline. Atualize a página.' using errcode = 'P0001';
  end if;

  for saiu in select e.id, e.nome from public.etapas e where e.pipeline_id = pid and e.id <> all(listadas) loop
    if exists (select from public.negociacoes where etapa_id = saiu.id) then
      select * into destino from public.etapas where id = (p->'destinos'->>saiu.id::text)::uuid and id = any(listadas);
      if not found then
        raise exception 'A etapa % tem negociações. Escolha para onde elas vão antes de apagar.', saiu.nome using errcode = 'P0001';
      end if;
      update public.negociacoes set etapa_id = destino.id,
          motivo_perda = case when destino.tipo = 'perdida' then coalesce(motivo_perda, 'A etapa ' || saiu.nome || ' foi apagada') end
        where etapa_id = saiu.id;
    end if;
    -- O formulário vai para o mesmo destino, se ele for aberto; senão, para a primeira etapa aberta
    update public.formularios set etapa_id = coalesce(
        (select id from public.etapas where id = (p->'destinos'->>saiu.id::text)::uuid and id = any(listadas) and tipo = 'aberta'),
        (select id from public.etapas where pipeline_id = pid and id = any(listadas) and tipo = 'aberta' order by ordem limit 1))
      where etapa_id = saiu.id;
    delete from public.etapas where id = saiu.id;
  end loop;

  if not exists (select from public.pipelines where not arquivada) then
    raise exception 'Deixe pelo menos uma pipeline ativa.' using errcode = 'P0001';
  end if;

  update public.pipelines set etapa_ao_cotar = (p->>'etapa_ao_cotar')::uuid, etapa_ao_enviar = (p->>'etapa_ao_enviar')::uuid,
      etapa_ao_cobrar = case when p ? 'etapa_ao_cobrar' then (p->>'etapa_ao_cobrar')::uuid else etapa_ao_cobrar end,
      etapa_ao_pagar = case when p ? 'etapa_ao_pagar' then (p->>'etapa_ao_pagar')::uuid else etapa_ao_pagar end
    where id = pid;
  if p ? 'etapa_ao_vencer' then
    if p->>'etapa_ao_vencer' is not null then
      update public.pipelines set etapa_ao_vencer = null where id <> pid and etapa_ao_vencer is not null;
    end if;
    update public.pipelines set etapa_ao_vencer = (p->>'etapa_ao_vencer')::uuid where id = pid;
  end if;

  if exists (
    select from public.pipelines g
      join public.etapas e on e.id in (g.etapa_ao_cotar, g.etapa_ao_enviar, g.etapa_ao_cobrar, g.etapa_ao_pagar, g.etapa_ao_vencer)
    where g.id = pid and e.tipo = 'perdida'
  ) then
    raise exception 'O movimento automático não leva para uma etapa perdida.' using errcode = 'P0001';
  end if;
  if exists (
    select from public.pipelines g join public.etapas e on e.id in (g.etapa_ao_cobrar, g.etapa_ao_vencer)
    where g.id = pid and e.tipo <> 'aberta'
  ) then
    raise exception 'A etapa do Pix e a das mensalidades vencidas precisam ser abertas.' using errcode = 'P0001';
  end if;
  return pid;
end $$;
