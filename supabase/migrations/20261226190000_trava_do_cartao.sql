-- RF57: o cartão digitado na Pantrex vai direto ao Asaas, e o payWithCreditCard dele não é
-- idempotente. Duas tentativas ao mesmo tempo na mesma cobrança (duas abas, dois toques) não vão
-- juntas à operadora: a primeira reserva a cobrança, e a outra espera a resposta dela.
-- É separada da reserva da venda (privado.reservas_no_asaas): o aviso de pago do Asaas chega
-- enquanto o cartão ainda espera a resposta, e programa a mensalidade com a venda reservada.
create table privado.pagamentos_no_cartao (
  cobranca_id uuid primary key references public.cobrancas on delete cascade,
  reserva uuid not null default gen_random_uuid(),
  reservada_em timestamptz not null default now()
);
alter table privado.pagamentos_no_cartao enable row level security;
revoke all on privado.pagamentos_no_cartao from public, anon, authenticated;

-- Reserva a cobrança para uma tentativa no cartão. Null: outra tentativa desta cobrança está na
-- operadora agora. O Asaas tem 30 segundos para responder; quando não responde, o cartão pode ter
-- passado, e a reserva fica até vencer: em 2 minutos, o Asaas já diz se a cobrança foi paga.
create function public.reservar_pagamento_no_cartao(p_cobranca uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r uuid;
begin
  perform 1 from public.cobrancas where id = p_cobranca;
  if not found then raise exception 'cobrança não encontrada' using errcode = 'no_data_found'; end if;
  delete from privado.pagamentos_no_cartao where cobranca_id = p_cobranca and reservada_em < now() - interval '2 minutes';
  insert into privado.pagamentos_no_cartao (cobranca_id) values (p_cobranca)
    on conflict (cobranca_id) do nothing
    returning reserva into r;
  return r;
end $$;

-- A tentativa teve resposta (aprovada, em análise ou recusada): a cobrança fica livre. Repetir não faz mal.
create function public.liberar_pagamento_no_cartao(p_cobranca uuid, p_reserva uuid) returns void
language sql security definer set search_path = '' as $$
  delete from privado.pagamentos_no_cartao where cobranca_id = p_cobranca and reserva = p_reserva
$$;

revoke execute on function public.reservar_pagamento_no_cartao(uuid), public.liberar_pagamento_no_cartao(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.reservar_pagamento_no_cartao(uuid), public.liberar_pagamento_no_cartao(uuid, uuid)
  to service_role;
