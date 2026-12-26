# Manual do Pantrex CRM

O Pantrex é o CRM de uma associação de proteção veicular. O cliente cota sozinho no site, paga pela proposta e conversa com o consultor pela área do cliente. O consultor acompanha cada passo no painel.

**Versão publicada:** [pantrex-crm.vercel.app](https://pantrex-crm.vercel.app)

## Os acessos

Os e-mails e as senhas de teste vão na entrega, um para cada perfil. No site, toque em **Entrar** e escolha a área.

| Perfil | Onde entra | O que vê |
| --- | --- | --- |
| Cliente | **Área do cliente** | Os próprios pedidos, pagamentos e atendimentos |
| Vendedor | **Painel da equipe** | As próprias negociações |
| Administrador | **Painel da equipe** | As negociações de toda a equipe, as Conversas do site e a Configuração |

Os dados de exemplo são fictícios. Uma conta da equipe fica aberta em um aparelho por vez: entrar em outro encerra a sessão anterior.

## 1. O cliente cota sozinho

![A capa do site, com o botão Pedir minha cotação](imagens/01-site.png)

1. No site, toque em **Pedir minha cotação**.
2. A conversa faz uma pergunta por vez: nome, celular, e-mail, uma senha para a área do cliente, o veículo (tipo, marca, modelo e ano, pela tabela FIPE) e o estado onde ele roda.
3. No fim, os planos saem com o preço de hoje, calculado no servidor, e a área do cliente abre com o pedido. O pedido cai no funil do consultor da vez, já cotado.

Use dados fictícios. O Pantrex não manda e-mail: o endereço serve para entrar na área do cliente.

<img src="imagens/02-conversa.png" width="320" alt="A conversa de cotação no celular, na pergunta do nome">

## 2. A proposta e o pagamento

1. Na área do cliente, toque em **Ver a proposta e escolher o plano**. A proposta mostra os planos lado a lado, com o que cada um cobre, e vale por 7 dias.
2. Toque em **Quero este plano**. Quem recebeu a proposta do vendedor e ainda não tem conta cria o acesso aqui, com o e-mail que deu a ele.
3. Digite o CPF de quem paga e escolha **Pagar no Pix** ou **Pagar no cartão**. O cartão é digitado na página do Asaas, e o Pantrex nunca vê o número.
4. Com o pagamento confirmado, o pedido vai sozinho para **Venda**, e a mensalidade passa a ser cobrada todo mês, no mesmo dia.

<img src="imagens/03-proposta.png" width="300" alt="A proposta no celular, com o cliente, o veículo e a validade"> <img src="imagens/04-quero-este-plano.png" width="300" alt="O passo Quero este plano, com o total, o CPF e os botões do Pix e do cartão">

**Pagamentos de teste.** O Pantrex usa o ambiente de testes do Asaas, sem dinheiro de verdade. No cartão, use um dos [cartões de teste do Asaas](https://docs.asaas.com/docs/testando-pagamento-com-cart%C3%A3o-de-cr%C3%A9dito). O Pix de teste não é pago por um banco: entre como administrador, abra a negociação e toque em **Simular pagamento**.

## 3. A área do cliente

- **Início:** cada pedido, em que pé está e o próximo passo. A resposta nova do consultor aparece no topo.
- **Pedido:** o plano, os pagamentos com o comprovante e o link da mensalidade em aberto. **Trocar de plano** vale quando a primeira mensalidade no valor novo é paga. **Cancelar a proteção** devolve o dinheiro quando o cancelamento é em até 7 dias do primeiro pagamento.
- **Atendimento:** o cliente abre um atendimento no pedido, escolhe o motivo e conversa com o consultor. As respostas aparecem sozinhas.

<img src="imagens/05-area-do-cliente.png" width="250" alt="A área do cliente, com o aviso de resposta nova e a proposta pronta"> <img src="imagens/06-pedido.png" width="250" alt="Um pedido pago, com o plano e os botões de trocar e cancelar"> <img src="imagens/07-atendimento-cliente.png" width="250" alt="Um atendimento na área do cliente, com a resposta do consultor">

## 4. O painel do vendedor

Cada tela do painel tem um **Tutorial**, que mostra as partes dela.

**Início.** Os números do mês e a lista **Para fazer hoje**: cotação pronta que ainda não foi enviada, proposta perto de vencer, negociação sem cotação. Cada linha leva ao próximo passo.

![O Início do painel, com a lista Para fazer hoje](imagens/08-painel-inicio.png)

**Funil.** Uma coluna por etapa. Arraste o cartão ou use **Mover**. O seletor troca a pipeline (Vendas, Reunião, No-show e Inadimplência), e os filtros separam por cotação e pela origem do link (UTM). No celular, o quadro corre para o lado.

![O funil de Vendas](imagens/09-funil.png)

**Negociação.** Quem é o cliente, o veículo, de onde veio, a cotação atual, o pagamento, a mensalidade e o histórico. **Editar dados** corrige o cliente ou o veículo.

![Uma negociação paga, com a mensalidade](imagens/10-negociacao.png)

**Nova negociação.** Para o cliente que chegou por telefone ou indicação. O vendedor cadastra o cliente e o veículo, escolhe o plano, o cupom e os adicionais e toca em **Gerar cotação**. Na negociação, **Enviar pelo WhatsApp** abre a conversa com a mensagem e o link da proposta, e **Copiar link** serve para qualquer outro canal. O vendedor não cria a senha do cliente: o cliente cria o acesso na proposta, com o e-mail anotado na negociação.

![A tela de cotar, com os planos e os adicionais](imagens/11-cotar.png)

**Atendimentos.** As conversas com os clientes, com selo nas que esperam resposta. **Marcar como resolvido** avisa o cliente, e **Concluir** fecha o atendimento com um resumo.

![Um atendimento no painel](imagens/12-atendimento-painel.png)

<img src="imagens/13-funil-celular.png" width="300" alt="O funil no celular, na etapa Cotação">

## 5. O que só o administrador vê

- **Todas as negociações.** O pedido do site vai para o vendedor da vez: para achar um pedido novo, entre como administrador.
- **Conversas do site:** em que pergunta as pessoas param e de onde vieram (anúncio, redes sociais, busca, campanha).
- **Configuração:** pipelines e etapas, formulários do site, tabelas de preços, planos, adicionais, serviços, regionais, bases de vendas, usuários e a ligação com o Asaas.
- **Inadimplência:** a mensalidade vencida abre um caso na pipeline de Inadimplência, e o caso fecha sozinho quando tudo é pago. No ambiente de testes, **Simular vencimento** e **Simular pagamento** ficam no pagamento da negociação.
