-- 26/12: a pipeline No-show repetia a etapa "Não compareceu" da Reunião e saiu do Funil. Arquivada,
-- ela some do Funil e dos números, e quem passou por ela continua no histórico. Só arquiva sem
-- negociação em aberto nela: essas vão antes para outra pipeline, pela tela. No banco publicado, o
-- administrador já fez isso pela tela, e aqui nada muda.
update public.pipelines p
   set arquivada = true
 where p.nome = 'No-show'
   and not p.arquivada
   and not exists (
     select 1
       from public.negociacoes n
       join public.etapas e on e.id = n.etapa_id
      where n.pipeline_id = p.id and e.tipo = 'aberta'
   );
