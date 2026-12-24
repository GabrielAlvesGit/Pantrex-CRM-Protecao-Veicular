-- Mudar a ordem das pipelines é do administrador. A política da tabela já barrava o vendedor, mas a
-- função respondia como se tivesse dado certo: agora ela recusa e diz por quê, como salvar_pipeline.
create or replace function public.mover_pipeline(pipeline uuid, para_cima boolean) returns void
language plpgsql security invoker set search_path = '' as $$
declare atual public.pipelines; vizinha public.pipelines;
begin
  if (select privado.papel()) is distinct from 'admin' then
    raise exception 'Só o administrador muda as pipelines.' using errcode = '42501';
  end if;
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
