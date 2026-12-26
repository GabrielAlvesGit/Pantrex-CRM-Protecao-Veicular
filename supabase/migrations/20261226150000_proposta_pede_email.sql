-- RF51, revisão de segurança (26/12). O link da proposta circula: sem e-mail anotado no pedido, quem
-- usasse o link primeiro ficaria com o pedido de outra pessoa e, depois do pagamento, poderia cancelar
-- a proteção dela. Agora a conta só entra no pedido pela proposta com o e-mail que o consultor anotou:
-- CT003 sem ele, CT002 com outro. O servidor confere antes; o banco confere de novo com o pedido
-- travado. O e-mail do pedido não muda mais aqui.

create or replace function public.vincular_conta_pela_proposta(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  o_email text := lower(btrim(coalesce(p->>'email', '')));
  pedido uuid;
  conta uuid;
  g public.negociacoes;
begin
  if coalesce(p->>'token', '') !~ '^[A-Za-z0-9_-]{22,64}$' or o_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' or char_length(o_email) > 254 then
    raise exception 'pedido incompleto' using errcode = '22023';
  end if;
  select x.negociacao_id into pedido from public.cotacoes x where x.token = p->>'token';
  if not found then raise exception 'proposta não encontrada' using errcode = 'no_data_found'; end if;
  -- Só conta de cliente: a marca fica no app_metadata, que só o servidor grava
  select u.id into conta from auth.users u where lower(u.email) = o_email and u.raw_app_meta_data->>'tipo' = 'cliente';
  if not found then raise exception 'conta não encontrada' using errcode = 'no_data_found'; end if;

  select * into g from public.negociacoes n where n.id = pedido for update;
  if g.conta_id = conta then return jsonb_build_object('numero', g.numero, 'ja_estava', true); end if;
  if g.conta_id is not null then raise exception 'o pedido já está em outra conta' using errcode = 'CT001'; end if;
  if nullif(btrim(g.cliente_email), '') is null then
    raise exception 'o pedido não tem e-mail anotado' using errcode = 'CT003';
  end if;
  if lower(btrim(g.cliente_email)) <> o_email then
    raise exception 'o pedido é de outro e-mail' using errcode = 'CT002';
  end if;
  update public.negociacoes set conta_id = conta where id = g.id;
  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe) values (g.id, 'conta', 'proposta');
  return jsonb_build_object('numero', g.numero, 'ja_estava', false);
end $$;

revoke execute on function public.vincular_conta_pela_proposta(jsonb) from public, anon, authenticated;
grant execute on function public.vincular_conta_pela_proposta(jsonb) to service_role;
