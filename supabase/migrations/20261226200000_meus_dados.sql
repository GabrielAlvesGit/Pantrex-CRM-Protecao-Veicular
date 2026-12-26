-- RF58. O cliente muda os próprios dados pela área: o nome, o celular, o e-mail e a senha. O login
-- (Supabase Auth) muda pelo servidor; aqui, a mudança chega aos pedidos da conta e ao histórico de
-- cada um, para o consultor ver o que mudou, de quê para quê, e que foi o cliente quem mudou.

-- ------------------------------------------------------------ o nome, o celular e o e-mail
-- Só os campos mandados mudam, e só nos pedidos em que estão diferentes: um pedido que já tem os
-- dados novos não muda nem ganha evento, e chamar de novo não faz mal. O nome e o celular vão também
-- para a conversa do site que trouxe o pedido, que o painel mostra junto dele.
-- Devolve quantos pedidos mudaram e os clientes do Asaas deles, para o servidor atualizar lá.
-- P0002 (no_data_found): a conta não é de cliente. 22023: os dados vieram incompletos ou fora da regra.
create function public.atualizar_dados_do_cliente(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  conta uuid;
  nome_novo text := nullif(btrim(coalesce(p->>'nome', '')), '');
  celular_novo text := nullif(coalesce(p->>'celular', ''), '');
  email_novo text := nullif(lower(btrim(coalesce(p->>'email', ''))), '');
  n public.negociacoes;
  de jsonb;
  para jsonb;
  mudados int := 0;
  clientes text[] := '{}';
begin
  if coalesce(p->>'conta', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'conta incompleta' using errcode = '22023';
  end if;
  conta := (p->>'conta')::uuid;
  if num_nonnulls(nome_novo, celular_novo, email_novo) = 0
     or (nome_novo is not null and char_length(nome_novo) not between 2 and 120)
     or (celular_novo is not null and celular_novo !~ '^[0-9]{10,11}$')
     or (email_novo is not null and (char_length(email_novo) > 160 or email_novo !~ '^[^[:space:]@]+@[^[:space:]@.]+(\.[^[:space:]@.]+)+$')) then
    raise exception 'dados fora da regra' using errcode = '22023';
  end if;
  if not exists (select from auth.users u where u.id = conta and u.raw_app_meta_data ->> 'tipo' = 'cliente') then
    raise exception 'conta não encontrada' using errcode = 'no_data_found';
  end if;

  for n in select * from public.negociacoes g where g.conta_id = conta order by g.numero for update loop
    de := '{}';
    para := '{}';
    if nome_novo is not null and n.cliente_nome is distinct from nome_novo then
      de := de || jsonb_build_object('nome', n.cliente_nome);
      para := para || jsonb_build_object('nome', nome_novo);
    end if;
    if celular_novo is not null and n.cliente_celular is distinct from celular_novo then
      de := de || jsonb_build_object('celular', n.cliente_celular);
      para := para || jsonb_build_object('celular', celular_novo);
    end if;
    if email_novo is not null and lower(n.cliente_email) is distinct from email_novo then
      de := de || jsonb_build_object('email', n.cliente_email);
      para := para || jsonb_build_object('email', email_novo);
    end if;
    continue when para = '{}'::jsonb;

    -- Sem autor na sessão, o gatilho do histórico não escreve: o evento é este, com o que mudou
    update public.negociacoes g
      set cliente_nome = coalesce(para->>'nome', g.cliente_nome),
          cliente_celular = coalesce(para->>'celular', g.cliente_celular),
          cliente_email = coalesce(para->>'email', g.cliente_email),
          atualizado_em = now()
      where g.id = n.id;
    if para ? 'nome' or para ? 'celular' then
      update public.conversas c
        set cliente_nome = coalesce(para->>'nome', c.cliente_nome),
            cliente_celular = coalesce(para->>'celular', c.cliente_celular)
        where c.negociacao_id = n.id and c.consentiu_em is not null;
    end if;
    insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
      values (n.id, 'editada', jsonb_build_object('quem', 'cliente', 'acao', 'dados', 'de', de, 'para', para)::text);
    mudados := mudados + 1;
    if n.asaas_cliente is not null then clientes := clientes || n.asaas_cliente; end if;
  end loop;
  return jsonb_build_object('pedidos', mudados, 'clientes_no_asaas', to_jsonb(clientes));
end $$;
revoke execute on function public.atualizar_dados_do_cliente(jsonb) from public, anon, authenticated;
grant execute on function public.atualizar_dados_do_cliente(jsonb) to service_role;

-- ------------------------------------------------------------ a senha
-- A senha da área foi trocada pelo próprio cliente: cada pedido da conta guarda no histórico, sem
-- nada da senha. Devolve quantos pedidos receberam o evento.
create function public.registrar_senha_do_cliente(p_conta uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  feitos int;
begin
  insert into public.negociacao_eventos (negociacao_id, tipo, detalhe)
    select g.id, 'conta', 'senha_trocada' from public.negociacoes g where g.conta_id = p_conta;
  get diagnostics feitos = row_count;
  return feitos;
end $$;
revoke execute on function public.registrar_senha_do_cliente(uuid) from public, anon, authenticated;
grant execute on function public.registrar_senha_do_cliente(uuid) to service_role;
