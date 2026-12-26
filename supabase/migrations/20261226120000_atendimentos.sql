-- RF46 e RF53 (26/12). Atendimentos: a conversa entre o cliente e o consultor sobre um pedido, no
-- lugar do WhatsApp (G, 26/12). O cliente abre pelo pedido, na área dele; o consultor, pela negociação,
-- quando o pedido está numa conta de cliente; e o sistema, quando o cliente cancela a proteção (RF53).
-- * Um aberto por pedido e motivo: abrir de novo põe a mensagem no que já existe.
-- * Em análise → Resolvido (se o cliente responder, volta para análise) → Concluído, com o resumo do
--   consultor. O concluído não recebe mais nada.
-- * Ninguém grava direto. O cliente passa pelo servidor, com a conta conferida na sessão; a equipe,
--   pelas funções daqui, que conferem o papel e de quem é a negociação. O vendedor vê os das
--   negociações dele; o administrador, todos.
-- * Resolver ou concluir sem ter lido o que o cliente acabou de escrever é recusado (AT004).

create table public.atendimentos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  negociacao_id uuid not null references public.negociacoes (id) on delete cascade,
  motivo text not null check (motivo in ('plano', 'pagamento', 'troca', 'cancelamento', 'veiculo', 'outro')),
  titulo text not null check (char_length(btrim(titulo)) between 3 and 80 and titulo ~ '[^[:space:]]'),
  situacao text not null default 'em_analise' check (situacao in ('em_analise', 'resolvido', 'concluido')),
  resumo text check (resumo is null or (char_length(btrim(resumo)) between 10 and 500 and resumo ~ '[^[:space:]]')),
  aberto_por text not null check (aberto_por in ('cliente', 'equipe', 'sistema')),
  aberto_por_id uuid references public.perfis (id),
  criado_em timestamptz not null default now(),
  ultima_de text not null check (ultima_de in ('cliente', 'equipe', 'sistema')),
  ultima_mensagem_em timestamptz not null default now(),
  -- A última vez que a equipe escreveu ou mudou a situação: o aviso de novidade na área do cliente
  novidade_em timestamptz,
  lido_pelo_cliente_em timestamptz,
  concluido_em timestamptz,
  concluido_por uuid references public.perfis (id),
  constraint concluido_com_resumo check ((situacao = 'concluido') = (concluido_em is not null and resumo is not null))
);
create unique index atendimentos_um_aberto_por_motivo on public.atendimentos (negociacao_id, motivo) where situacao <> 'concluido';
create index on public.atendimentos (negociacao_id);

create table public.atendimento_mensagens (
  id bigint generated always as identity primary key,
  atendimento_id uuid not null references public.atendimentos (id) on delete cascade,
  de text not null check (de in ('cliente', 'equipe', 'sistema')),
  autor_id uuid references public.perfis (id),
  texto text not null check (char_length(btrim(texto)) between 1 and 2000 and texto ~ '[^[:space:]]'),
  criada_em timestamptz not null default now(),
  constraint autor_so_da_equipe check ((de = 'equipe') = (autor_id is not null))
);
create index on public.atendimento_mensagens (atendimento_id, id);

-- A equipe lê com as mesmas regras da negociação. O cliente não lê direto: ele não vê negociações.
-- Ninguém grava direto, nem esvazia a tabela: só o servidor e as funções daqui
do $$
declare t text;
begin
  foreach t in array array['atendimentos', 'atendimento_mensagens'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
create policy ler on public.atendimentos for select to authenticated
  using (negociacao_id in (select id from public.negociacoes));
create policy ler on public.atendimento_mensagens for select to authenticated
  using (atendimento_id in (select id from public.atendimentos));

alter table public.negociacao_eventos drop constraint negociacao_eventos_tipo_check;
alter table public.negociacao_eventos add constraint negociacao_eventos_tipo_check
  check (tipo in ('criada', 'editada', 'cotacao', 'envio', 'etapa', 'pipeline', 'visualizacao', 'pagamento', 'conta', 'atendimento'));

-- ------------------------------------------------------------ por dentro
-- Escreve no atendimento e acerta quem falou por último. O cliente ou o sistema respondendo o
-- resolvido o devolve para análise
create function privado.escrever_no_atendimento(p_atendimento uuid, p_de text, p_autor uuid, p_texto text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.atendimento_mensagens (atendimento_id, de, autor_id, texto) values (p_atendimento, p_de, p_autor, btrim(p_texto));
  update public.atendimentos a set
    ultima_de = p_de,
    ultima_mensagem_em = now(),
    novidade_em = case when p_de = 'equipe' then now() else a.novidade_em end,
    lido_pelo_cliente_em = case when p_de = 'cliente' then now() else a.lido_pelo_cliente_em end,
    situacao = case when p_de <> 'equipe' and a.situacao = 'resolvido' then 'em_analise' else a.situacao end
  where a.id = p_atendimento;
end $$;

-- Abre o atendimento do pedido com esse motivo, ou continua o que já está aberto, e escreve a mensagem.
-- A negociação fica travada: duas aberturas ao mesmo tempo, com o mesmo motivo, viram uma só
create function privado.abrir_ou_continuar(p_negociacao uuid, p_motivo text, p_titulo text, p_texto text, p_por text, p_autor uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a public.atendimentos;
  existente boolean := false;
begin
  perform 1 from public.negociacoes n where n.id = p_negociacao for update;
  if not found then raise exception 'pedido não encontrado' using errcode = 'no_data_found'; end if;
  select * into a from public.atendimentos x where x.negociacao_id = p_negociacao and x.motivo = p_motivo and x.situacao <> 'concluido';
  if found then
    existente := true;
  else
    insert into public.atendimentos (negociacao_id, motivo, titulo, aberto_por, aberto_por_id, ultima_de)
      values (p_negociacao, p_motivo, btrim(p_titulo), p_por, p_autor, p_por)
      returning * into a;
    insert into public.negociacao_eventos (negociacao_id, tipo, detalhe, autor_id)
      values (p_negociacao, 'atendimento', jsonb_build_object('acao', 'aberto', 'numero', a.numero, 'motivo', p_motivo, 'quem', p_por)::text, p_autor);
  end if;
  perform privado.escrever_no_atendimento(a.id, p_por, p_autor, p_texto);
  return jsonb_build_object('numero', a.numero, 'existente', existente);
end $$;

-- O atendimento inteiro, com as mensagens (as 300 mais novas) e o primeiro nome de quem é da equipe
create function privado.atendimento_em_json(p_atendimento uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'atendimento', jsonb_build_object(
      'id', a.id, 'numero', a.numero, 'pedido', n.numero, 'negociacao_id', n.id, 'motivo', a.motivo, 'titulo', a.titulo,
      'situacao', a.situacao, 'resumo', a.resumo, 'aberto_por', a.aberto_por, 'criado_em', a.criado_em, 'ultima_de', a.ultima_de,
      'ultima_mensagem_em', a.ultima_mensagem_em, 'novidade_em', a.novidade_em, 'lido_pelo_cliente_em', a.lido_pelo_cliente_em,
      'concluido_em', a.concluido_em, 'concluido_por', split_part(c.nome, ' ', 1),
      'cliente', n.cliente_nome, 'vendedor', split_part(v.nome, ' ', 1), 'tem_conta', n.conta_id is not null),
    'mensagens', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'de', m.de, 'autor', case when m.de = 'equipe' then split_part(pf.nome, ' ', 1) end,
          'texto', m.texto, 'criada_em', m.criada_em) order by m.id)
      from (select * from public.atendimento_mensagens mm where mm.atendimento_id = a.id order by mm.id desc limit 300) m
      left join public.perfis pf on pf.id = m.autor_id), '[]'::jsonb))
  from public.atendimentos a
  join public.negociacoes n on n.id = a.negociacao_id
  join public.perfis v on v.id = n.vendedor_id
  left join public.perfis c on c.id = a.concluido_por
  where a.id = p_atendimento
$$;

create function privado.conferir_conta_e_numero(p jsonb, p_campo text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(p->>'conta', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or coalesce(p->>p_campo, '') !~ '^[1-9][0-9]{0,17}$' then
    raise exception 'atendimento incompleto' using errcode = '22023';
  end if;
end $$;

-- ------------------------------------------------------------ o cliente, pelo servidor
-- Só a chave do servidor chama: ele confere a sessão do cliente e manda a conta

create function public.atendimentos_do_cliente(p_conta uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.ultima_mensagem_em desc), '[]'::jsonb) from (
    select a.id, a.numero, n.numero as pedido, a.motivo, a.titulo, a.situacao, a.resumo, a.aberto_por, a.criado_em,
      a.ultima_de, a.ultima_mensagem_em, a.novidade_em, a.lido_pelo_cliente_em, a.concluido_em
    from public.atendimentos a join public.negociacoes n on n.id = a.negociacao_id
    where n.conta_id = p_conta
    order by a.ultima_mensagem_em desc
    limit 200
  ) x
$$;

-- Abrir é ler: o aviso de novidade some. Só grava quando havia novidade, porque a tela se atualiza sozinha
create function public.atendimento_do_cliente(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  alvo uuid;
begin
  perform privado.conferir_conta_e_numero(p, 'numero');
  select a.id into alvo from public.atendimentos a join public.negociacoes n on n.id = a.negociacao_id
    where a.numero = (p->>'numero')::bigint and n.conta_id = (p->>'conta')::uuid;
  if not found then raise exception 'atendimento não encontrado' using errcode = 'no_data_found'; end if;
  update public.atendimentos set lido_pelo_cliente_em = now()
    where id = alvo and novidade_em is not null and (lido_pelo_cliente_em is null or lido_pelo_cliente_em < novidade_em);
  return privado.atendimento_em_json(alvo);
end $$;

create function public.abrir_atendimento_do_cliente(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pedido uuid;
begin
  perform privado.conferir_conta_e_numero(p, 'pedido');
  select n.id into pedido from public.negociacoes n where n.conta_id = (p->>'conta')::uuid and n.numero = (p->>'pedido')::bigint;
  if not found then raise exception 'pedido não encontrado' using errcode = 'no_data_found'; end if;
  return privado.abrir_ou_continuar(pedido, p->>'motivo', p->>'titulo', p->>'texto', 'cliente', null);
end $$;

create function public.responder_atendimento_do_cliente(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a public.atendimentos;
begin
  perform privado.conferir_conta_e_numero(p, 'numero');
  select x.* into a from public.atendimentos x join public.negociacoes n on n.id = x.negociacao_id
    where x.numero = (p->>'numero')::bigint and n.conta_id = (p->>'conta')::uuid
    for update of x;
  if not found then raise exception 'atendimento não encontrado' using errcode = 'no_data_found'; end if;
  if a.situacao = 'concluido' then raise exception 'atendimento concluído' using errcode = 'AT001'; end if;
  perform privado.escrever_no_atendimento(a.id, 'cliente', null, p->>'texto');
  return jsonb_build_object('situacao', (select situacao from public.atendimentos where id = a.id));
end $$;

-- RF53. O cliente cancelou pela área: o consultor fica sabendo por um atendimento de Cancelamento
create function public.avisar_cancelamento(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pedido uuid;
begin
  perform privado.conferir_conta_e_numero(p, 'pedido');
  select n.id into pedido from public.negociacoes n where n.conta_id = (p->>'conta')::uuid and n.numero = (p->>'pedido')::bigint;
  if not found then raise exception 'pedido não encontrado' using errcode = 'no_data_found'; end if;
  return privado.abrir_ou_continuar(pedido, 'cancelamento', 'Cancelamento da proteção', p->>'texto', 'sistema', null);
end $$;

revoke execute on function privado.escrever_no_atendimento(uuid, text, uuid, text) from public;
revoke execute on function privado.abrir_ou_continuar(uuid, text, text, text, text, uuid) from public;
revoke execute on function privado.atendimento_em_json(uuid) from public;
revoke execute on function privado.conferir_conta_e_numero(jsonb, text) from public;
revoke execute on function public.atendimentos_do_cliente(uuid) from public, anon, authenticated;
revoke execute on function public.atendimento_do_cliente(jsonb) from public, anon, authenticated;
revoke execute on function public.abrir_atendimento_do_cliente(jsonb) from public, anon, authenticated;
revoke execute on function public.responder_atendimento_do_cliente(jsonb) from public, anon, authenticated;
revoke execute on function public.avisar_cancelamento(jsonb) from public, anon, authenticated;
grant execute on function public.atendimentos_do_cliente(uuid) to service_role;
grant execute on function public.atendimento_do_cliente(jsonb) to service_role;
grant execute on function public.abrir_atendimento_do_cliente(jsonb) to service_role;
grant execute on function public.responder_atendimento_do_cliente(jsonb) to service_role;
grant execute on function public.avisar_cancelamento(jsonb) to service_role;

-- ------------------------------------------------------------ a equipe
-- O atendimento que quem está logado pode ver, travado para mudar. Sem papel na equipe, ou de outro vendedor: não acha
create function privado.atendimento_da_equipe(p_numero text, p_travar boolean) returns public.atendimentos
language plpgsql security definer set search_path = '' as $$
declare
  meu_papel text := (select privado.papel());
  a public.atendimentos;
begin
  if meu_papel is null then raise exception 'só a equipe' using errcode = '42501'; end if;
  if coalesce(p_numero, '') !~ '^[1-9][0-9]{0,17}$' then raise exception 'atendimento incompleto' using errcode = '22023'; end if;
  if p_travar then
    select x.* into a from public.atendimentos x join public.negociacoes n on n.id = x.negociacao_id
      where x.numero = p_numero::bigint and (meu_papel = 'admin' or n.vendedor_id = (select auth.uid())) for update of x;
  else
    select x.* into a from public.atendimentos x join public.negociacoes n on n.id = x.negociacao_id
      where x.numero = p_numero::bigint and (meu_papel = 'admin' or n.vendedor_id = (select auth.uid()));
  end if;
  if not found then raise exception 'atendimento não encontrado' using errcode = 'no_data_found'; end if;
  return a;
end $$;

-- A lista, com filtro de situação e, para o administrador, de vendedor. Quem espera resposta vem primeiro
create function public.atendimentos_da_equipe(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  meu_papel text := (select privado.papel());
begin
  if meu_papel is null then raise exception 'só a equipe' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.espera desc, x.ultima_mensagem_em desc) from (
      select a.numero, n.id as negociacao_id, n.numero as pedido, n.cliente_nome as cliente, v.id as vendedor_id,
        split_part(v.nome, ' ', 1) as vendedor, a.motivo, a.titulo, a.situacao, a.aberto_por, a.criado_em, a.ultima_de,
        a.ultima_mensagem_em, a.concluido_em, (a.situacao = 'em_analise' and a.ultima_de <> 'equipe') as espera
      from public.atendimentos a
      join public.negociacoes n on n.id = a.negociacao_id
      join public.perfis v on v.id = n.vendedor_id
      where (meu_papel = 'admin' or n.vendedor_id = (select auth.uid()))
        and (p->>'situacao' is null or a.situacao = p->>'situacao')
        and (meu_papel <> 'admin' or p->>'vendedor' is null or n.vendedor_id::text = p->>'vendedor')
        and (p->>'negociacao' is null or n.id::text = p->>'negociacao')
      order by (a.situacao = 'em_analise' and a.ultima_de <> 'equipe') desc, a.ultima_mensagem_em desc
      limit 300
    ) x), '[]'::jsonb);
end $$;

create function public.atendimento_da_equipe(p_numero bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return privado.atendimento_em_json((privado.atendimento_da_equipe(p_numero::text, false)).id);
end $$;

-- Quantos esperam a equipe: o número no menu do painel
create function public.atendimentos_esperando() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int
  from public.atendimentos a join public.negociacoes n on n.id = a.negociacao_id
  where a.situacao = 'em_analise' and a.ultima_de <> 'equipe'
    and (select privado.papel()) is not null
    and ((select privado.papel()) = 'admin' or n.vendedor_id = (select auth.uid()))
$$;

-- O consultor chama o cliente pela negociação: só com o pedido numa conta, que é por onde ele lê
create function public.abrir_atendimento_da_equipe(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  meu_papel text := (select privado.papel());
  n public.negociacoes;
begin
  if meu_papel is null then raise exception 'só a equipe' using errcode = '42501'; end if;
  if coalesce(p->>'negociacao', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'atendimento incompleto' using errcode = '22023';
  end if;
  select * into n from public.negociacoes g
    where g.id = (p->>'negociacao')::uuid and (meu_papel = 'admin' or g.vendedor_id = (select auth.uid()));
  if not found then raise exception 'pedido não encontrado' using errcode = 'no_data_found'; end if;
  if n.conta_id is null then raise exception 'pedido sem área do cliente' using errcode = 'AT002'; end if;
  return privado.abrir_ou_continuar(n.id, p->>'motivo', p->>'titulo', p->>'texto', 'equipe', (select auth.uid()));
end $$;

create function public.responder_atendimento_da_equipe(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a public.atendimentos := privado.atendimento_da_equipe(p->>'numero', true);
begin
  if a.situacao = 'concluido' then raise exception 'atendimento concluído' using errcode = 'AT001'; end if;
  perform privado.escrever_no_atendimento(a.id, 'equipe', (select auth.uid()), p->>'texto');
  return jsonb_build_object('situacao', a.situacao);
end $$;

-- Resolver, reabrir ou concluir, com o resumo. AT003: a situação já mudou (outra pessoa mexeu antes).
-- AT004: o cliente escreveu depois da última mensagem que a tela mostrava (ultima = o id dela)
create function public.mudar_atendimento(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a public.atendimentos := privado.atendimento_da_equipe(p->>'numero', true);
  acao text := p->>'acao';
  nova text;
begin
  nova := case
    when acao = 'resolver' and a.situacao = 'em_analise' then 'resolvido'
    when acao = 'reabrir' and a.situacao = 'resolvido' then 'em_analise'
    when acao = 'concluir' and a.situacao in ('em_analise', 'resolvido') then 'concluido'
  end;
  if acao is null or acao not in ('resolver', 'reabrir', 'concluir') then raise exception 'ação desconhecida' using errcode = '22023'; end if;
  if nova is null then raise exception 'a situação já mudou' using errcode = 'AT003'; end if;
  if nova = 'concluido' and (char_length(btrim(coalesce(p->>'resumo', ''))) not between 10 and 500 or coalesce(p->>'resumo', '') !~ '[^[:space:]]') then
    raise exception 'resumo do atendimento' using errcode = '22023';
  end if;
  if coalesce(p->>'ultima', '') ~ '^[0-9]{1,18}$' and exists (
    select 1 from public.atendimento_mensagens m
    where m.atendimento_id = a.id and m.de <> 'equipe' and m.id > (p->>'ultima')::bigint
  ) then
    raise exception 'mensagem nova do cliente' using errcode = 'AT004';
  end if;
  update public.atendimentos set
    situacao = nova,
    novidade_em = now(),
    resumo = case when nova = 'concluido' then btrim(p->>'resumo') else resumo end,
    concluido_em = case when nova = 'concluido' then now() end,
    concluido_por = case when nova = 'concluido' then (select auth.uid()) end
  where id = a.id;
  if nova = 'concluido' then
    insert into public.negociacao_eventos (negociacao_id, tipo, detalhe, autor_id)
      values (a.negociacao_id, 'atendimento', jsonb_build_object('acao', 'concluido', 'numero', a.numero, 'resumo', btrim(p->>'resumo'))::text,
        (select auth.uid()));
  end if;
  return jsonb_build_object('situacao', nova);
end $$;

revoke execute on function privado.atendimento_da_equipe(text, boolean) from public;
revoke execute on function public.atendimentos_da_equipe(jsonb) from public, anon;
revoke execute on function public.atendimento_da_equipe(bigint) from public, anon;
revoke execute on function public.atendimentos_esperando() from public, anon;
revoke execute on function public.abrir_atendimento_da_equipe(jsonb) from public, anon;
revoke execute on function public.responder_atendimento_da_equipe(jsonb) from public, anon;
revoke execute on function public.mudar_atendimento(jsonb) from public, anon;
grant execute on function public.atendimentos_da_equipe(jsonb) to authenticated;
grant execute on function public.atendimento_da_equipe(bigint) to authenticated;
grant execute on function public.atendimentos_esperando() to authenticated;
grant execute on function public.abrir_atendimento_da_equipe(jsonb) to authenticated;
grant execute on function public.responder_atendimento_da_equipe(jsonb) to authenticated;
grant execute on function public.mudar_atendimento(jsonb) to authenticated;
