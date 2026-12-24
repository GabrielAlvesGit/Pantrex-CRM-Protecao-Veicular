-- RF41 e RF42: a conversa do site. Cada conversa guarda a etapa mais adiantada que a pessoa
-- respondeu e, só depois do de acordo, o nome e o celular, para o administrador ver onde os
-- pedidos param e chamar quem saiu no meio. Quem envia vira negociação, e a conversa fica só com
-- a etapa: os dados pessoais passam a morar na negociação.

-- A mesma ordem de src/domain/conversa.ts (ETAPAS_DA_CONVERSA): mude as duas juntas
create function privado.ordem_da_etapa(etapa text) returns int
language sql immutable set search_path = '' as $$
  select array_position(array['abriu', 'acordo', 'nome', 'celular', 'email', 'tipo', 'marca', 'modelo', 'ano', 'uf', 'enviou'], etapa) - 1
$$;
revoke execute on function privado.ordem_da_etapa(text) from public;
grant execute on function privado.ordem_da_etapa(text) to service_role;

create table public.conversas (
  id uuid primary key default gen_random_uuid(),
  formulario_id uuid not null references public.formularios on delete cascade,
  etapa text not null default 'abriu' check (privado.ordem_da_etapa(etapa) is not null),
  -- Seguiu sem o veículo: não quis dizer, não achou na lista ou a tabela FIPE não respondeu
  sem_veiculo boolean not null default false,
  consentiu_em timestamptz,
  cliente_nome text check (char_length(cliente_nome) between 2 and 120),
  cliente_celular text check (cliente_celular ~ '^[0-9]{10,11}$'),
  negociacao_id uuid unique references public.negociacoes on delete set null,
  iniciada_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now(),
  -- Sem o de acordo, nada pessoal fica guardado
  constraint so_com_acordo check (consentiu_em is not null or num_nonnulls(cliente_nome, cliente_celular) = 0)
);
create index on public.conversas (formulario_id, iniciada_em desc);
create index on public.conversas (iniciada_em) where etapa <> 'enviou';

-- Ninguém lê nem escreve direto: o servidor usa as funções abaixo, e o administrador lê o funil
-- pela funil_das_conversas
alter table public.conversas enable row level security;
revoke all on public.conversas from anon, authenticated;
grant all on public.conversas to service_role;

-- ------------------------------------------------------------ funções
-- Só o servidor chama, depois do limite por IP. Aproveita para apagar quem não terminou há mais de
-- 90 dias, com o nome e o celular que tiver deixado.
create function public.iniciar_conversa(p_endereco text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  f public.formularios;
  c uuid;
begin
  select * into f from public.formularios where endereco = p_endereco and ativo;
  if not found or not privado.etapa_de_entrada(f.pipeline_id, f.etapa_id) then
    raise exception 'formulário indisponível' using errcode = 'P0002';
  end if;
  delete from public.conversas where etapa <> 'enviou' and iniciada_em < now() - interval '90 days';
  insert into public.conversas (formulario_id) values (f.id) returning id into c;
  return c;
end $$;

-- Uma resposta: avança a etapa (nunca volta) e guarda o nome e o celular. O servidor já conferiu os
-- valores; aqui vale a ordem das perguntas, para ninguém pular o de acordo.
create function public.registrar_etapa(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.conversas;
  pede_veiculo boolean;
  nova int := privado.ordem_da_etapa(p->>'etapa');
  atual int;
  pulou boolean := coalesce((p->>'sem_veiculo')::boolean, false);
begin
  if nova is null or nova not between 1 and 9 then raise exception 'etapa inválida' using errcode = '22023'; end if;
  select * into c from public.conversas where id = (p->>'conversa')::uuid for update;
  if not found or c.etapa = 'enviou' or c.iniciada_em < now() - interval '1 day' then
    raise exception 'conversa encerrada' using errcode = 'P0003';
  end if;
  select f.pede_veiculo into pede_veiculo from public.formularios f where f.id = c.formulario_id;
  atual := privado.ordem_da_etapa(c.etapa);

  if nova between 5 and 8 and not pede_veiculo then raise exception 'etapa inválida' using errcode = '22023'; end if;
  -- Uma pergunta por vez. Só o veículo fica para trás: do e-mail, ou do meio dele, direto ao estado
  if nova > atual + 1 and not (nova = 9 and atual >= 4 and (pulou or not pede_veiculo)) then
    raise exception 'etapa fora de ordem' using errcode = '22023';
  end if;

  update public.conversas x set
    etapa = case when nova > atual then p->>'etapa' else x.etapa end,
    consentiu_em = case when nova = 1 then coalesce(x.consentiu_em, now()) else x.consentiu_em end,
    cliente_nome = case when nova = 2 then btrim(p->>'nome') else x.cliente_nome end,
    cliente_celular = case when nova = 3 then p->>'celular' else x.cliente_celular end,
    sem_veiculo = case when nova = 9 then pulou and pede_veiculo else x.sem_veiculo end,
    atualizada_em = now()
  where x.id = c.id;
end $$;

-- RF35 e RF41: o pedido do cliente, sem login, sempre no fim de uma conversa. Só o servidor chama,
-- depois de conferir os campos, a isca e o limite por IP. Para a tela, devolve o número do pedido e
-- o primeiro nome e o WhatsApp de quem vai atender; a negociação e o vendedor são para o servidor
-- gerar a cotação.
create or replace function public.receber_formulario(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.conversas;
  f public.formularios;
  quem public.perfis;
  n public.negociacoes;
begin
  if p ? 'conversa' then
    select * into c from public.conversas where id = (p->>'conversa')::uuid for update;
    if not found or c.etapa = 'enviou' or c.iniciada_em < now() - interval '1 day' then
      raise exception 'conversa encerrada' using errcode = 'P0003';
    end if;
    -- Sem o de acordo não há pedido. E ninguém responde a conversa inteira em 5 segundos: só um robô
    if c.consentiu_em is null or c.iniciada_em > now() - interval '5 seconds' then
      raise exception 'conversa incompleta' using errcode = 'P0004';
    end if;
    -- A trava na linha do formulário põe os envios em fila: dois ao mesmo tempo não caem no mesmo vendedor
    select * into f from public.formularios where id = c.formulario_id and ativo for update;
  else
    -- O formulário antigo, até a conversa ser publicada. A próxima migration tira este caminho.
    select * into f from public.formularios where endereco = p->>'endereco' and ativo for update;
  end if;
  if not found or not privado.etapa_de_entrada(f.pipeline_id, f.etapa_id) then
    raise exception 'formulário indisponível' using errcode = 'P0002';
  end if;
  if f.vendedor_id is not null then
    select * into quem from public.perfis where id = f.vendedor_id and ativo;
  else
    -- Rodízio: o vendedor que recebeu pelo formulário há mais tempo, ou que nunca recebeu
    select pf.* into quem from public.perfis pf
      where pf.ativo and pf.papel = 'vendedor' and (f.base_id is null or pf.base_id = f.base_id)
      order by (select max(g.criado_em) from public.negociacoes g where g.vendedor_id = pf.id and g.formulario_id is not null) nulls first, pf.nome
      limit 1;
  end if;
  if quem.id is null then raise exception 'formulário sem vendedor' using errcode = 'P0002'; end if;

  insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, formulario_id, cliente_nome, cliente_celular, cliente_email,
      tipo, marca, modelo, ano_modelo, valor_fipe_centavos, uf)
    values (quem.id, f.pipeline_id, f.etapa_id, f.id, btrim(p->>'cliente_nome'), p->>'cliente_celular', p->>'cliente_email',
      case when f.pede_veiculo then p->>'tipo' end, case when f.pede_veiculo then btrim(p->>'marca') end,
      case when f.pede_veiculo then btrim(p->>'modelo') end, case when f.pede_veiculo then (p->>'ano_modelo')::int end,
      case when f.pede_veiculo then (p->>'valor_fipe_centavos')::bigint end, p->>'uf')
    returning * into n;
  -- Sem autor: quem criou foi o cliente. O detalhe é o nome do formulário
  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe) values (n.id, 'criada', f.nome);
  if c.id is not null then
    update public.conversas set etapa = 'enviou', negociacao_id = n.id, cliente_nome = null, cliente_celular = null, atualizada_em = now()
      where id = c.id;
  end if;

  return jsonb_build_object(
    'numero', n.numero, 'vendedor', split_part(quem.nome, ' ', 1), 'whatsapp', quem.whatsapp,
    'negociacao', to_jsonb(n),
    'autor', jsonb_build_object('id', quem.id, 'nome', quem.nome, 'whatsapp', quem.whatsapp, 'base_id', quem.base_id)
  );
end $$;

-- RF41: a cotação que a conversa gera não tem autor no histórico, e o detalhe diz de onde veio
create or replace function public.gravar_cotacao(p jsonb) returns table (id uuid, numero bigint, token text)
language plpgsql security invoker set search_path = '' as $$
declare
  c public.cotacoes;
  do_site boolean := p->>'origem' = 'site';
begin
  insert into public.cotacoes (token, chave, negociacao_id, criado_por, status, data, valida_ate, mensalidade_centavos, retrato)
    values (p->>'token', (p->>'chave')::uuid, (p->>'negociacao_id')::uuid, (p->>'criado_por')::uuid, p->>'status', (p->>'data')::date,
      (p->>'valida_ate')::date, (p->>'mensalidade_centavos')::bigint, p->'retrato')
    on conflict (chave) do nothing returning * into c;
  if c.id is null then
    select * into c from public.cotacoes x where x.chave = (p->>'chave')::uuid;
  else
    insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id)
      values (c.negociacao_id, c.id, 'cotacao', case when do_site then 'site' end, case when do_site then null else c.criado_por end);
    update public.negociacoes set atualizado_em = now() where negociacoes.id = c.negociacao_id;
    perform privado.avancar(c.negociacao_id, 'cotar');
  end if;
  return query select c.id, c.numero, c.token;
end $$;

-- RF42: o funil de um formulário e quem parou no meio, contados no banco (sem o teto de 1.000
-- linhas da API). Só o administrador.
create function public.funil_das_conversas(p_formulario uuid, p_dias int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  desde timestamptz := now() - make_interval(days => least(greatest(coalesce(p_dias, 30), 1), 365));
begin
  if (select privado.papel()) is distinct from 'admin' then
    raise exception 'só o administrador vê as conversas' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'por_etapa', coalesce((
      select jsonb_object_agg(x.etapa, x.quantos)
      from (select etapa, count(*) as quantos from public.conversas
            where formulario_id = p_formulario and iniciada_em >= desde group by etapa) x
    ), '{}'::jsonb),
    'sem_veiculo', (select count(*) from public.conversas where formulario_id = p_formulario and iniciada_em >= desde and sem_veiculo),
    'pararam_total', (select count(*) from public.conversas
      where formulario_id = p_formulario and iniciada_em >= desde and etapa <> 'enviou' and cliente_nome is not null),
    'pararam', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.atualizada_em desc)
      from (select id, cliente_nome, cliente_celular, etapa, atualizada_em from public.conversas
            where formulario_id = p_formulario and iniciada_em >= desde and etapa <> 'enviou' and cliente_nome is not null
            order by atualizada_em desc limit 50) x
    ), '[]'::jsonb)
  );
end $$;

revoke execute on function public.iniciar_conversa(text), public.registrar_etapa(jsonb) from public, anon, authenticated;
grant execute on function public.iniciar_conversa(text), public.registrar_etapa(jsonb) to service_role;
revoke execute on function public.funil_das_conversas(uuid, int) from public, anon;
grant execute on function public.funil_das_conversas(uuid, int) to authenticated, service_role;
