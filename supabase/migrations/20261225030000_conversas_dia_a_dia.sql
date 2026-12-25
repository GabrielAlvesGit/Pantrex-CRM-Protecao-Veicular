-- RF42, dia a dia: quantas conversas foram abertas e quantas chegaram ao pedido em cada dia.
--
-- O período passa a contar em dias do calendário de São Paulo, de hoje para trás ("últimos 7 dias" =
-- hoje e os 6 anteriores), para o total de cima e a soma dos dias baterem. A conversa conta no dia
-- em que foi aberta, mesmo que o pedido saia no dia seguinte. Os campos de antes continuam iguais.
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
