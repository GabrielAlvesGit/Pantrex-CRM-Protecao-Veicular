-- RF44. O Pix da venda sem pagamento em dobro e sem o preço de uma proposta vencida, depois da
-- revisão de segurança de 25/12. Só a função do aviso muda:
-- * o Pix da venda que vence sai do Asaas: o aviso devolve ao servidor o que ele apaga lá, e a
--   cobrança continua "vencida" aqui, para o vendedor saber que o cliente não pagou a tempo;
-- * pago o Pix da venda, os outros Pix dela em aberto também saem do Asaas;
-- * um segundo pagamento da mesma venda fica gravado "em dobro", sem mexer na negociação nem
--   programar outra mensalidade: o vendedor devolve pelo Asaas.
create or replace function public.receber_aviso_do_asaas(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  aviso text := p->>'event';
  pg jsonb := p->'payment';
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  c public.cobrancas;
  a public.assinaturas;
  venda public.negociacoes;
  caso public.negociacoes;
  destino public.etapas;
  feito text := 'sem mudança';
  programar uuid;
  -- As cobranças que o servidor apaga no Asaas depois deste aviso
  apagar text[];
  dobro boolean := false;
begin
  if coalesce(p->>'id', '') = '' or coalesce(aviso, '') = '' then
    raise exception 'aviso sem id' using errcode = '22023';
  end if;
  insert into public.asaas_eventos (id, evento, pagamento) values (left(p->>'id', 100), left(aviso, 60), left(pg->>'id', 80))
    on conflict (id) do nothing;
  if not found then return jsonb_build_object('resultado', 'repetido'); end if;

  if pg->>'id' is not null then
    select * into c from public.cobrancas where asaas_id = pg->>'id' for update;
    if not found and pg->>'subscription' is not null then
      -- Mensalidade nova da assinatura: entra no primeiro aviso dela, seja ele qual for
      select * into a from public.assinaturas where asaas_id = pg->>'subscription';
      if found and pg->>'value' is not null and pg->>'dueDate' is not null then
        c := privado.mensalidade_vista(a, pg);
        feito := 'mensalidade nova';
      end if;
    end if;
  end if;
  if c.id is null then
    update public.asaas_eventos set resultado = 'cobrança de fora do sistema' where id = left(p->>'id', 100);
    return jsonb_build_object('resultado', 'desconhecida');
  end if;

  if aviso in ('PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED') then
    if c.status not in ('paga', 'estornada') then
      -- Outro Pix desta venda já foi pago: este veio a mais, e o vendedor devolve pelo Asaas
      dobro := c.tipo = 'primeira' and exists (
        select from public.cobrancas o
          where o.negociacao_id = c.negociacao_id and o.tipo = 'primeira' and o.status = 'paga' and o.id <> c.id);
      update public.cobrancas set status = 'paga', paga_em = now(), atualizada_em = now() where id = c.id returning * into c;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          (jsonb_build_object('acao', 'pago', 'tipo', c.tipo, 'valor', c.valor_centavos)
            || case when dobro then jsonb_build_object('dobro', true) else '{}'::jsonb end)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'paga';
      if dobro then
        -- A negociação não anda de novo e nenhuma outra mensalidade é programada
        feito := 'paga em dobro';
      elsif c.tipo = 'primeira' then
        perform privado.levar(c.negociacao_id, 'pagar');
        programar := c.negociacao_id;
        -- Os outros Pix da venda saem do Asaas: ninguém paga duas vezes
        apagar := array(select o.asaas_id from public.cobrancas o
          where o.negociacao_id = c.negociacao_id and o.tipo = 'primeira' and o.status in ('pendente', 'vencida'));
      elsif c.caso_id is not null and not exists (select from public.cobrancas where caso_id = c.caso_id and status = 'vencida') then
        -- Não sobrou mensalidade vencida: o caso se resolve sozinho
        insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
          values (c.caso_id, 'pagamento', jsonb_build_object('acao', 'regularizado', 'valor', c.valor_centavos)::text);
        perform privado.levar(c.caso_id, 'pagar');
        feito := 'paga, caso resolvido';
      end if;
    end if;

  elsif aviso = 'PAYMENT_OVERDUE' then
    if c.status = 'pendente' then
      update public.cobrancas set status = 'vencida', atualizada_em = now() where id = c.id returning * into c;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          jsonb_build_object('acao', 'vencido', 'tipo', c.tipo, 'valor', c.valor_centavos, 'vencimento', c.vencimento)::text);
      feito := 'vencida';
      if c.tipo = 'primeira' then
        -- O Pix da venda vale até o vencimento. Depois, sai do Asaas, para ninguém pagar o preço de
        -- uma proposta vencida: o cliente gera outro pela proposta, se ela ainda valer, ou o vendedor
        apagar := array[c.asaas_id];
      elsif c.tipo = 'mensalidade' then
        -- RF45: o caso aberto desta venda, ou um novo na pipeline que recebe as vencidas
        select g.* into caso from public.negociacoes g join public.etapas e on e.id = g.etapa_id
          where g.venda_id = c.negociacao_id and e.tipo = 'aberta'
          order by g.criado_em desc limit 1
          for update of g;
        if caso.id is null then
          select e.* into destino from public.pipelines pp join public.etapas e on e.id = pp.etapa_ao_vencer
            where not pp.arquivada and e.tipo = 'aberta';
          if destino.id is not null then
            select * into venda from public.negociacoes where id = c.negociacao_id;
            insert into public.negociacoes (vendedor_id, pipeline_id, etapa_id, venda_id, asaas_cliente, cliente_nome, cliente_celular,
                cliente_email, placa, tipo, marca, modelo, ano_modelo, valor_fipe_centavos, uf)
              values (venda.vendedor_id, destino.pipeline_id, destino.id, venda.id, venda.asaas_cliente, venda.cliente_nome,
                venda.cliente_celular, venda.cliente_email, venda.placa, venda.tipo, venda.marca, venda.modelo, venda.ano_modelo,
                venda.valor_fipe_centavos, venda.uf)
              returning * into caso;
            insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
              values (caso.id, 'pagamento',
                jsonb_build_object('acao', 'aberto', 'venda', venda.numero, 'valor', c.valor_centavos, 'vencimento', c.vencimento)::text);
            feito := 'vencida, caso aberto';
          end if;
        else
          insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
            values (caso.id, 'pagamento',
              jsonb_build_object('acao', 'vencido', 'tipo', 'mensalidade', 'valor', c.valor_centavos, 'vencimento', c.vencimento)::text);
          update public.negociacoes set atualizado_em = now() where id = caso.id;
          feito := 'vencida, no caso aberto';
        end if;
        if caso.id is not null then update public.cobrancas set caso_id = caso.id where id = c.id; end if;
      end if;
    end if;

  elsif aviso = 'PAYMENT_DELETED' then
    if c.status = 'pendente' or (c.status = 'vencida' and c.tipo = 'mensalidade') then
      update public.cobrancas set status = 'cancelada', atualizada_em = now() where id = c.id;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento', jsonb_build_object('acao', 'cancelado', 'tipo', c.tipo, 'valor', c.valor_centavos)::text);
      feito := 'cancelada';
    elsif c.status = 'vencida' then
      -- O Pix vencido que o próprio servidor tirou do Asaas: aqui ele continua vencido
      feito := 'vencida, fora do Asaas';
    end if;

  elsif aviso = 'PAYMENT_REFUNDED' then
    if c.status = 'paga' then
      update public.cobrancas set status = 'estornada', atualizada_em = now() where id = c.id;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento', jsonb_build_object('acao', 'estornado', 'tipo', c.tipo, 'valor', c.valor_centavos)::text);
      feito := 'devolvida';
    end if;

  elsif aviso = 'PAYMENT_UPDATED' then
    -- Valor ou vencimento mudados no painel do Asaas, enquanto não foi paga. Só a mensalidade volta a
    -- pendente: o Pix da venda tem um pendente por negociação, e outro pode já estar no lugar dele
    if c.status in ('pendente', 'vencida') and pg->>'value' is not null and pg->>'dueDate' is not null then
      update public.cobrancas set valor_centavos = round((pg->>'value')::numeric * 100)::bigint, vencimento = (pg->>'dueDate')::date,
          status = case when c.status = 'vencida' and c.tipo = 'mensalidade' and (pg->>'dueDate')::date >= hoje then 'pendente' else c.status end, atualizada_em = now()
        where id = c.id and (valor_centavos, vencimento) is distinct from (round((pg->>'value')::numeric * 100)::bigint, (pg->>'dueDate')::date);
      if found then feito := 'atualizada'; end if;
    end if;
  end if;

  update public.asaas_eventos set resultado = left(feito, 60) where id = left(p->>'id', 100);
  return jsonb_build_object('resultado', feito, 'programar', programar, 'apagar', to_jsonb(apagar));
end $$;

revoke execute on function public.receber_aviso_do_asaas(jsonb) from public, anon, authenticated;
grant execute on function public.receber_aviso_do_asaas(jsonb) to service_role;
