# Manual do Pantrex CRM

O Pantrex é o CRM de uma associação de proteção veicular. O cliente cota sozinho no site, monta o plano, paga sem sair do Pantrex e conversa com o consultor pela área do cliente. O consultor acompanha cada passo no painel.

**Versão publicada:** [pantrex-crm.vercel.app](https://pantrex-crm.vercel.app)

## Os acessos

Os e-mails e as senhas de teste vão na entrega, um para cada perfil. No site, toque em **Entrar** e escolha a área.

| Perfil | Onde entra | O que vê |
| --- | --- | --- |
| Cliente | **Área do cliente** | Os próprios pedidos, pagamentos e atendimentos |
| Vendedor | **Painel da equipe** | As próprias negociações |
| Administrador | **Painel da equipe** | As negociações de toda a equipe, a Conversão por etapa e a Configuração |

Os dados de exemplo são fictícios. Uma conta da equipe fica aberta em um aparelho por vez: entrar em outro encerra a sessão anterior.

## 1. O cliente cota sozinho

![A capa do site, com o botão Pedir minha cotação](imagens/01-site.png)

1. No site, toque em **Pedir minha cotação**. A cada visita ao início, a janela **Estamos de cara nova** abre sozinha, com um vídeo de pouco mais de 1 minuto do caminho do cliente. Na primeira vez, o X fica cinza até o vídeo terminar; depois de assistir uma vez inteira, ele fecha na hora. O **Pedir minha cotação** da janela leva à mesma conversa a qualquer momento.
2. A conversa faz uma pergunta por vez: nome, celular, e-mail, uma senha para a área do cliente, o veículo (tipo, marca, modelo e ano, pela tabela FIPE) e o estado onde ele roda.
3. No fim, os planos saem com o preço de hoje, calculado no servidor, e a área do cliente abre na montagem do plano. O pedido cai no funil do consultor da vez, já cotado.

Use dados fictícios. O Pantrex não manda e-mail: o endereço serve para entrar na área do cliente.

<img src="imagens/02-conversa.png" width="320" alt="A conversa de cotação no celular, na pergunta do nome">

## 2. O plano e o pagamento

1. Na montagem, o cliente escolhe o plano e marca os adicionais que quiser. A barra de baixo mostra o total, que o servidor refaz a cada escolha. **Ver a proposta e pagar** gera a proposta com essa escolha e abre o pagamento.
2. Quem recebeu a proposta do vendedor abre o link e toca em **Quero este plano**. Se ainda não tem conta, cria o acesso ali, com o e-mail que deu a ele. A proposta mostra os planos lado a lado, com o que cada um cobre, e vale por 7 dias.
3. Digite o CPF de quem paga e escolha **Pagar no Pix** ou **Pagar no cartão**. O cartão é digitado no próprio Pantrex e segue para o Asaas, que processa o pagamento. O Pantrex não guarda o número, a validade nem o código de segurança.
4. Com o pagamento confirmado, a tela mostra **Pagamento confirmado** e leva o cliente para a área do cliente, onde ficam o comprovante e as mensalidades. Quem não está logado passa antes pelo login. O pedido vai sozinho para **Venda**, e a mensalidade passa a ser cobrada todo mês, no mesmo dia. A que estiver em aberto aparece no pedido, com o botão **Pagar**.

<img src="imagens/14-montar-plano.png" width="300" alt="A montagem do plano no celular, com o plano Essencial, um adicional marcado e o total na barra de baixo"> <img src="imagens/03-proposta.png" width="300" alt="A proposta no celular, com o cliente, o veículo e a validade">

<img src="imagens/04-quero-este-plano.png" width="300" alt="O passo Quero este plano, com o total, o CPF e os botões do Pix e do cartão"> <img src="imagens/15-cartao.png" width="300" alt="A mensalidade paga no cartão dentro do Pantrex, com o formulário do cartão">

**Pagamentos de teste.** O Pantrex usa o ambiente de testes do Asaas, sem dinheiro de verdade. Para o CPF, use um de teste, como 529.982.247-25. No cartão, o Visa 4539 6560 4839 2220 é aprovado e o Mastercard 5184 0197 4037 3151 é recusado, com validade 12/30, código 123, CEP 01310-100 e número 120. Há outros nos [cartões de teste do Asaas](https://docs.asaas.com/docs/testando-pagamento-com-cart%C3%A3o-de-cr%C3%A9dito). O Pix de teste não é pago por um banco: entre como administrador, abra a negociação e toque em **Simular pagamento**.

## 3. A área do cliente

- **Início:** cada pedido, em que pé está e o próximo passo. A resposta nova do consultor aparece no topo.
- **Montar o meu plano:** enquanto não paga, o cliente pode mudar o plano e os adicionais e gerar a proposta de novo. Com a proposta vencida, **Montar com os preços de hoje** refaz a conta.
- **Pedido:** o plano, os pagamentos com o comprovante e o botão **Pagar** da mensalidade em aberto, no Pix ou no cartão. **Trocar de plano** vale quando a primeira mensalidade no valor novo é paga. **Cancelar a proteção** devolve o dinheiro quando o cancelamento é em até 7 dias do primeiro pagamento.
- **Atendimento:** o cliente abre um atendimento no pedido, escolhe o motivo e conversa com o consultor. As respostas aparecem sozinhas.
- **Meus dados:** o nome, o celular, o e-mail de acesso e a senha. Toda mudança pede a senha atual, vale na hora em todos os pedidos e fica no histórico que o consultor vê.

<img src="imagens/05-area-do-cliente.png" width="250" alt="A área do cliente, com um pedido de proteção ativa e a próxima mensalidade"> <img src="imagens/06-pedido.png" width="250" alt="Um pedido pago, com o plano e os botões de trocar e cancelar"> <img src="imagens/07-atendimento-cliente.png" width="250" alt="Um atendimento na área do cliente, com a resposta do consultor">

<img src="imagens/16-meus-dados.png" width="250" alt="Meus dados no celular, com o nome, o celular e a senha atual para salvar">

## 4. O painel do vendedor

Na primeira entrada no painel, o tutorial completo abre sozinho e passa pelas telas principais, mostrando as partes de cada uma. Depois, o botão **Tutorial** de cada tela oferece **Começar por esta tela** ou **Ver o tutorial completo**. Dá para sair quando quiser.

**Início.** Os números do mês e a lista **Para fazer hoje**: negociação sem cotação, cotação pronta que ainda não foi enviada e proposta que vence hoje, está para vencer ou já venceu. Cada linha leva ao próximo passo, como **Cotar agora** ou **Enviar proposta**. Ao lado, **Vendas agora** mostra quantas negociações há em cada etapa e quanto somam por mês, com as outras pipelines embaixo.

![O Início do painel, com a lista Para fazer hoje](imagens/08-painel-inicio.png)

**Funil.** Uma coluna por etapa. Arraste o cartão ou use **Mover**. O seletor troca a pipeline (Vendas, Reunião e Inadimplência), e os filtros separam por cotação e pela origem do link (UTM). No celular, o quadro corre para o lado.

![O funil de Vendas](imagens/09-funil.png)

**Negociação.** Quem é o cliente, o veículo, de onde veio, a cotação atual, o pagamento, a mensalidade, as conversas com o cliente e o histórico, que mostra também o que o cliente mudou em Meus dados. **Editar dados** corrige o cliente ou o veículo. Se o cliente esquecer a senha, **Gerar link de nova senha**, na parte Área do cliente, cria um link de uso único para ele criar outra.

![Uma negociação paga, com a mensalidade](imagens/10-negociacao.png)

**Nova negociação.** Para o cliente que chegou por telefone ou indicação. O vendedor cadastra o cliente e o veículo, escolhe o plano, o cupom e os adicionais e toca em **Gerar cotação**. Na negociação, **Enviar pelo WhatsApp** abre a conversa com a mensagem e o link da proposta, e **Copiar link** serve para qualquer outro canal. O vendedor não cria a senha do cliente: o cliente cria o acesso na proposta, com o e-mail anotado na negociação.

![A tela de cotar, com os planos e os adicionais](imagens/11-cotar.png)

**Atendimentos.** As conversas com os clientes, com selo nas que esperam resposta. **Marcar como resolvido** avisa o cliente, e **Concluir** fecha o atendimento com um resumo. Para chamar um cliente que já tem conta, abra a negociação dele e toque em **Mandar mensagem**.

![Um atendimento no painel](imagens/12-atendimento-painel.png)

<img src="imagens/13-funil-celular.png" width="300" alt="O funil no celular, na etapa Cotação">

## 5. O que só o administrador vê

- **Todas as negociações.** O pedido do site vai para o vendedor da vez: para achar um pedido novo, entre como administrador.
- **Rodízio dos vendedores:** no Início, quem recebe o próximo pedido dos formulários do site e quando cada vendedor recebeu o último. Recebe primeiro quem está há mais tempo sem receber.
- **Conversão por etapa:** em que etapa da conversa do site as pessoas param e de onde vieram (anúncio, redes sociais, busca, campanha).
- **Configuração:** pipelines e etapas, formulários do site, tabelas de preços, planos, adicionais, serviços, regionais, bases de vendas, usuários e a ligação com o Asaas.
- **Inadimplência:** a mensalidade vencida abre um caso na pipeline de Inadimplência, e o caso fecha sozinho quando tudo é pago. No ambiente de testes, **Simular vencimento** e **Simular pagamento** ficam no pagamento da negociação.

<img src="imagens/17-rodizio.png" width="320" alt="O rodízio dos vendedores no Início do administrador, com quem recebe o próximo pedido">
