-- RQ05 (27/12): só dados fictícios. Os pedidos de teste 24, 25, 27 e 30 foram feitos com dados reais.
-- Eles, as conversas do site que pararam no meio com o mesmo celular e as contas de cliente dos
-- pedidos 19, 24 e 30 passam a ter nome, e-mail e celular fictícios, no padrão dos outros pedidos
-- de exemplo: celular (11) 90000-xxxx e e-mail @example.com. Nada é apagado.
-- * O histórico não ganha evento: a mudança não é do cliente nem da equipe.
-- * A cotação gerada não muda (R26). As telas e a proposta mostram o nome de hoje do pedido (RF58).
-- * Só muda o que ainda não é fictício: num banco sem esses pedidos, ou rodando de novo, nada muda.

-- As conversas primeiro, porque elas se acham pelo celular que os pedidos ainda têm
with paradas as (
  select c.id, row_number() over (order by c.iniciada_em, c.id) as n
  from public.conversas c
  where c.negociacao_id is null
    and c.cliente_celular in (
      select g.cliente_celular from public.negociacoes g
      where g.numero in (24, 25, 27, 30) and coalesce(g.cliente_email, '') !~* '@example\.com$'
    )
)
update public.conversas c
  set cliente_nome = case when c.cliente_nome is not null
        then (array['André Santos Pereira', 'Camila Ribeiro Costa'])[1 + ((p.n - 1) % 2)::int] end,
      cliente_celular = '119000003' || lpad(p.n::text, 2, '0')
  from paradas p
  where c.id = p.id;

with ficticios (numero, nome, email, celular) as (
  values
    (24, 'Rafael Moreira Lima', 'rafael.moreira@example.com', '11900000124'),
    (25, 'Tiago Ferreira Nunes', 'tiago.ferreira@example.com', '11900000125'),
    (27, 'Lucas Almeida Rocha', 'lucas.almeida@example.com', '11900000127'),
    (30, 'Bruno Carvalho Dias', 'bruno.carvalho@example.com', '11900000130')
)
update public.negociacoes g
  set cliente_nome = f.nome, cliente_email = f.email, cliente_celular = f.celular
  from ficticios f
  where g.numero = f.numero and coalesce(g.cliente_email, '') !~* '@example\.com$';

-- A conta do cliente fica com os dados do pedido dela, como a área espera: é com o e-mail do pedido
-- que a conta entra e paga (RF51). A senha continua a mesma.
update auth.users u
  set email = g.cliente_email,
      raw_user_meta_data = u.raw_user_meta_data || jsonb_build_object('nome', g.cliente_nome, 'celular', g.cliente_celular)
  from public.negociacoes g
  where g.conta_id = u.id and g.numero in (19, 24, 30) and g.cliente_email ~* '@example\.com$'
    and (u.email is distinct from g.cliente_email
      or u.raw_user_meta_data ->> 'nome' is distinct from g.cliente_nome
      or u.raw_user_meta_data ->> 'celular' is distinct from g.cliente_celular);

-- O login por e-mail também guarda o endereço na identidade da conta
update auth.identities i
  set identity_data = i.identity_data || jsonb_build_object('email', u.email)
  from auth.users u
  where i.user_id = u.id and i.provider = 'email'
    and u.id in (select g.conta_id from public.negociacoes g where g.numero in (19, 24, 30))
    and i.identity_data ->> 'email' is distinct from u.email;
