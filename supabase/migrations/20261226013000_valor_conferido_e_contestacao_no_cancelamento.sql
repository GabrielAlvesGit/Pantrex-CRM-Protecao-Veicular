-- Segunda parte da revisão de segurança do cartão, do cancelamento e da troca de plano (RF48 a RF50),
-- com o que as revisões automáticas apontaram em 26/12:
-- * A mensalidade paga com um valor diferente do esperado (fora da troca pedida) guarda o valor pago
--   e o esperado, para a equipe conferir. Ela não troca o plano nem resolve o caso de inadimplência.
-- * Com uma mensalidade vencida no valor da troca pedida, a troca não muda nem sai: pagar essa
--   mensalidade põe o plano novo em vigor (PX006).
-- * Com outra mensalidade vencida, a troca nova espera o pagamento dela (PX007): o Asaas pode mudar o
--   valor da vencida junto com as pendentes, e o cliente pagaria um mês do plano de hoje pelo preço do
--   outro. E só a mensalidade da própria troca, no valor e no plano novos, põe o plano novo em vigor.
-- * O pagamento contestado no cartão não conta para até quando a proteção cancelada vale. Se o banco
--   do cartão der razão à Pantrex, a proteção cancelada volta a valer até o fim do que ele cobre.
-- * Depois do cancelamento, o pagamento contestado no cartão ou devolvido encurta a proteção até o
--   que ainda vale, sem voltar antes de hoje. A conta de até quando ela vale é uma só
--   (privado.cobertura_paga): no cancelamento, na contestação, na devolução e na reversão.

-- ------------------------------------------------------------ a mensalidade paga com outro valor
alter table public.cobrancas
  -- O valor que a mensalidade devia ter, quando o pago foi outro. Null: pago o esperado
  add column valor_esperado_centavos bigint check (valor_esperado_centavos > 0),
  add constraint esperado_so_na_mensalidade_paga
    check (valor_esperado_centavos is null or (tipo = 'mensalidade' and status in ('paga', 'estornada')));

-- O caso tem o que cobrar: mensalidade vencida, pagamento contestado no cartão ou mensalidade paga
-- com outro valor. A contestação perdida continua contando: o caso só sai pela mão da equipe
create or replace function privado.caso_tem_pendencia(p_caso uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from public.cobrancas
    where caso_id = p_caso
      and (status = 'vencida' or contestada_em is not null or (status = 'paga' and valor_esperado_centavos is not null))
  )
$$;

-- ------------------------------------------------------------ RF49: até quando a proteção vale
-- O fim do que foi pago e vale: a adesão e a 1ª mensalidade cobrem até a véspera do primeiro
-- vencimento da assinatura; cada mensalidade paga, até a véspera do vencimento do mês seguinte. O
-- pagamento contestado no cartão ou devolvido não conta, nem a adesão a conferir. Null: nada pago que valha
create function privado.cobertura_paga(p_venda uuid, p_primeiro date) returns date
language sql stable security definer set search_path = '' as $$
  select greatest(
    case when exists (select from public.cobrancas pri where pri.negociacao_id = p_venda and pri.tipo = 'primeira'
                        and pri.status = 'paga' and pri.conferir is null and pri.contestada_em is null)
      then p_primeiro - 1 end,
    (select max((b.vencimento + interval '1 month')::date) - 1 from public.cobrancas b
      where b.negociacao_id = p_venda and b.tipo = 'mensalidade' and b.status = 'paga' and b.contestada_em is null))
$$;

-- Depois do cancelamento, o pagamento contestado ou devolvido encurta a proteção até o que ainda vale,
-- e não antes de hoje: o que já passou não muda, e nada se estende aqui. Devolve a data nova, ou null
-- se nada mudou. Com o dinheiro devolvido no cancelamento, a proteção já acabou no dia
create function privado.encurtar_cancelada(p_venda uuid) returns date
language plpgsql security definer set search_path = '' as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  vale date;
begin
  update public.assinaturas s
    set vale_ate = greatest(privado.cobertura_paga(s.negociacao_id, s.primeiro_vencimento), hoje), atualizada_em = now()
    where s.negociacao_id = p_venda and s.cancelada_em is not null and s.reembolso_centavos is null
      and s.vale_ate > greatest(privado.cobertura_paga(s.negociacao_id, s.primeiro_vencimento), hoje)
    returning s.vale_ate into vale;
  return vale;
end $$;

-- ------------------------------------------------------------ o aviso do Asaas
-- Igual à anterior, com três mudanças: a mensalidade paga com outro valor fica para a equipe
-- conferir; a contestação revertida estende a proteção cancelada; e a contestação ou a devolução
-- depois do cancelamento a encurta.
create or replace function public.receber_aviso_do_asaas(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  aviso text := p->>'event';
  pg jsonb := p->'payment';
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  dona uuid;
  c public.cobrancas;
  a public.assinaturas;
  caso uuid;
  novo boolean;
  feito text := 'sem mudança';
  programar uuid;
  -- As cobranças que o servidor apaga no Asaas depois deste aviso
  apagar text[];
  -- Por que este pagamento não fecha a venda sozinho
  motivo text;
  -- Como o cliente pagou, pelo que o Asaas conta
  forma_paga text;
  valor_pago bigint;
  -- A mensalidade paga no valor da troca pedida: o plano novo passa a valer
  troca_vale boolean := false;
  -- O valor que a mensalidade devia ter, quando o pago foi outro
  esperado bigint;
  -- Até quando a proteção cancelada vale, quando a contestação, a devolução ou a reversão a muda
  vale date;
begin
  if coalesce(p->>'id', '') = '' or coalesce(aviso, '') = '' then
    raise exception 'aviso sem id' using errcode = '22023';
  end if;
  insert into public.asaas_eventos (id, evento, pagamento) values (left(p->>'id', 100), left(aviso, 60), left(pg->>'id', 80))
    on conflict (id) do nothing;
  if not found then return jsonb_build_object('resultado', 'repetido'); end if;

  if pg->>'id' is not null then
    -- A negociação antes da cobrança, na ordem do Pix e da cotação: dois avisos da mesma venda entram
    -- em fila, e o segundo pagamento vê o primeiro
    select k.negociacao_id into dona from public.cobrancas k where k.asaas_id = pg->>'id';
    if dona is null and pg->>'subscription' is not null then
      select s.negociacao_id into dona from public.assinaturas s where s.asaas_id = pg->>'subscription';
    end if;
    if dona is not null then perform 1 from public.negociacoes where id = dona for update; end if;

    select * into c from public.cobrancas where asaas_id = pg->>'id' for update;
    if not found and pg->>'subscription' is not null then
      -- Mensalidade nova da assinatura: entra no primeiro aviso dela, seja ele qual for. Depois do
      -- cancelamento, nenhuma entra
      select * into a from public.assinaturas where asaas_id = pg->>'subscription';
      if found and a.cancelada_em is null and pg->>'value' is not null and pg->>'dueDate' is not null then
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
      if c.tipo = 'primeira' then
        motivo := case
          when exists (select from public.cobrancas o where o.negociacao_id = c.negociacao_id and o.tipo = 'primeira'
                         and o.status = 'paga' and o.conferir is null and o.id <> c.id) then 'dobro'
          when c.status = 'cancelada' then 'cancelado'
          when c.cotacao_id is distinct from privado.ultima_cotacao(c.negociacao_id) then 'antigo'
          when hoje > (select x.valida_ate from public.cotacoes x where x.id = c.cotacao_id) then 'fora_da_validade'
        end;
      end if;
      if c.tipo = 'mensalidade' then
        -- RF50: a troca pedida vale quando a mensalidade dela, no valor e no plano novos, é paga nesse
        -- valor. Outra mensalidade paga no valor da troca não põe o plano novo em vigor. Fora dela, o
        -- valor pago diferente do esperado (um pagamento que cruzou com a troca, por exemplo) fica com
        -- os dois valores, para a equipe conferir
        valor_pago := coalesce(round((pg->>'value')::numeric * 100)::bigint, c.valor_centavos);
        select * into a from public.assinaturas where negociacao_id = c.negociacao_id for update;
        troca_vale := coalesce(a.cancelada_em is null and a.troca_valor_centavos = valor_pago
          and c.valor_centavos = a.troca_valor_centavos and c.plano_nome is not distinct from a.troca_plano_nome, false);
        if not troca_vale and valor_pago <> c.valor_centavos then esperado := c.valor_centavos; end if;
      end if;
      forma_paga := case pg->>'billingType' when 'CREDIT_CARD' then 'cartao' when 'PIX' then 'pix' else c.forma end;
      -- Do cartão, só a bandeira e os 4 últimos números. O que não tiver o formato esperado fica de
      -- fora: um aviso recusado pelo banco travaria a fila do Asaas
      update public.cobrancas set status = 'paga', paga_em = now(), conferir = motivo, forma = forma_paga,
          valor_centavos = coalesce(valor_pago, valor_centavos), valor_esperado_centavos = esperado,
          cartao_bandeira = case when forma_paga = 'cartao' and pg->'creditCard'->>'creditCardBrand' ~ '^[A-Z_]{2,30}$'
            then pg->'creditCard'->>'creditCardBrand' end,
          cartao_final = case when forma_paga = 'cartao' and pg->'creditCard'->>'creditCardNumber' ~ '^[0-9]{4}$'
            then pg->'creditCard'->>'creditCardNumber' end,
          comprovante = case when pg->>'transactionReceiptUrl' ~ '^https://' and char_length(pg->>'transactionReceiptUrl') <= 300
            then pg->>'transactionReceiptUrl' end,
          atualizada_em = now()
        where id = c.id returning * into c;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          (jsonb_build_object('acao', 'pago', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos)
            || case when c.cartao_final is not null then jsonb_build_object('cartao', c.cartao_bandeira, 'final', c.cartao_final) else '{}'::jsonb end
            || case when motivo is not null then jsonb_build_object('conferir', motivo) else '{}'::jsonb end
            || case when esperado is not null then jsonb_build_object('esperado', esperado) else '{}'::jsonb end)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'paga';
      if motivo is not null then
        -- A negociação não anda e nenhuma mensalidade é programada: o vendedor decide
        feito := 'paga, a conferir: ' || motivo;
      elsif c.tipo = 'primeira' then
        perform privado.levar(c.negociacao_id, 'pagar');
        programar := c.negociacao_id;
        -- As outras cobranças da venda saem do Asaas: ninguém paga duas vezes
        apagar := privado.pix_em_aberto(c.negociacao_id);
      elsif esperado is not null then
        -- Nem a troca nem o caso andam sozinhos: a equipe confere a diferença com o cliente
        feito := 'paga, valor a conferir';
      else
        if troca_vale then
          update public.assinaturas set plano = a.troca_plano, plano_nome = a.troca_plano_nome, valor_centavos = a.troca_valor_centavos,
              cotacao_id = coalesce(a.troca_cotacao_id, a.cotacao_id), troca_plano = null, troca_plano_nome = null,
              troca_valor_centavos = null, troca_cotacao_id = null, troca_pedida_em = null, troca_quem = null, troca_autor = null,
              atualizada_em = now()
            where negociacao_id = c.negociacao_id;
          insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
            values (c.negociacao_id, a.troca_cotacao_id, 'pagamento',
              jsonb_build_object('acao', 'plano_trocado', 'de', a.plano_nome, 'plano', a.troca_plano_nome, 'valor', a.troca_valor_centavos,
                'quem', a.troca_quem)::text);
          feito := 'paga, plano trocado';
        end if;
        if c.caso_id is not null and not privado.caso_tem_pendencia(c.caso_id) then
          -- Não sobrou mensalidade vencida nem contestação: o caso se resolve sozinho
          insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
            values (c.caso_id, 'pagamento', jsonb_build_object('acao', 'regularizado', 'valor', c.valor_centavos)::text);
          perform privado.levar(c.caso_id, 'pagar');
          feito := 'paga, caso resolvido';
        end if;
      end if;
    end if;

  elsif aviso in ('PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'PAYMENT_REPROVED_BY_RISK_ANALYSIS') then
    -- O cartão não passou. A cobrança continua em aberto: dá para tentar outro cartão no mesmo link
    if c.status in ('pendente', 'vencida') then
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          jsonb_build_object('acao', 'recusado', 'tipo', c.tipo, 'forma', 'cartao', 'valor', c.valor_centavos)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'cartão recusado';
    end if;

  elsif aviso in ('PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE') then
    -- O cliente pediu ao banco do cartão para desfazer o pagamento: o dinheiro pode voltar para ele.
    -- A venda vai para a inadimplência, como uma mensalidade vencida, e alguém fala com o cliente
    if c.status = 'paga' and c.contestada_em is null then
      update public.cobrancas set contestada_em = now(), atualizada_em = now() where id = c.id returning * into c;
      -- Com a proteção já cancelada, o mês contestado deixa de contar: ela vale até o que ainda vale
      vale := privado.encurtar_cancelada(c.negociacao_id);
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          (jsonb_build_object('acao', 'contestado', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos)
            || case when c.cartao_final is not null then jsonb_build_object('cartao', c.cartao_bandeira, 'final', c.cartao_final) else '{}'::jsonb end
            || case when vale is not null then jsonb_build_object('vale_ate', vale) else '{}'::jsonb end)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'contestada';
      select x.o_caso, x.o_novo into caso, novo from privado.caso_de_inadimplencia(c, 'contestado') x;
      if caso is not null then feito := case when novo then 'contestada, caso aberto' else 'contestada, no caso aberto' end; end if;
    end if;

  elsif aviso = 'PAYMENT_AWAITING_CHARGEBACK_REVERSAL' then
    -- O banco do cartão deu razão à Pantrex: o pagamento vale de novo
    if c.status = 'paga' and c.contestada_em is not null then
      update public.cobrancas set contestada_em = null, atualizada_em = now() where id = c.id returning * into c;
      -- A proteção cancelada durante a contestação volta a valer até o fim do que vale de novo, pela
      -- mesma conta do cancelamento. Só estende: nada encurta aqui
      update public.assinaturas s
        set vale_ate = privado.cobertura_paga(s.negociacao_id, s.primeiro_vencimento), atualizada_em = now()
        where s.negociacao_id = c.negociacao_id and s.cancelada_em is not null and s.reembolso_centavos is null
          and s.vale_ate < privado.cobertura_paga(s.negociacao_id, s.primeiro_vencimento)
        returning s.vale_ate into vale;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          (jsonb_build_object('acao', 'contestacao_revertida', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos)
            || case when vale is not null then jsonb_build_object('vale_ate', vale) else '{}'::jsonb end)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'contestação revertida';
      if c.caso_id is not null and not privado.caso_tem_pendencia(c.caso_id) then
        insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
          values (c.caso_id, 'pagamento', jsonb_build_object('acao', 'regularizado', 'valor', c.valor_centavos)::text);
        perform privado.levar(c.caso_id, 'pagar');
        feito := 'contestação revertida, caso resolvido';
      end if;
    end if;

  elsif aviso = 'PAYMENT_OVERDUE' then
    if c.status = 'pendente' then
      update public.cobrancas set status = 'vencida', atualizada_em = now() where id = c.id returning * into c;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          jsonb_build_object('acao', 'vencido', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos, 'vencimento', c.vencimento)::text);
      feito := 'vencida';
      if c.tipo = 'primeira' then
        -- A cobrança da venda vale até o vencimento. Depois, sai do Asaas: o cliente gera outra pela
        -- proposta, se ela ainda valer, ou o vendedor gera pelo painel
        apagar := array[c.asaas_id];
      elsif c.tipo = 'mensalidade' then
        select x.o_caso, x.o_novo into caso, novo from privado.caso_de_inadimplencia(c, 'vencida') x;
        if caso is not null then feito := case when novo then 'vencida, caso aberto' else 'vencida, no caso aberto' end; end if;
      end if;
    end if;

  elsif aviso = 'PAYMENT_DELETED' then
    if c.status = 'pendente' or (c.status = 'vencida' and c.tipo = 'mensalidade') then
      update public.cobrancas set status = 'cancelada', atualizada_em = now() where id = c.id;
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          jsonb_build_object('acao', 'cancelado', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos)::text);
      feito := 'cancelada';
    elsif c.status = 'vencida' then
      -- A cobrança vencida que o próprio servidor tirou do Asaas: aqui ela continua vencida
      feito := 'vencida, fora do Asaas';
    end if;

  elsif aviso = 'PAYMENT_REFUNDED' then
    if c.status = 'paga' then
      update public.cobrancas set status = 'estornada', atualizada_em = now() where id = c.id;
      -- Devolvido depois do cancelamento (pelo painel do Asaas, por exemplo), o mês deixa de contar
      vale := privado.encurtar_cancelada(c.negociacao_id);
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          (jsonb_build_object('acao', 'estornado', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos)
            || case when vale is not null then jsonb_build_object('vale_ate', vale) else '{}'::jsonb end)::text);
      feito := 'devolvida';
    end if;

  elsif aviso = 'PAYMENT_REFUND_DENIED' then
    -- A devolução não aconteceu (no Pix, quando ela é cancelada): o dinheiro não voltou para o
    -- cliente, e a equipe precisa saber para devolver de outro jeito
    if c.status = 'paga' then
      insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe)
        values (c.negociacao_id, c.cotacao_id, 'pagamento',
          jsonb_build_object('acao', 'devolucao_negada', 'tipo', c.tipo, 'forma', c.forma, 'valor', c.valor_centavos)::text);
      update public.negociacoes set atualizado_em = now() where id = c.negociacao_id;
      feito := 'devolução negada';
    end if;

  elsif aviso = 'PAYMENT_UPDATED' then
    -- Valor ou vencimento mudados no painel do Asaas, enquanto não foi paga. Só a mensalidade volta a
    -- pendente: a cobrança da venda tem uma pendente por negociação, e outra pode já estar no lugar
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

-- ------------------------------------------------------------ RF50: a troca de plano
-- Com uma mensalidade vencida no valor da troca pedida, pagar essa mensalidade põe o plano novo em
-- vigor. Antes disso, a troca não muda nem sai: o Asaas pode não mudar o valor da vencida, e o
-- cliente pagaria pelo plano de hoje o preço do outro.
create function privado.sem_vencida_na_troca(a public.assinaturas) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if a.troca_valor_centavos is not null and exists (
    select from public.cobrancas
    where negociacao_id = a.negociacao_id and tipo = 'mensalidade' and status = 'vencida'
      and valor_centavos = a.troca_valor_centavos and plano_nome is not distinct from a.troca_plano_nome
  ) then
    raise exception 'há mensalidade vencida no valor da troca pedida' using errcode = 'PX006';
  end if;
end $$;

-- Iguais às anteriores, com a trava da mensalidade vencida no valor da troca pedida (PX006). A troca
-- nova também espera outra mensalidade vencida ser paga (PX007); desistir da troca pedida, não
create or replace function public.trocar_plano(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  cotacao uuid := (p->>'cotacao_id')::uuid;
  valor bigint := (p->>'valor_centavos')::bigint;
  quem text := coalesce(p->>'quem', 'cliente');
  autor uuid := case when coalesce(p->>'quem', 'cliente') = 'equipe' then (p->>'autor')::uuid end;
  a public.assinaturas;
  mudadas int;
begin
  perform 1 from public.negociacoes where id = n for update;
  perform privado.usar_reserva(n, nullif(p->>'reserva', '')::uuid);
  select * into a from public.assinaturas where negociacao_id = n for update;
  if not found then raise exception 'a venda não tem mensalidade programada' using errcode = 'P0002'; end if;
  if a.cancelada_em is not null then raise exception 'a proteção está cancelada' using errcode = 'PX004'; end if;
  if cotacao is distinct from privado.ultima_cotacao(n) then
    raise exception 'a cotação já não é a mais recente' using errcode = 'PX002';
  end if;
  if a.plano is not distinct from p->>'plano' and a.valor_centavos = valor then
    if a.troca_valor_centavos is null then return jsonb_build_object('resultado', 'igual', 'mudadas', 0); end if;
    perform privado.sem_vencida_na_troca(a);
    mudadas := privado.desfazer_troca(a, quem, autor);
    return jsonb_build_object('resultado', 'desfeita', 'mudadas', mudadas);
  end if;
  if a.troca_plano is not distinct from p->>'plano' and a.troca_valor_centavos = valor then
    return jsonb_build_object('resultado', 'igual', 'mudadas', 0);
  end if;
  perform privado.sem_vencida_na_troca(a);
  -- Com outra mensalidade vencida, a troca nova espera o pagamento dela: o Asaas pode mudar o valor da
  -- vencida junto com as pendentes, e o cliente pagaria um mês do plano de hoje pelo preço do outro
  if exists (select from public.cobrancas where negociacao_id = n and tipo = 'mensalidade' and status = 'vencida') then
    raise exception 'há mensalidade vencida: a troca nova espera o pagamento dela' using errcode = 'PX007';
  end if;

  update public.assinaturas set troca_plano = p->>'plano', troca_plano_nome = p->>'plano_nome', troca_valor_centavos = valor,
      troca_cotacao_id = cotacao, troca_pedida_em = now(), troca_quem = quem, troca_autor = autor, atualizada_em = now()
    where negociacao_id = n;
  -- As mensalidades que esperam pagamento já saem com o valor novo, como no Asaas
  update public.cobrancas set plano_nome = p->>'plano_nome', valor_centavos = valor, atualizada_em = now()
    where negociacao_id = n and tipo = 'mensalidade' and status = 'pendente';
  get diagnostics mudadas = row_count;
  insert into public.negociacao_eventos (negociacao_id, cotacao_id, tipo, detalhe, autor_id)
    values (n, cotacao, 'pagamento',
      jsonb_build_object('acao', 'troca_pedida', 'de', a.plano_nome, 'plano', p->>'plano_nome', 'valor', valor, 'quem', quem)::text,
      autor);
  update public.negociacoes set atualizado_em = now() where id = n;
  return jsonb_build_object('resultado', 'pedida', 'mudadas', mudadas);
end $$;

create or replace function public.desfazer_troca(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  quem text := coalesce(p->>'quem', 'cliente');
  a public.assinaturas;
  mudadas int;
begin
  perform 1 from public.negociacoes where id = n for update;
  perform privado.usar_reserva(n, nullif(p->>'reserva', '')::uuid);
  select * into a from public.assinaturas where negociacao_id = n for update;
  if not found then raise exception 'a venda não tem mensalidade programada' using errcode = 'P0002'; end if;
  if a.cancelada_em is not null then raise exception 'a proteção está cancelada' using errcode = 'PX004'; end if;
  if a.troca_valor_centavos is null then return jsonb_build_object('resultado', 'sem_troca', 'mudadas', 0); end if;
  perform privado.sem_vencida_na_troca(a);
  mudadas := privado.desfazer_troca(a, quem, case when quem = 'equipe' then (p->>'autor')::uuid end);
  return jsonb_build_object('resultado', 'desfeita', 'mudadas', mudadas);
end $$;

-- ------------------------------------------------------------ RF49: o cancelamento
-- Igual ao anterior, sem contar o pagamento contestado no cartão para até quando a proteção vale, pela
-- conta única de privado.cobertura_paga
create or replace function public.cancelar_protecao(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n uuid := (p->>'negociacao_id')::uuid;
  autor uuid := (p->>'autor')::uuid;
  quem text := p->>'quem';
  reembolso bigint := nullif((p->>'reembolso_centavos')::bigint, 0);
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  a public.assinaturas;
  ate date;
  abertas int;
  caso record;
  perdida public.etapas;
begin
  perform 1 from public.negociacoes where id = n for update;
  perform privado.usar_reserva(n, nullif(p->>'reserva', '')::uuid);
  select * into a from public.assinaturas where negociacao_id = n for update;
  if not found then raise exception 'a venda não tem mensalidade programada' using errcode = 'P0002'; end if;
  if a.cancelada_em is not null then raise exception 'a proteção já estava cancelada' using errcode = 'PX004'; end if;

  if reembolso is not null then
    -- O pagamento voltou para o cliente: a proteção acaba hoje
    ate := hoje;
  else
    -- Até o fim do que foi pago e vale (privado.cobertura_paga). O pagamento contestado no cartão não
    -- conta, porque o dinheiro pode voltar para o cliente. Sem nada pago que valha, acaba hoje
    ate := coalesce(privado.cobertura_paga(n, a.primeiro_vencimento), hoje);
  end if;

  update public.assinaturas set cancelada_em = now(), quem_cancelou = quem, cancelada_por = case when quem = 'equipe' then autor end,
      motivo_do_cancelamento = p->>'motivo', detalhe_do_cancelamento = nullif(btrim(p->>'detalhe'), ''), vale_ate = ate,
      reembolso_centavos = reembolso, troca_plano = null, troca_plano_nome = null, troca_valor_centavos = null,
      troca_cotacao_id = null, troca_pedida_em = null, troca_quem = null, troca_autor = null, atualizada_em = now()
    where negociacao_id = n;

  update public.cobrancas set status = 'cancelada', atualizada_em = now()
    where negociacao_id = n and tipo = 'mensalidade' and status in ('pendente', 'vencida');
  get diagnostics abertas = row_count;

  for caso in select g.id, g.pipeline_id from public.negociacoes g join public.etapas e on e.id = g.etapa_id
                where g.venda_id = n and e.tipo = 'aberta' for update of g loop
    select * into perdida from public.etapas where pipeline_id = caso.pipeline_id and tipo = 'perdida' order by ordem limit 1;
    if perdida.id is not null then
      update public.negociacoes set etapa_id = perdida.id, motivo_perda = 'Proteção cancelada', atualizado_em = now() where id = caso.id;
      insert into public.negociacao_eventos (negociacao_id, tipo, detalhe, autor_id)
        values (caso.id, 'etapa', perdida.nome || ': Proteção cancelada', autor);
    end if;
  end loop;

  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe, autor_id)
    values (n, 'pagamento',
      (jsonb_build_object('acao', 'cancelada', 'quem', quem, 'motivo', p->>'motivo', 'vencimento', ate, 'abertas', abertas)
        || case when reembolso is not null then jsonb_build_object('reembolso', reembolso) else '{}'::jsonb end)::text,
      case when quem = 'equipe' then autor end);
  update public.negociacoes set atualizado_em = now() where id = n;
  return jsonb_build_object('vale_ate', ate, 'abertas', abertas, 'reembolso_centavos', reembolso);
end $$;

revoke execute on function privado.sem_vencida_na_troca(public.assinaturas) from public;
revoke execute on function privado.cobertura_paga(uuid, date) from public;
revoke execute on function privado.encurtar_cancelada(uuid) from public;
