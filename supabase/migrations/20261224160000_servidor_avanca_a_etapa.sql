-- gravar_cotacao roda com a permissão de quem chama (o servidor) e, desde as pipelines, chama
-- privado.avancar para levar a negociação à etapa "ao cotar" (RF32). A permissão de usar essa
-- função tinha ficado só com o dono do banco: toda cotação falhava ao gravar.
grant execute on function privado.avancar(uuid, text) to service_role;
