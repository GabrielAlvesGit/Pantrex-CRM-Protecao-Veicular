-- RF51 (26/12). O lead que o vendedor cadastrou cria a área do cliente na proposta, antes de pagar:
-- o mesmo e-mail e senha da conversa do site, e o vendedor nunca escolhe a senha de ninguém.
-- * Só o servidor liga a conta ao pedido, e só depois de conferir o e-mail e a senha dela.
-- * Liga uma vez: o pedido que já está numa conta não muda de dono (CT001).
-- * Se o vendedor anotou o e-mail do cliente, a conta precisa ser desse e-mail (CT002). O link da
--   proposta circula: assim quem recebeu o link repassado não fica com o pedido de outra pessoa.
-- * Sem e-mail anotado, o pedido fica com o da conta, e o histórico conta que a área nasceu ali.

create function public.vincular_conta_pela_proposta(p jsonb) returns jsonb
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
  if g.cliente_email is not null and lower(btrim(g.cliente_email)) <> o_email then
    raise exception 'o pedido é de outro e-mail' using errcode = 'CT002';
  end if;
  update public.negociacoes set conta_id = conta, cliente_email = coalesce(cliente_email, o_email) where id = g.id;
  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe) values (g.id, 'conta', 'proposta');
  return jsonb_build_object('numero', g.numero, 'ja_estava', false);
end $$;

revoke execute on function public.vincular_conta_pela_proposta(jsonb) from public, anon, authenticated;
grant execute on function public.vincular_conta_pela_proposta(jsonb) to service_role;
