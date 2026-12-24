-- Várias pipelines (RF30 a RF33). Cada pipeline tem as suas etapas, e cada etapa é aberta, ganha
-- ou perdida. A negociação passa a apontar para uma etapa, e o veículo vira opcional: só a
-- cotação exige. O sistema abre com Vendas (as etapas do primeiro teste), Reunião e No-show.
--
-- Formulários (RF34 e RF35): o cliente preenche sem login, e o pedido cai na pipeline e na etapa
-- do formulário, para um vendedor escolhido ou para o próximo do rodízio de uma base.

-- ------------------------------------------------------------ pipelines e etapas
create table public.pipelines (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(btrim(nome)) between 2 and 40 and position(':' in nome) = 0),
  ordem int not null default 0,
  arquivada boolean not null default false,
  -- RF32: para onde a negociação vai sozinha ao gerar a cotação e ao enviar a proposta
  etapa_ao_cotar uuid,
  etapa_ao_enviar uuid,
  criada_em timestamptz not null default now()
);

-- O nome não leva ":", que separa a etapa do motivo da perda no histórico
create table public.etapas (
  id uuid primary key default gen_random_uuid(),
  pipeline_id uuid not null references public.pipelines on delete restrict,
  nome text not null check (char_length(btrim(nome)) between 2 and 40 and position(':' in nome) = 0),
  tipo text not null check (tipo in ('aberta', 'ganha', 'perdida')),
  ordem int not null check (ordem >= 0),
  unique (pipeline_id, id),
  -- Adiada: ao reordenar, duas etapas trocam de lugar na mesma transação
  unique (pipeline_id, ordem) deferrable initially deferred
);

-- A etapa marcada é sempre da própria pipeline
alter table public.pipelines
  add constraint etapa_ao_cotar_da_pipeline foreign key (id, etapa_ao_cotar)
    references public.etapas (pipeline_id, id) on delete set null (etapa_ao_cotar) deferrable initially deferred,
  add constraint etapa_ao_enviar_da_pipeline foreign key (id, etapa_ao_enviar)
    references public.etapas (pipeline_id, id) on delete set null (etapa_ao_enviar) deferrable initially deferred;

-- ------------------------------------------------------------ negociações
alter table public.negociacoes
  -- O número do pedido, que o cliente vê na mensagem do WhatsApp
  add column numero bigint generated always as identity unique,
  add column pipeline_id uuid,
  add column etapa_id uuid,
  -- Quando entrou na etapa atual: conta as vendas do mês e o tempo parado
  add column etapa_desde timestamptz;

-- Pipelines de exemplo, e as negociações que já existem vão para a etapa equivalente de Vendas
alter table public.negociacoes disable trigger negociacao_atualizada;
do $$
declare
  vendas uuid := gen_random_uuid();
  reuniao uuid := gen_random_uuid();
  noshow uuid := gen_random_uuid();
  novo uuid := gen_random_uuid();
  cotacao uuid := gen_random_uuid();
  negociando uuid := gen_random_uuid();
  venda uuid := gen_random_uuid();
  perdida uuid := gen_random_uuid();
begin
  insert into public.pipelines (id, nome, ordem) values (vendas, 'Vendas', 0), (reuniao, 'Reunião', 1), (noshow, 'No-show', 2);
  insert into public.etapas (id, pipeline_id, nome, tipo, ordem) values
    (novo, vendas, 'Novo lead', 'aberta', 0),
    (cotacao, vendas, 'Cotação', 'aberta', 1),
    (negociando, vendas, 'Em negociação', 'aberta', 2),
    (venda, vendas, 'Venda', 'ganha', 3),
    (perdida, vendas, 'Perdida', 'perdida', 4),
    (gen_random_uuid(), reuniao, 'Agendada', 'aberta', 0),
    (gen_random_uuid(), reuniao, 'Confirmada', 'aberta', 1),
    (gen_random_uuid(), reuniao, 'Realizada', 'ganha', 2),
    (gen_random_uuid(), reuniao, 'Não compareceu', 'perdida', 3),
    (gen_random_uuid(), noshow, 'Não compareceu', 'aberta', 0),
    (gen_random_uuid(), noshow, 'Tentando remarcar', 'aberta', 1),
    (gen_random_uuid(), noshow, 'Remarcada', 'ganha', 2),
    (gen_random_uuid(), noshow, 'Desistiu', 'perdida', 3);
  -- O comportamento do primeiro teste: cotou, vai para Cotação; enviou, vai para Em negociação
  update public.pipelines set etapa_ao_cotar = cotacao, etapa_ao_enviar = negociando where id = vendas;

  update public.negociacoes set pipeline_id = vendas, etapa_desde = atualizado_em, etapa_id = case etapa
    when 'novo_lead' then novo when 'cotacao' then cotacao when 'em_negociacao' then negociando
    when 'venda' then venda else perdida end;

  -- O histórico passa a guardar o nome da etapa, que continua legível se ela mudar
  update public.negociacao_eventos set detalhe = case split_part(detalhe, ': ', 1)
      when 'novo_lead' then 'Novo lead' when 'cotacao' then 'Cotação' when 'em_negociacao' then 'Em negociação'
      when 'venda' then 'Venda' when 'perdida' then 'Perdida' else split_part(detalhe, ': ', 1) end
    || substr(detalhe, char_length(split_part(detalhe, ': ', 1)) + 1)
    where tipo = 'etapa';
end $$;
alter table public.negociacoes enable trigger negociacao_atualizada;
-- As conferências adiadas do exemplo rodam agora: com elas pendentes, o Postgres não altera as tabelas
set constraints all immediate;

-- Some a etapa fixa do primeiro teste (com as regras e o índice dela)
alter table public.negociacoes drop column etapa;

alter table public.negociacoes
  alter column pipeline_id set not null,
  alter column etapa_id set not null,
  alter column etapa_desde set default now(),
  alter column etapa_desde set not null,
  add constraint negociacoes_pipeline_id_fkey foreign key (pipeline_id) references public.pipelines on delete restrict,
  add constraint etapa_da_pipeline foreign key (pipeline_id, etapa_id) references public.etapas (pipeline_id, id) on delete restrict,
  -- RF33: o veículo é opcional, mas vem inteiro. Placa, ano e estado podem vir sozinhos
  alter column tipo drop not null,
  alter column marca drop not null,
  alter column modelo drop not null,
  alter column valor_fipe_centavos drop not null,
  alter column uf drop not null,
  add constraint veiculo_inteiro check (num_nulls(tipo, marca, modelo, valor_fipe_centavos) in (0, 4));
create index on public.negociacoes (etapa_id, atualizado_em desc);
create index on public.negociacoes (pipeline_id);

-- ------------------------------------------------------------ formulários
create table public.formularios (
  id uuid primary key default gen_random_uuid(),
  -- O fim do link: /f/<endereco>
  endereco text not null unique check (endereco ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(endereco) between 3 and 40),
  nome text not null check (char_length(btrim(nome)) between 2 and 60),
  titulo text not null check (char_length(btrim(titulo)) between 2 and 80),
  texto text not null default '' check (char_length(texto) <= 400),
  pipeline_id uuid not null references public.pipelines on delete restrict,
  etapa_id uuid not null,
  -- Quem recebe: um vendedor escolhido, o rodízio entre os vendedores de uma base ou, sem os dois,
  -- o rodízio na equipe toda
  vendedor_id uuid references public.perfis on delete restrict,
  base_id text references public.bases on delete restrict,
  pede_veiculo boolean not null default true,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  constraint etapa_da_pipeline foreign key (pipeline_id, etapa_id) references public.etapas (pipeline_id, id) on delete restrict,
  check (num_nonnulls(vendedor_id, base_id) <= 1)
);
create index on public.formularios (pipeline_id, etapa_id);
create index on public.formularios (vendedor_id);
create index on public.formularios (base_id);

alter table public.negociacoes add column formulario_id uuid references public.formularios on delete set null;
create index on public.negociacoes (formulario_id, vendedor_id, criado_em desc);

-- Etapa perdida pede o motivo; nas outras ele some. A data de entrada na etapa é do banco.
create function privado.conferir_etapa() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tipo_da_etapa text;
begin
  select e.tipo into tipo_da_etapa from public.etapas e where e.id = new.etapa_id and e.pipeline_id = new.pipeline_id;
  if tipo_da_etapa is null then
    raise exception 'A etapa escolhida não é desta pipeline.' using errcode = 'foreign_key_violation';
  end if;
  if tipo_da_etapa = 'perdida' then
    if new.motivo_perda is null then raise exception 'Escreva o motivo da perda.' using errcode = 'check_violation'; end if;
  else
    new.motivo_perda := null;
  end if;
  if tg_op = 'INSERT' or new.etapa_id <> old.etapa_id then
    new.etapa_desde := now();
  end if;
  return new;
end $$;
revoke execute on function privado.conferir_etapa() from public;
create trigger negociacao_na_etapa before insert or update of pipeline_id, etapa_id, motivo_perda on public.negociacoes
  for each row execute function privado.conferir_etapa();

-- O histórico ganha a troca de pipeline
alter table public.negociacao_eventos drop constraint negociacao_eventos_tipo_check;
alter table public.negociacao_eventos add constraint negociacao_eventos_tipo_check
  check (tipo in ('criada', 'editada', 'cotacao', 'envio', 'etapa', 'pipeline', 'visualizacao'));

-- detalhe: "Em negociação", "Perdida: motivo" ou, de uma pipeline a outra, "Reunião: No-show: Tentando remarcar"
create or replace function privado.registrar_historico() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  autor uuid := (select auth.uid());
  etapa_nova text;
begin
  -- Sem autor é o servidor gravando (cotação, formulário), que escreve o próprio evento
  if autor is null then return null; end if;
  if tg_op = 'INSERT' then
    insert into public.negociacao_eventos (negociacao_id, tipo, autor_id) values (new.id, 'criada', autor);
    return null;
  end if;
  if (old.cliente_nome, old.cliente_celular, old.cliente_email, old.placa, old.tipo, old.marca, old.modelo, old.ano_modelo, old.valor_fipe_centavos, old.uf)
    is distinct from
     (new.cliente_nome, new.cliente_celular, new.cliente_email, new.placa, new.tipo, new.marca, new.modelo, new.ano_modelo, new.valor_fipe_centavos, new.uf) then
    insert into public.negociacao_eventos (negociacao_id, tipo, autor_id) values (new.id, 'editada', autor);
  end if;
  if (old.etapa_id, old.motivo_perda) is distinct from (new.etapa_id, new.motivo_perda) then
    select nome into etapa_nova from public.etapas where id = new.etapa_id;
    if old.pipeline_id <> new.pipeline_id then
      insert into public.negociacao_eventos (negociacao_id, tipo, detalhe, autor_id)
        select new.id, 'pipeline', de.nome || ': ' || para.nome || ': ' || etapa_nova || coalesce(': ' || new.motivo_perda, ''), autor
        from public.pipelines de, public.pipelines para where de.id = old.pipeline_id and para.id = new.pipeline_id;
    else
      insert into public.negociacao_eventos (negociacao_id, tipo, detalhe, autor_id)
        values (new.id, 'etapa', etapa_nova || coalesce(': ' || new.motivo_perda, ''), autor);
    end if;
  end if;
  return null;
end $$;

-- ------------------------------------------------------------ acesso
do $$
declare t text;
begin
  -- Quem está ativo lê; só o administrador cria e muda (pelas funções abaixo)
  foreach t in array array['pipelines', 'etapas', 'formularios'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy ler on public.%I for select to authenticated using ((select privado.papel()) is not null)', t);
    execute format('create policy criar on public.%I for insert to authenticated with check ((select privado.papel()) = ''admin'')', t);
    execute format('create policy mudar on public.%I for update to authenticated using ((select privado.papel()) = ''admin'') with check ((select privado.papel()) = ''admin'')', t);
    execute format('create policy apagar on public.%I for delete to authenticated using ((select privado.papel()) = ''admin'')', t);
  end loop;
end $$;

-- A etapa só muda por mover_negociacao, e a pipeline e a etapa iniciais vêm na criação
grant insert (pipeline_id, etapa_id) on public.negociacoes to authenticated;
grant update (pipeline_id, etapa_id, motivo_perda) on public.negociacoes to authenticated;

-- Formulários de exemplo, com rodízio na equipe toda: o do site cai em Vendas, Novo lead; o da
-- reunião, em Reunião, Agendada
insert into public.formularios (endereco, nome, titulo, texto, pipeline_id, etapa_id, pede_veiculo)
select 'cotacao', 'Cotação do site', 'Quero uma cotação',
  'Conte qual é o seu veículo e onde ele roda. Um consultor chama você no WhatsApp com os planos e os valores.',
  e.pipeline_id, e.id, true
from public.etapas e join public.pipelines p on p.id = e.pipeline_id where p.nome = 'Vendas' and e.ordem = 0
union all
select 'reuniao', 'Agendar conversa', 'Vamos conversar?',
  'Deixe o seu contato e um consultor chama você para marcar uma conversa rápida, sem compromisso.',
  e.pipeline_id, e.id, false
from public.etapas e join public.pipelines p on p.id = e.pipeline_id where p.nome = 'Reunião' and e.ordem = 0;

-- ------------------------------------------------------------ funções
-- Etapa onde a negociação pode começar: aberta ou ganha, numa pipeline ativa
create function privado.etapa_de_entrada(pipeline uuid, etapa uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.etapas e join public.pipelines p on p.id = e.pipeline_id
    where e.id = etapa and e.pipeline_id = pipeline and not p.arquivada and e.tipo <> 'perdida'
  )
$$;
revoke execute on function privado.etapa_de_entrada(uuid, uuid) from public;
grant execute on function privado.etapa_de_entrada(uuid, uuid) to authenticated, service_role;

create or replace function public.salvar_negociacao(p jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare n uuid := (p->>'id')::uuid;
begin
  if n is null then
    if not privado.etapa_de_entrada((p->>'pipeline_id')::uuid, (p->>'etapa_id')::uuid) then
      raise exception 'Essa etapa não recebe negociações novas. Escolha outra.' using errcode = 'P0001';
    end if;
    insert into public.negociacoes (pipeline_id, etapa_id, cliente_nome, cliente_celular, cliente_email, placa, tipo, marca, modelo,
        ano_modelo, valor_fipe_centavos, uf)
      values ((p->>'pipeline_id')::uuid, (p->>'etapa_id')::uuid, btrim(p->>'cliente_nome'), p->>'cliente_celular', p->>'cliente_email',
        p->>'placa', p->>'tipo', btrim(p->>'marca'), btrim(p->>'modelo'), (p->>'ano_modelo')::int, (p->>'valor_fipe_centavos')::bigint, p->>'uf')
      returning id into n;
  else
    update public.negociacoes set cliente_nome = btrim(p->>'cliente_nome'), cliente_celular = p->>'cliente_celular',
      cliente_email = p->>'cliente_email', placa = p->>'placa', tipo = p->>'tipo', marca = btrim(p->>'marca'), modelo = btrim(p->>'modelo'),
      ano_modelo = (p->>'ano_modelo')::int, valor_fipe_centavos = (p->>'valor_fipe_centavos')::bigint, uf = p->>'uf'
      where id = n;
    if not found then raise exception 'negociação não encontrada' using errcode = 'no_data_found'; end if;
  end if;
  return n;
end $$;

-- RF31: a etapa de destino pode ser de outra pipeline; a negociação vai junto
drop function public.mover_negociacao(uuid, text, text);
create function public.mover_negociacao(negociacao uuid, etapa uuid, motivo text default null) returns void
language plpgsql security invoker set search_path = '' as $$
declare destino public.etapas;
begin
  select e.* into destino from public.etapas e join public.pipelines p on p.id = e.pipeline_id where e.id = etapa and not p.arquivada;
  if not found then raise exception 'Essa etapa não existe mais. Atualize a página.' using errcode = 'P0001'; end if;
  update public.negociacoes set pipeline_id = destino.pipeline_id, etapa_id = destino.id,
      motivo_perda = case when destino.tipo = 'perdida' then nullif(btrim(motivo), '') end
    where id = negociacao and etapa_id <> destino.id;
  if not found and not exists (select from public.negociacoes where id = negociacao) then
    raise exception 'negociação não encontrada' using errcode = 'no_data_found';
  end if;
end $$;

-- RF32: avança para a etapa marcada na pipeline, só para a frente e só de uma etapa aberta
create function privado.avancar(negociacao uuid, marco text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.negociacoes g set etapa_id = alvo.id
    from public.pipelines p, public.etapas atual, public.etapas alvo
    where g.id = negociacao and p.id = g.pipeline_id and atual.id = g.etapa_id
      and alvo.id = case marco when 'cotar' then p.etapa_ao_cotar else p.etapa_ao_enviar end
      and atual.tipo = 'aberta' and alvo.tipo <> 'perdida' and atual.ordem < alvo.ordem;
end $$;
revoke execute on function privado.avancar(uuid, text) from public;

create or replace function public.registrar_envio(cotacao uuid, meio text) returns void
language plpgsql security definer set search_path = '' as $$
declare n uuid;
begin
  if meio not in ('whatsapp', 'link') then raise exception 'meio inválido' using errcode = 'check_violation'; end if;
  select g.id into n from public.cotacoes c join public.negociacoes g on g.id = c.negociacao_id
    where c.id = cotacao and c.status = 'ok'
      and (privado.papel() = 'admin' or (privado.papel() is not null and g.vendedor_id = (select auth.uid())));
  if not found then raise exception 'cotação não encontrada' using errcode = 'no_data_found'; end if;
  insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id) values (n, cotacao, 'envio', meio, (select auth.uid()));
  perform privado.avancar(n, 'enviar');
end $$;

create or replace function public.gravar_cotacao(p jsonb) returns table (id uuid, numero bigint, token text)
language plpgsql security invoker set search_path = '' as $$
declare c public.cotacoes;
begin
  insert into public.cotacoes (token, chave, negociacao_id, criado_por, status, data, valida_ate, mensalidade_centavos, retrato)
    values (p->>'token', (p->>'chave')::uuid, (p->>'negociacao_id')::uuid, (p->>'criado_por')::uuid, p->>'status', (p->>'data')::date,
      (p->>'valida_ate')::date, (p->>'mensalidade_centavos')::bigint, p->'retrato')
    on conflict (chave) do nothing returning * into c;
  if c.id is null then
    select * into c from public.cotacoes x where x.chave = (p->>'chave')::uuid;
  else
    insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, autor_id) values (c.negociacao_id, c.id, 'cotacao', c.criado_por);
    update public.negociacoes set atualizado_em = now() where negociacoes.id = c.negociacao_id;
    perform privado.avancar(c.negociacao_id, 'cotar');
  end if;
  return query select c.id, c.numero, c.token;
end $$;

-- RF30: grava a pipeline com as etapas na ordem da lista. Etapa que saiu da lista leva as
-- negociações para o destino escolhido em p.destinos ({ "id da etapa que saiu": "id do destino" }).
create function public.salvar_pipeline(p jsonb) returns uuid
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

  update public.pipelines set etapa_ao_cotar = (p->>'etapa_ao_cotar')::uuid, etapa_ao_enviar = (p->>'etapa_ao_enviar')::uuid where id = pid;
  if exists (
    select from public.pipelines g join public.etapas e on e.id in (g.etapa_ao_cotar, g.etapa_ao_enviar)
    where g.id = pid and e.tipo = 'perdida'
  ) then
    raise exception 'O movimento automático não leva para uma etapa perdida.' using errcode = 'P0001';
  end if;
  return pid;
end $$;

-- Troca a pipeline de lugar com a vizinha, na lista do seletor
create function public.mover_pipeline(pipeline uuid, para_cima boolean) returns void
language plpgsql security invoker set search_path = '' as $$
declare atual public.pipelines; vizinha public.pipelines;
begin
  select * into atual from public.pipelines where id = pipeline;
  if not found then raise exception 'Essa pipeline não existe mais.' using errcode = 'P0001'; end if;
  select * into vizinha from public.pipelines
    where id <> atual.id and case when para_cima then ordem <= atual.ordem else ordem >= atual.ordem end
    order by case when para_cima then -ordem else ordem end, criada_em
    limit 1;
  if not found then return; end if;
  update public.pipelines set ordem = vizinha.ordem + case when vizinha.ordem = atual.ordem then (case when para_cima then -1 else 1 end) else 0 end
    where id = atual.id;
  update public.pipelines set ordem = atual.ordem where id = vizinha.id;
end $$;

-- RF35: o pedido do cliente, sem login. Só o servidor chama, depois de conferir os campos, a isca e o
-- limite por IP. Devolve o número do pedido e o primeiro nome e o WhatsApp de quem vai atender.
create function public.receber_formulario(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  f public.formularios;
  quem public.perfis;
  n public.negociacoes;
begin
  -- A trava na linha do formulário põe os envios em fila: dois ao mesmo tempo não caem no mesmo vendedor
  select * into f from public.formularios where endereco = p->>'endereco' and ativo for update;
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
  return jsonb_build_object('numero', n.numero, 'vendedor', split_part(quem.nome, ' ', 1), 'whatsapp', quem.whatsapp);
end $$;
revoke execute on function public.receber_formulario(jsonb) from public, anon, authenticated;
grant execute on function public.receber_formulario(jsonb) to service_role;

-- Funções novas: só quem está logado (o banco ainda confere o papel). gravar_cotacao segue só do servidor.
revoke execute on function public.mover_negociacao(uuid, uuid, text), public.salvar_pipeline(jsonb), public.mover_pipeline(uuid, boolean)
  from public, anon;
grant execute on function public.mover_negociacao(uuid, uuid, text), public.salvar_pipeline(jsonb), public.mover_pipeline(uuid, boolean)
  to authenticated, service_role;

-- Volta ao normal: as conferências adiadas esperam o fim da transação
set constraints all deferred;
