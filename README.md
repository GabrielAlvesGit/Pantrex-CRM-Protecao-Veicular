# Pantrex CRM

CRM para quem vende proteção veicular. Para cada cliente, ele responde três perguntas: **quem é**, **em que pé está a conversa** e **o que fazer agora**.

> Em construção para a terceira parte do teste da Pancore ("Crie um CRM"). Este README acompanha o que já funciona.

**Versão publicada:** [pantrex-crm.vercel.app](https://pantrex-crm.vercel.app)

## O que já funciona

- Login com perfis de **administrador** e **vendedor**, com sessão única por conta.
- Cadastro do cliente e do veículo, com busca na tabela FIPE.
- Cotação com os planos lado a lado, adicionais, cupom e adesão combinada; o preço é calculado no servidor.
- Proposta pública por link, com a marca, enviada pelo WhatsApp.
- Funil de negociações, histórico de cotações e Configuração de preços, planos e usuários.

## Em construção

- Várias pipelines (vendas, reunião, no-show), criadas pelo administrador.
- Formulário público que leva o cliente direto para a pipeline e a etapa escolhidas.
- Proposta que responde: o cliente avisa pelo link se quer fechar, se tem dúvida ou quando quer ser chamado.
- Tela Hoje, com o próximo passo de cada cliente e follow-up automático.
- Auditoria de tudo o que acontece.

Construído com Next.js, TypeScript e Supabase, em parceria com o Claude Code.

## Pastas

| Pasta | O que tem |
| --- | --- |
| `src/app/` | Rotas, telas e Server Actions (App Router) |
| `src/components/` | Componentes de tela |
| `src/application/` | Casos de uso: cotar, gerar cotação, mover no funil |
| `src/domain/` | Regras de negócio e cálculo, em TypeScript puro |
| `src/infrastructure/` | Supabase e FIPE |
| `supabase/` | Configuração e migrations do banco |
| `data/` | Tabelas de preço de exemplo e as regras do cálculo |
| `tests/` | Testes |

As dependências apontam para dentro: `app → application → domain`. O domínio não conhece tela nem banco, e o lint recusa a importação que quebrar essa ordem.

## Como rodar

Precisa de Node.js 22 ou mais novo e de um projeto no [Supabase](https://supabase.com).

1. Instale e preencha as chaves do seu projeto. O `.env.example` explica cada uma.

   ```bash
   npm install
   cp .env.example .env.local
   npm run conexao                     # confere se o banco responde
   ```

2. Crie as tabelas, carregue os preços e crie os usuários de teste.

   ```bash
   npx supabase link --project-ref SEU_PROJETO
   npx supabase db push
   npm run carga
   npm run usuarios                    # as senhas sorteadas ficam num arquivo local, fora do Git
   ```

3. Suba o sistema em http://localhost:3000.

   ```bash
   npm run dev
   ```

No Supabase, desligue o cadastro público em **Authentication › Sign In**: quem cria usuário é o administrador, dentro do sistema.

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Sobe o sistema na máquina |
| `npm test` | Roda os testes |
| `npm run teste:banco` | Roda os testes do banco num Postgres na memória (PGlite), com todas as migrations em ordem: não precisa de chave nem de internet |
| `npm run verificar` | Testes, testes do banco, tipos, lint e build |
| `npm run conexao` | Testa o acesso ao Supabase |
| `npm run carga` | Devolve preços e planos aos valores do `data/dados.json` |
| `npm run usuarios` | Cria um administrador e dois vendedores de teste |

## Segurança

- O banco confere cada acesso (RLS): o vendedor só lê e altera as próprias negociações, e só o administrador muda a Configuração.
- A chave secreta existe só no servidor. O navegador recebe apenas a chave pública.
- O banco recusa qualquer alteração numa cotação gerada.
- O login vale 3 dias, uma conta entra em um aparelho por vez, e um IP com pedidos demais é bloqueado por alguns minutos.
