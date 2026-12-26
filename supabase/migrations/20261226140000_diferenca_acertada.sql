-- RF52 (26/12). A mensalidade paga com um valor diferente do esperado fica para a equipe conferir
-- (20261226013000). Depois de combinar com o cliente, a equipe marca a diferença como acertada:
-- * a mensalidade deixa de contar como pendência do caso de inadimplência;
-- * sem outra pendência, o caso aberto vai para a etapa de pago, como quando o pagamento cai;
-- * o histórico da venda, e o do caso quando há um, conta quem acertou e os valores.
-- Só a equipe que vê a venda ou o caso acerta: o vendedor deles ou o administrador.

alter table public.cobrancas
  add column diferenca_acertada_em timestamptz,
  add column diferenca_acertada_por uuid references public.perfis (id),
  add constraint acerto_so_com_diferenca
    check ((diferenca_acertada_em is null) = (diferenca_acertada_por is null) and (diferenca_acertada_em is null or valor_esperado_centavos is not null));

create or replace function privado.caso_tem_pendencia(p_caso uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.cobrancas
    where caso_id = p_caso
      and (status = 'vencida' or contestada_em is not null
        or (status = 'paga' and valor_esperado_centavos is not null and diferenca_acertada_em is null))
  )
$$;
revoke execute on function privado.caso_tem_pendencia(uuid) from public;

-- DF001: não há diferença a acertar nesta cobrança (outra pessoa acertou antes, ou ela mudou)
create function public.acertar_diferenca(p_cobranca uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  meu_papel text := (select privado.papel());
  quem uuid := (select auth.uid());
  venda uuid;
  c public.cobrancas;
  regularizado boolean := false;
begin
  if meu_papel is null then raise exception 'só a equipe' using errcode = '42501'; end if;
  -- A venda antes da cobrança, na mesma ordem do aviso do Asaas: os dois entram em fila
  select k.negociacao_id into venda from public.cobrancas k where k.id = p_cobranca;
  if not found then raise exception 'cobrança não encontrada' using errcode = 'no_data_found'; end if;
  perform 1 from public.negociacoes where id = venda for update;
  select * into c from public.cobrancas where id = p_cobranca for update;
  if meu_papel <> 'admin' and not exists (
    select from public.negociacoes g where g.id in (c.negociacao_id, c.caso_id) and g.vendedor_id = quem
  ) then
    raise exception 'cobrança não encontrada' using errcode = 'no_data_found';
  end if;
  if c.tipo <> 'mensalidade' or c.status <> 'paga' or c.valor_esperado_centavos is null or c.diferenca_acertada_em is not null then
    raise exception 'nada a acertar' using errcode = 'DF001';
  end if;

  update public.cobrancas set diferenca_acertada_em = now(), diferenca_acertada_por = quem, atualizada_em = now() where id = c.id;
  insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id)
    select g, case when g = c.negociacao_id then c.cotacao_id end, 'pagamento',
      jsonb_build_object('acao', 'diferenca_acertada', 'valor', c.valor_centavos, 'esperado', c.valor_esperado_centavos, 'vencimento', c.vencimento)::text, quem
    from unnest(array[c.negociacao_id, c.caso_id]) g where g is not null;
  update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;

  if c.caso_id is not null and not privado.caso_tem_pendencia(c.caso_id) and exists (
    select from public.negociacoes g join public.etapas e on e.id = g.etapa_id where g.id = c.caso_id and e.tipo = 'aberta'
  ) then
    insert into public.negociacao_eventos (negociacao_id, tipo, detalhe, autor_id)
      values (c.caso_id, 'pagamento', jsonb_build_object('acao', 'regularizado', 'valor', c.valor_centavos, 'acerto', true)::text, quem);
    perform privado.levar(c.caso_id, 'pagar', quem);
    regularizado := true;
  end if;
  return jsonb_build_object('regularizado', regularizado);
end $$;

revoke execute on function public.acertar_diferenca(uuid) from public, anon;
grant execute on function public.acertar_diferenca(uuid) to authenticated;
