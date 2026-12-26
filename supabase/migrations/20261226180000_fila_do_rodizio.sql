-- RF55 (26/12): o administrador vê o rodízio dos vendedores na página inicial. Para cada grupo de
-- formulários ativos sem vendedor fixo (a equipe toda ou uma base), a fila de quem recebe os próximos
-- pedidos, na mesma ordem de receber_formulario: primeiro quem nunca recebeu por formulário, depois quem
-- recebeu há mais tempo, por qualquer formulário; no empate, pelo nome. E os formulários com vendedor
-- fixo, que ficam fora do rodízio. Só lê, e só para o administrador.
create function public.fila_do_rodizio() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select privado.papel()) is distinct from 'admin' then
    raise exception 'só o administrador' using errcode = '42501';
  end if;
  return (
    with recebidos as (
      -- O último pedido que cada vendedor recebeu por formulário, e quantos foram
      select distinct on (g.vendedor_id)
             g.vendedor_id, g.criado_em as ultimo_em, g.id as ultimo_id, g.numero as ultimo_numero,
             count(*) over (partition by g.vendedor_id) as total
        from public.negociacoes g
       where g.formulario_id is not null
       order by g.vendedor_id, g.criado_em desc, g.numero desc
    ),
    grupos as (
      select distinct f.base_id from public.formularios f where f.ativo and f.vendedor_id is null
    )
    select jsonb_build_object(
      'grupos', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'base', (select jsonb_build_object('id', b.id, 'nome', b.nome) from public.bases b where b.id = gr.base_id),
                 'formularios', (
                   select coalesce(jsonb_agg(jsonb_build_object('nome', f.nome, 'endereco', f.endereco) order by f.nome), '[]'::jsonb)
                     from public.formularios f
                    where f.ativo and f.vendedor_id is null and f.base_id is not distinct from gr.base_id
                 ),
                 'fila', (
                   select coalesce(jsonb_agg(jsonb_build_object(
                            'id', pf.id,
                            'nome', pf.nome,
                            'ultimo_em', r.ultimo_em,
                            'ultimo_pedido', case when r.ultimo_id is null then null
                                                  else jsonb_build_object('id', r.ultimo_id, 'numero', r.ultimo_numero) end,
                            'recebidos', coalesce(r.total, 0)
                          ) order by r.ultimo_em nulls first, pf.nome), '[]'::jsonb)
                     from public.perfis pf
                     left join recebidos r on r.vendedor_id = pf.id
                    where pf.ativo and pf.papel = 'vendedor' and (gr.base_id is null or pf.base_id = gr.base_id)
                 )
               ) order by gr.base_id is not null, (select b.nome from public.bases b where b.id = gr.base_id))
          from grupos gr
      ), '[]'::jsonb),
      'fixos', coalesce((
        select jsonb_agg(jsonb_build_object('formulario', f.nome, 'endereco', f.endereco, 'vendedor', pf.nome, 'ativo', pf.ativo) order by f.nome)
          from public.formularios f
          join public.perfis pf on pf.id = f.vendedor_id
         where f.ativo
      ), '[]'::jsonb)
    )
  );
end $$;

revoke execute on function public.fila_do_rodizio() from public, anon;
grant execute on function public.fila_do_rodizio() to authenticated;
