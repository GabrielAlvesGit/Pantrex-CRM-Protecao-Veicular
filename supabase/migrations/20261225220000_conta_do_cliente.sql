-- RF47: a conta do cliente. Quem deixa o e-mail na conversa do site cria uma senha e acompanha os
-- pedidos pela área do cliente. A conta é um usuário do Supabase Auth marcado como cliente no
-- app_metadata, que só o servidor grava. Ela não tem perfil, então nenhuma política da equipe a
-- deixa passar: todas dependem de privado.papel(), que lê a tabela perfis.

-- A senha entra na conversa logo depois do e-mail. A mesma ordem de src/domain/conversa.ts
-- (ETAPAS_DA_CONVERSA): mude as duas juntas. As conversas já gravadas guardam o nome da etapa, e
-- todos os nomes continuam valendo.
create or replace function privado.ordem_da_etapa(etapa text) returns int
language sql immutable set search_path = '' as $$
  select array_position(array['abriu', 'acordo', 'nome', 'celular', 'email', 'senha', 'tipo', 'marca', 'modelo', 'ano', 'uf', 'enviou'], etapa) - 1
$$;

-- As posições mudam: de acordo 1, nome 2, celular 3, e-mail 4, senha 5, veículo 6 a 9, estado 10.
-- Quem não deixou o e-mail não vê a senha, então do e-mail se pode ir direto ao veículo. O site
-- publicado antes desta versão nunca manda a senha e continua funcionando.
create or replace function public.registrar_etapa(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.conversas;
  pede_veiculo boolean;
  nova int := privado.ordem_da_etapa(p->>'etapa');
  atual int;
  pulou boolean := coalesce((p->>'sem_veiculo')::boolean, false);
begin
  if nova is null or nova not between 1 and 10 then raise exception 'etapa inválida' using errcode = '22023'; end if;
  select * into c from public.conversas where id = (p->>'conversa')::uuid for update;
  if not found or c.etapa = 'enviou' or c.iniciada_em < now() - interval '1 day' then
    raise exception 'conversa encerrada' using errcode = 'P0003';
  end if;
  select f.pede_veiculo into pede_veiculo from public.formularios f where f.id = c.formulario_id;
  atual := privado.ordem_da_etapa(c.etapa);

  if nova between 6 and 9 and not pede_veiculo then raise exception 'etapa inválida' using errcode = '22023'; end if;
  -- Uma pergunta por vez. Ficam para trás só a senha, do e-mail ao veículo, e o veículo, do e-mail
  -- ou do meio dele direto ao estado
  if nova > atual + 1
     and not (nova = 6 and atual = 4)
     and not (nova = 10 and atual >= 4 and (pulou or not pede_veiculo)) then
    raise exception 'etapa fora de ordem' using errcode = '22023';
  end if;

  update public.conversas x set
    etapa = case when nova > atual then p->>'etapa' else x.etapa end,
    consentiu_em = case when nova = 1 then coalesce(x.consentiu_em, now()) else x.consentiu_em end,
    cliente_nome = case when nova = 2 then btrim(p->>'nome') else x.cliente_nome end,
    cliente_celular = case when nova = 3 then p->>'celular' else x.cliente_celular end,
    sem_veiculo = case when nova = 10 then pulou and pede_veiculo else x.sem_veiculo end,
    atualizada_em = now()
  where x.id = c.id;
end $$;

-- A negociação guarda a conta do cliente que fez o pedido. A equipe só grava as colunas da negociação
-- que recebeu uma a uma, e esta não está entre elas: só o servidor liga o pedido à conta.
alter table public.negociacoes add column conta_id uuid references auth.users (id) on delete set null;
create index on public.negociacoes (conta_id) where conta_id is not null;

-- Que conta usa este e-mail: de cliente, da equipe ou outra. Null: nenhuma. O servidor pergunta
-- antes de criar a conta, para não duplicar e para a equipe não virar cliente.
create function public.tipo_da_conta(p_email text) returns text
language sql stable security definer set search_path = '' as $$
  select case
      when exists (select from public.perfis p where p.id = u.id) then 'equipe'
      when u.raw_app_meta_data ->> 'tipo' = 'cliente' then 'cliente'
      else 'outra'
    end
  from auth.users u
  where lower(u.email) = lower(btrim(p_email))
  limit 1
$$;
revoke execute on function public.tipo_da_conta(text) from public, anon, authenticated;
grant execute on function public.tipo_da_conta(text) to service_role;

-- O pedido entra na conta quando o servidor manda conta_id, depois de conferir a sessão. Aqui o
-- banco confere de novo que é uma conta de cliente; se não for, o pedido entra sem conta, e o
-- cliente não perde o pedido por isso. O resto é igual ao de 25/12 (origem do pedido).
create or replace function public.receber_formulario(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.conversas;
  f public.formularios;
  quem public.perfis;
  n public.negociacoes;
  conta uuid;
begin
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

  if p->>'conta_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select u.id into conta from auth.users u
      where u.id = (p->>'conta_id')::uuid and u.raw_app_meta_data ->> 'tipo' = 'cliente'
        and not exists (select from public.perfis pf where pf.id = u.id);
  end if;

  insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, formulario_id, cliente_nome, cliente_celular, cliente_email,
      tipo, marca, modelo, ano_modelo, valor_fipe_centavos, uf, origem, conta_id)
    values (quem.id, f.pipeline_id, f.etapa_id, f.id, btrim(p->>'cliente_nome'), p->>'cliente_celular', p->>'cliente_email',
      case when f.pede_veiculo then p->>'tipo' end, case when f.pede_veiculo then btrim(p->>'marca') end,
      case when f.pede_veiculo then btrim(p->>'modelo') end, case when f.pede_veiculo then (p->>'ano_modelo')::int end,
      case when f.pede_veiculo then (p->>'valor_fipe_centavos')::bigint end, p->>'uf',
      coalesce(c.origem, '{}'::jsonb) || jsonb_build_object('conversa_em', c.iniciada_em), conta)
    returning * into n;
  -- Sem autor: quem criou foi o cliente. O detalhe é o nome do formulário
  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe) values (n.id, 'criada', f.nome);
  update public.conversas set etapa = 'enviou', negociacao_id = n.id, cliente_nome = null, cliente_celular = null, atualizada_em = now()
    where id = c.id;

  return jsonb_build_object(
    'numero', n.numero, 'vendedor', split_part(quem.nome, ' ', 1), 'whatsapp', quem.whatsapp,
    'negociacao', to_jsonb(n),
    'autor', jsonb_build_object('id', quem.id, 'nome', quem.nome, 'whatsapp', quem.whatsapp, 'base_id', quem.base_id)
  );
end $$;

-- A área do cliente: os pedidos da conta logada, só com o que o cliente pode ver. Nada do
-- histórico interno, das anotações ou dos outros clientes. Roda com a sessão do próprio cliente:
-- quem decide de quem são os pedidos é o auth.uid() do token, conferido pelo Supabase.
create function public.minha_conta() returns jsonb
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
              'tipo', b.tipo, 'status', b.status, 'conferir', b.conferir, 'vencimento', b.vencimento,
              'valor_centavos', b.valor_centavos, 'paga_em', b.paga_em, 'criada_em', b.criada_em,
              'plano_nome', b.plano_nome, 'mensalidade_centavos', b.mensalidade_centavos,
              'link', case when b.status in ('pendente', 'vencida') then b.link end
            ) order by b.criada_em desc)
          from (select * from public.cobrancas cb where cb.negociacao_id = g.id order by cb.criada_em desc limit 24) b
        ), '[]'::jsonb) as cobrancas,
        (select jsonb_build_object('plano_nome', a.plano_nome, 'valor_centavos', a.valor_centavos, 'primeiro_vencimento', a.primeiro_vencimento)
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
revoke execute on function public.minha_conta() from public, anon;
grant execute on function public.minha_conta() to authenticated, service_role;

-- Sem servidor de e-mail próprio, quem esqueceu a senha recebe o link do consultor, pelo WhatsApp.
-- Quem gera o link entra no histórico: o link abre a conta do cliente, então fica dito quem o pediu.
alter table public.negociacao_eventos drop constraint negociacao_eventos_tipo_check;
alter table public.negociacao_eventos add constraint negociacao_eventos_tipo_check
  check (tipo in ('criada', 'editada', 'cotacao', 'envio', 'etapa', 'pipeline', 'visualizacao', 'pagamento', 'conta'));

-- Confere que quem pede vê a negociação (o vendedor dela ou o administrador), escreve no histórico
-- e devolve a conta. O link em si o servidor gera depois, com a chave secreta.
create function public.registrar_link_de_senha(p_negociacao uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  select g.conta_id into c from public.negociacoes g
    where g.id = p_negociacao
      and (privado.papel() = 'admin' or (privado.papel() is not null and g.vendedor_id = (select auth.uid())));
  if not found or c is null then raise exception 'pedido sem conta' using errcode = 'P0002'; end if;
  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe, autor_id) values (p_negociacao, 'conta', 'nova_senha', (select auth.uid()));
  return c;
end $$;
revoke execute on function public.registrar_link_de_senha(uuid) from public, anon;
grant execute on function public.registrar_link_de_senha(uuid) to authenticated;
