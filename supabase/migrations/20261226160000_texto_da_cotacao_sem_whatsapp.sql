-- RF40 (26/12): o sistema não usa WhatsApp com o cliente. O texto do formulário de exemplo
-- "Cotação do site" ainda dizia que um consultor chama no WhatsApp com os valores, mas a conversa
-- mostra os planos e os preços na hora. Troca só se o texto ainda for o de exemplo: o que o
-- administrador escreveu em Configuração › Formulários fica como está.
update public.formularios
   set texto = 'Conte qual é o seu veículo e onde ele roda. Os planos e os preços saem aqui mesmo, na hora.'
 where endereco = 'cotacao'
   and texto = 'Conte qual é o seu veículo e onde ele roda. Um consultor chama você no WhatsApp com os planos e os valores.';
