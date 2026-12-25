-- RF43: de onde veio cada pedido. O servidor lê e classifica a origem (src/domain/origem.ts); aqui ela
-- só é guardada: na conversa, quando começa, e na negociação, quando o pedido entra, junto com a hora
-- em que a conversa começou. O tamanho também é limitado aqui, para nada inchar a linha.
alter table public.conversas add column origem jsonb
  constraint origem_pequena check (origem is null or (jsonb_typeof(origem) = 'object' and octet_length(origem::text) <= 2000));
alter table public.negociacoes add column origem jsonb
  constraint origem_pequena check (origem is null or (jsonb_typeof(origem) = 'object' and octet_length(origem::text) <= 2000));

-- RF31: o nome do plano escolhido, para o cartão do funil, sem trazer o retrato inteiro de cada
-- cotação. O banco calcula a partir do retrato, que não muda, então a coluna também nunca muda.
alter table public.cotacoes add column plano_nome text
  generated always as (jsonb_path_query_first(retrato, '$.resultado.planos[*] ? (@.selecionado == true).nome') #>> '{}') stored;

-- A conversa começa com a origem. O site publicado antes desta versão chama só com o endereço, e
-- continua funcionando: a origem fica vazia.
drop function public.iniciar_conversa(text);
create function public.iniciar_conversa(p_endereco text, p_origem jsonb default null) returns uuid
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
  insert into public.conversas (formulario_id, origem)
    values (f.id, case when jsonb_typeof(p_origem) = 'object' then p_origem end)
    returning id into c;
  return c;
end $$;
revoke execute on function public.iniciar_conversa(text, jsonb) from public, anon, authenticated;
grant execute on function public.iniciar_conversa(text, jsonb) to service_role;

-- O pedido leva a origem da conversa e a hora em que ela começou. O resto é igual ao de 24/12.
create or replace function public.receber_formulario(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.conversas;
  f public.formularios;
  quem public.perfis;
  n public.negociacoes;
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

  insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, formulario_id, cliente_nome, cliente_celular, cliente_email,
      tipo, marca, modelo, ano_modelo, valor_fipe_centavos, uf, origem)
    values (quem.id, f.pipeline_id, f.etapa_id, f.id, btrim(p->>'cliente_nome'), p->>'cliente_celular', p->>'cliente_email',
      case when f.pede_veiculo then p->>'tipo' end, case when f.pede_veiculo then btrim(p->>'marca') end,
      case when f.pede_veiculo then btrim(p->>'modelo') end, case when f.pede_veiculo then (p->>'ano_modelo')::int end,
      case when f.pede_veiculo then (p->>'valor_fipe_centavos')::bigint end, p->>'uf',
      coalesce(c.origem, '{}'::jsonb) || jsonb_build_object('conversa_em', c.iniciada_em))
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

-- RF42 e RF43: as métricas da conversa ganham a origem. Por canal, a conta inteira; por fonte e
-- campanha, as 50 que mais trouxeram conversas, para uma marcação inventada não encher a tela.
-- Conversa de antes de 25/12 não tem origem e aparece como sem registro. O resto é igual.
create or replace function public.funil_das_conversas(p_formulario uuid, p_dias int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  janela int := least(greatest(coalesce(p_dias, 30), 1), 365);
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  desde timestamptz := (hoje - (janela - 1))::timestamp at time zone 'America/Sao_Paulo';
begin
  if (select privado.papel()) is distinct from 'admin' then
    raise exception 'só o administrador vê as conversas' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'hoje', hoje,
    'por_etapa', coalesce((
      select jsonb_object_agg(x.etapa, x.quantos)
      from (select etapa, count(*) as quantos from public.conversas
            where formulario_id = p_formulario and iniciada_em >= desde group by etapa) x
    ), '{}'::jsonb),
    -- Só os dias com conversa; a tela completa os outros com zero
    'por_dia', coalesce((
      select jsonb_agg(jsonb_build_object('dia', x.dia, 'abriram', x.abriram, 'enviaram', x.enviaram) order by x.dia)
      from (select (c.iniciada_em at time zone 'America/Sao_Paulo')::date as dia,
                   count(*) as abriram,
                   count(*) filter (where c.etapa = 'enviou') as enviaram
            from public.conversas c
            where c.formulario_id = p_formulario and c.iniciada_em >= desde
            group by 1) x
    ), '[]'::jsonb),
    'por_canal', coalesce((
      select jsonb_agg(jsonb_build_object('canal', x.canal, 'abriram', x.abriram, 'enviaram', x.enviaram) order by x.abriram desc, x.canal)
      from (select coalesce(c.origem->>'canal', 'sem_registro') as canal,
                   count(*) as abriram,
                   count(*) filter (where c.etapa = 'enviou') as enviaram
            from public.conversas c
            where c.formulario_id = p_formulario and c.iniciada_em >= desde
            group by 1) x
    ), '[]'::jsonb),
    'por_campanha', coalesce((
      select jsonb_agg(jsonb_build_object('canal', x.canal, 'fonte', x.fonte, 'campanha', x.campanha, 'abriram', x.abriram, 'enviaram', x.enviaram)
               order by x.abriram desc, x.enviaram desc)
      from (select c.origem->>'canal' as canal, c.origem->>'fonte' as fonte, c.origem->>'campanha' as campanha,
                   count(*) as abriram,
                   count(*) filter (where c.etapa = 'enviou') as enviaram
            from public.conversas c
            where c.formulario_id = p_formulario and c.iniciada_em >= desde
              and (c.origem ? 'fonte' or c.origem ? 'campanha')
            group by 1, 2, 3
            order by 4 desc, 5 desc
            limit 50) x
    ), '[]'::jsonb),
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

revoke execute on function public.funil_das_conversas(uuid, int) from public, anon;
grant execute on function public.funil_das_conversas(uuid, int) to authenticated, service_role;
