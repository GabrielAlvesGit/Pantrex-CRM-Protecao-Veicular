# Pantrex CRM

CRM para associações de **proteção veicular**. O cliente cota sozinho numa conversa no site, recebe o preço na hora, com a tabela real, e já cria o acesso à área do cliente. Lá, monta o plano com os adicionais que quiser e paga pelo Pix ou pelo cartão, sem sair do Pantrex. Depois, conversa com o consultor pela área, sem WhatsApp. O consultor vê cada passo no funil e sabe o que fazer em seguida.

- **Versão publicada:** [pantrex-crm.vercel.app](https://pantrex-crm.vercel.app)
- **Manual de uso, com as telas:** [docs/manual.md](docs/manual.md)
- **Acessos de teste:** vão na entrega, para cada perfil (administrador, vendedor e cliente). Não ficam no repositório.

## O painel em 3 minutos

[![Vídeo de 3 minutos: o painel da Pantrex, tela por tela](public/videos/painel.jpg)](https://pantrex-crm.vercel.app/videos/painel.mp4)

> ▶️ **Clique na imagem acima** para assistir ao vídeo completo

O que cada tela do painel faz: primeiro as do administrador, depois as do vendedor. O caminho do cliente, da conversa ao pagamento no Pix, está no vídeo do **Como funciona**, no banner do site ([abrir o vídeo](https://pantrex-crm.vercel.app/videos/como-funciona.mp4)).

## Para quem é

Para o consultor de uma associação de proteção veicular. Hoje ele cota pelo WhatsApp, refaz a mesma conta várias vezes por dia e confere numa planilha quem pagou. No Pantrex, o cliente faz a parte dele, e o consultor recebe a cotação pronta, o pagamento confirmado e as dúvidas num lugar só.

O CRM responde três perguntas sobre cada cliente:

| Pergunta          | Onde o consultor vê                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| Quem é            | A negociação: cliente, veículo, de onde veio (anúncio, redes, busca...), cotações e área do cliente |
| Em que pé está    | O funil de cada pipeline, o histórico da negociação e a situação do pagamento e da mensalidade      |
| O que fazer agora | **Para fazer hoje**, no Início; os atendimentos esperando resposta; a pipeline de inadimplência     |

## O que funciona

**No site (cliente, sem login)**

- Conversa de cotação: uma pergunta por vez, com a tabela FIPE e o preço calculado no servidor. A conversa cria o acesso à área do cliente, com o e-mail e uma senha. No fim, o pedido já cai no funil do consultor da vez, com a cotação pronta, e a área do cliente abre na montagem do plano.
- Proposta por link, com a marca e os planos lado a lado. "Quero este plano" cobra pelo Pix ou pelo cartão (Asaas, ambiente de testes) e, para quem recebeu a proposta do vendedor, cria antes o acesso à área do cliente. O cartão é digitado no próprio Pantrex e segue para o Asaas, que processa o pagamento. Confirmado o pagamento, a proposta leva o cliente para a área do cliente.

**Na área do cliente**

- Os pedidos, a situação de cada um e o próximo passo.
- Montar o plano antes de pagar: os planos lado a lado, os adicionais para marcar e o total, que o servidor refaz a cada escolha. Dali sai a proposta, já no pagamento.
- Pagamentos com o comprovante e as próximas mensalidades. A que estiver em aberto se paga ali mesmo, no Pix (QR Code ou copia e cola) ou no cartão.
- Trocar de plano (vale quando a primeira mensalidade no valor novo é paga) e cancelar a proteção. Em até 7 dias do primeiro pagamento, o dinheiro volta.
- Corrigir o veículo de um pedido fora da tabela: a cotação é refeita na hora.
- Atendimento: conversa com o consultor, por pedido e por motivo.
- Meus dados: nome, celular, e-mail de acesso e senha. A mudança vale em todos os pedidos e fica no histórico que o consultor vê.

**No painel (equipe)**

- Início com os números do mês e a lista **Para fazer hoje**. O administrador vê também o rodízio dos vendedores: quem recebe o próximo pedido do site.
- Várias pipelines configuráveis (Vendas, Reunião e Inadimplência), com movimentos automáticos ao cotar e ao enviar a proposta.
- Negociação com cotação, histórico, Pix gerado pelo painel e cancelamento.
- Atendimentos com os clientes, com selo dos que esperam resposta.
- Inadimplência: a mensalidade vencida abre um caso sozinha, e o caso fecha quando tudo é pago.
- Conversão por etapa, para o administrador: em que etapa da conversa do site as pessoas param e de onde vieram (UTM do link).
- Configuração: pipelines, formulários, preços, planos, usuários e a ligação com o Asaas.

## Como rodar

Precisa de Node.js 22 ou mais novo e de um projeto no [Supabase](https://supabase.com). A chave do Asaas é opcional.

1. Instale e preencha as variáveis. O `.env.example` explica cada uma.

   ```bash
   npm install
   cp .env.example .env.local
   npm run conexao                     # confere se o banco responde
   ```

2. Crie as tabelas, carregue os preços e crie os usuários de teste.

   ```bash
   npx supabase link --project-ref SEU_PROJETO
   npx supabase db push                # as migrations criam também as pipelines e os formulários de exemplo
   npm run carga
   npm run usuarios                    # as senhas sorteadas ficam num arquivo local, fora do Git
   ```

3. Suba o sistema em http://localhost:3000.

   ```bash
   npm run dev
   ```

No Supabase, deixe o cadastro público desligado em **Authentication › Sign In**. Quem cria os usuários da equipe é o administrador, e a conta do cliente nasce no servidor.

**Pagamentos (opcional).** Sem `ASAAS_API_KEY`, o resto funciona e a proposta não mostra o pagamento. Com a chave do ambiente de testes do Asaas, entre como administrador em **Configuração › Pagamentos** e toque em **Ligar o aviso**. Esse aviso precisa de um endereço público: no computador, o Pix é gerado, mas a confirmação do pagamento só chega na versão publicada ou por um túnel.

## Comandos

| Comando               | O que faz                                                                                                                        |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`         | Sobe o sistema na máquina                                                                                                        |
| `npm test`            | Roda os testes de unidade (cálculo, regras, casos de uso)                                                                        |
| `npm run teste:banco` | Roda os testes do banco num Postgres na memória (PGlite), com todas as migrations em ordem. Não precisa de chave nem de internet |
| `npm run verificar`   | Testes, testes do banco, tipos, lint e build                                                                                     |
| `npm run conexao`     | Testa o acesso ao Supabase                                                                                                       |
| `npm run carga`       | Devolve preços e planos aos valores do `data/dados.json`                                                                         |
| `npm run usuarios`    | Cria um administrador e dois vendedores de teste                                                                                 |

O `tests/banco.test.ts` fala com o Supabase do `.env.local`. Ele grava nesse banco e só roda quando existem o `.env.local` e o arquivo de usuários de teste.

## Pastas

| Pasta                  | O que tem                                                                                |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `src/app/`             | Rotas, telas e Server Actions (App Router): site, proposta, área do cliente e painel     |
| `src/components/`      | Componentes de tela                                                                      |
| `src/application/`     | Casos de uso: cotar, conversa do site, conta do cliente, cobrança, proteção, atendimento |
| `src/domain/`          | Regras de negócio e o motor de cálculo, em TypeScript puro                               |
| `src/infrastructure/`  | Supabase, Asaas e FIPE                                                                   |
| `supabase/migrations/` | O banco inteiro: tabelas, políticas de acesso (RLS) e funções                            |
| `data/`                | Tabelas de preço de exemplo e as regras do cálculo                                       |
| `tests/`               | Testes de unidade e, em `tests/banco-local/`, os testes do banco                         |

As dependências apontam para dentro: `app → application → domain`. O domínio não conhece tela nem banco, e o lint recusa a importação que quebrar essa ordem.

## Segurança

- O banco confere cada acesso (RLS): o vendedor só lê e altera as próprias negociações, só o administrador muda a Configuração, e o cliente só vê os próprios pedidos.
- A chave secreta do Supabase e a do Asaas existem só no servidor. O navegador recebe apenas a chave pública.
- O preço nasce no servidor, em centavos inteiros. A tela manda as escolhas, nunca valores, e o banco recusa qualquer alteração numa cotação gerada.
- A conta do cliente fica num cookie próprio, separado da sessão da equipe, e não abre o painel.
- O link da proposta circula, então só o e-mail anotado no pedido cria o acesso à área do cliente.
- O cartão passa pelo servidor só para chegar ao Asaas: não é gravado nem vai para o log, e o CRM guarda só a bandeira e os 4 últimos números. Cada cobrança aceita uma tentativa de cartão por vez. O aviso de pagamento do Asaas é conferido por um token.
- Em Meus dados, toda mudança pede a senha atual: o celular é por onde o consultor manda o link de nova senha, e o e-mail e a senha abrem a conta. O CRM não manda e-mail, então o e-mail novo não é confirmado por mensagem.
- O login da equipe vale 3 dias, uma conta entra em um aparelho por vez, e um IP com pedidos demais é bloqueado por alguns minutos.

## Feito com IA

Construído com Next.js 16, React 19, TypeScript, Tailwind 4 e Supabase, em parceria com o Claude Code, que assina os commits como coautor.
