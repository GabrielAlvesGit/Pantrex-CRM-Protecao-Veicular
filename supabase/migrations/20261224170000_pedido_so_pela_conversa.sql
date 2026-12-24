-- RF41: a conversa está no ar, e o pedido só entra no fim de uma. Sai o caminho do formulário antigo,
-- que aceitava o pedido sem conversa, sem o de acordo gravado e sem o tempo mínimo.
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
      tipo, marca, modelo, ano_modelo, valor_fipe_centavos, uf)
    values (quem.id, f.pipeline_id, f.etapa_id, f.id, btrim(p->>'cliente_nome'), p->>'cliente_celular', p->>'cliente_email',
      case when f.pede_veiculo then p->>'tipo' end, case when f.pede_veiculo then btrim(p->>'marca') end,
      case when f.pede_veiculo then btrim(p->>'modelo') end, case when f.pede_veiculo then (p->>'ano_modelo')::int end,
      case when f.pede_veiculo then (p->>'valor_fipe_centavos')::bigint end, p->>'uf')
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
