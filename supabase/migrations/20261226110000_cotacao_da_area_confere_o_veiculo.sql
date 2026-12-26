-- RF47 (26/12). A cotação que a área do cliente gera depois da correção do veículo só entra se o
-- veículo do retrato ainda for o do pedido. Duas correções do mesmo pedido ao mesmo tempo, em duas
-- abas, podiam gravar a cotação da primeira depois da segunda: o pedido ficava com um veículo e a
-- proposta com outro. Com o pedido travado, a cotação atrasada é recusada (VC002) e vale a da
-- correção que ficou. A cotação do site e a do vendedor não mudam.
-- Fora isso, igual à de 26/12 (o cliente corrige o veículo).
create or replace function public.gravar_cotacao(p jsonb) returns table (id uuid, numero bigint, token text)
language plpgsql security invoker set search_path = '' as $$
declare
  c public.cotacoes;
  g public.negociacoes;
  v jsonb := p->'retrato'->'veiculo';
  sem_vendedor boolean := p->>'origem' in ('site', 'area');
begin
  select * into g from public.negociacoes x where x.id = (p->>'negociacao_id')::uuid for update;
  if not found then raise exception 'negociação não encontrada' using errcode = 'no_data_found'; end if;
  -- Comparado como texto, que é como o retrato chega no JSON
  if p->>'origem' = 'area' and (
    g.tipo is distinct from v->>'tipo'
    or g.marca is distinct from v->>'marca'
    or g.modelo is distinct from v->>'modelo'
    or g.ano_modelo::text is distinct from v->>'ano_modelo'
    or g.valor_fipe_centavos::text is distinct from v->>'valor_fipe_centavos'
  ) then
    raise exception 'o veículo do pedido mudou antes da cotação' using errcode = 'VC002';
  end if;
  insert into public.cotacoes (token, chave, negociacao_id, criado_por, status, data, valida_ate, mensalidade_centavos, retrato)
    values (p->>'token', (p->>'chave')::uuid, (p->>'negociacao_id')::uuid, (p->>'criado_por')::uuid, p->>'status', (p->>'data')::date,
      (p->>'valida_ate')::date, (p->>'mensalidade_centavos')::bigint, p->'retrato')
    on conflict (chave) do nothing returning * into c;
  if c.id is null then
    select * into c from public.cotacoes x where x.chave = (p->>'chave')::uuid;
    -- A mesma chave só repete o pedido da mesma negociação
    if c.negociacao_id is distinct from (p->>'negociacao_id')::uuid then
      raise exception 'chave de outra negociação' using errcode = '22023';
    end if;
  else
    insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id)
      values (c.negociacao_id, c.id, 'cotacao', case when sem_vendedor then p->>'origem' end, case when sem_vendedor then null else c.criado_por end);
    update public.negociacoes set atualizado_em = now() where negociacoes.id = c.negociacao_id;
    perform privado.avancar(c.negociacao_id, 'cotar');
  end if;
  return query select c.id, c.numero, c.token;
end $$;
