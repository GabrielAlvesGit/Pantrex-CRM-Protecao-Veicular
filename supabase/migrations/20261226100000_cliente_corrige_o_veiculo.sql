-- RF47 (26/12). Pela área dele, o cliente corrige o veículo de um pedido que saiu fora da tabela,
-- ou informa o veículo de um pedido que chegou sem ele. Só o servidor chama: ele confere a sessão,
-- busca o valor de novo na FIPE e cota logo depois, com a base do vendedor do pedido.

-- ------------------------------------------------------------ a correção
-- Com o pedido travado, o banco confere de novo que ele é da conta, está numa etapa aberta, não tem
-- dinheiro nenhum (sem mensalidade e só com cobranças canceladas) e que a última cotação saiu fora
-- da tabela, ou que não há cotação nem veículo. É a mesma regra da tela (correcaoDoVeiculo).
-- O mesmo veículo, com o mesmo valor, não grava nada e devolve mudou = false.
-- P0002 (no_data_found): o pedido não é desta conta. VC001: o pedido não está nesse caso.
-- 22023: o pedido ou o veículo vieram incompletos.
create function public.corrigir_veiculo_do_cliente(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n public.negociacoes;
  depois public.negociacoes;
  ultima public.cotacoes;
  quem public.perfis;
  marca_nova text := btrim(p->>'marca');
  modelo_novo text := btrim(p->>'modelo');
begin
  if coalesce(p->>'conta', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or coalesce(p->>'numero', '') !~ '^[1-9][0-9]{0,17}$' then
    raise exception 'pedido incompleto' using errcode = '22023';
  end if;
  if coalesce(p->>'tipo', '') not in ('carro', 'moto', 'caminhao')
     or coalesce(marca_nova, '') = '' or char_length(marca_nova) > 120
     or coalesce(modelo_novo, '') = '' or char_length(modelo_novo) > 200
     -- O case garante a ordem: só converte o ano depois de ver que são 4 dígitos. Os parênteses
     -- impedem que o then de dentro dele encerre a condição do if
     or (case when coalesce(p->>'ano_modelo', '') ~ '^[0-9]{4}$' then (p->>'ano_modelo')::int not between 1900 and 2100 else true end)
     or coalesce(p->>'valor_fipe_centavos', '') !~ '^[0-9]{1,12}$' then
    raise exception 'veículo incompleto' using errcode = '22023';
  end if;

  select * into n from public.negociacoes g
    where g.conta_id = (p->>'conta')::uuid and g.numero = (p->>'numero')::bigint
    for update;
  if not found then raise exception 'pedido não encontrado' using errcode = 'no_data_found'; end if;

  select * into ultima from public.cotacoes c where c.id = privado.ultima_cotacao(n.id);
  if not exists (select from public.etapas e where e.id = n.etapa_id and e.tipo = 'aberta')
     or exists (select from public.assinaturas a where a.negociacao_id = n.id)
     or exists (select from public.cobrancas b where b.negociacao_id = n.id and b.status <> 'cancelada')
     -- Com proposta, ou com o veículo esperando a cotação do consultor, o resto é com ele
     or (ultima.id is not null and ultima.status <> 'fora_da_tabela')
     or (ultima.id is null and n.marca is not null) then
    raise exception 'nada a corrigir neste pedido' using errcode = 'VC001';
  end if;

  select * into quem from public.perfis pf where pf.id = n.vendedor_id;
  if (n.tipo, n.marca, n.modelo, n.ano_modelo, n.valor_fipe_centavos)
     is not distinct from (p->>'tipo', marca_nova, modelo_novo, (p->>'ano_modelo')::int, (p->>'valor_fipe_centavos')::bigint) then
    return jsonb_build_object('mudou', false, 'vendedor', split_part(quem.nome, ' ', 1));
  end if;

  -- Sem autor na sessão, o gatilho do histórico não escreve: o evento é este, com o que mudou
  update public.negociacoes g
    set tipo = p->>'tipo', marca = marca_nova, modelo = modelo_novo, ano_modelo = (p->>'ano_modelo')::int,
        valor_fipe_centavos = (p->>'valor_fipe_centavos')::bigint, atualizado_em = now()
    where g.id = n.id
    returning * into depois;
  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
    values (n.id, 'editada', jsonb_build_object(
      'quem', 'cliente', 'acao', 'veiculo',
      'de', case when n.marca is not null then jsonb_build_object('marca', n.marca, 'modelo', n.modelo, 'ano_modelo', n.ano_modelo) end,
      'para', jsonb_build_object('marca', depois.marca, 'modelo', depois.modelo, 'ano_modelo', depois.ano_modelo)
    )::text);

  return jsonb_build_object(
    'mudou', true, 'corrigido', n.marca is not null, 'vendedor', split_part(quem.nome, ' ', 1),
    'negociacao', to_jsonb(depois),
    'autor', jsonb_build_object('id', quem.id, 'nome', quem.nome, 'whatsapp', quem.whatsapp, 'base_id', quem.base_id)
  );
end $$;
revoke execute on function public.corrigir_veiculo_do_cliente(jsonb) from public, anon, authenticated;
grant execute on function public.corrigir_veiculo_do_cliente(jsonb) to service_role;

-- ------------------------------------------------------------ a cotação
-- Igual à de 25/12 (Pix sem pagamento em dobro), com uma origem a mais: "area", a cotação que a área
-- do cliente gera depois da correção. Como a do site, entra no histórico sem autor e com a origem.
create or replace function public.gravar_cotacao(p jsonb) returns table (id uuid, numero bigint, token text)
language plpgsql security invoker set search_path = '' as $$
declare
  c public.cotacoes;
  sem_vendedor boolean := p->>'origem' in ('site', 'area');
begin
  perform 1 from public.negociacoes g where g.id = (p->>'negociacao_id')::uuid for update;
  if not found then raise exception 'negociação não encontrada' using errcode = 'no_data_found'; end if;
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
