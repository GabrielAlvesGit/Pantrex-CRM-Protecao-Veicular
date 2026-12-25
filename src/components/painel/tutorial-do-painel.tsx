"use client";

import { Tutorial, type Tela } from "@/components/ui/tutorial";

const DADOS_DA_NEGOCIACAO: Tela["passos"] = [
  { alvo: "cliente", titulo: "Quem é o cliente", texto: "Nome e celular bastam para começar. O e-mail pode ficar para depois." },
  { alvo: "veiculo", titulo: "Qual é o veículo", texto: "Escolha marca, modelo e ano: o valor FIPE vem sozinho. Ainda não sabe? Deixe em branco e complete antes de cotar." },
  { alvo: "salvar", titulo: "Salve e veja os preços", texto: "Com o veículo, os planos aparecem lado a lado. Na negociação nova, escolha também em que pipeline e etapa ela começa." },
];

const DO_VENDEDOR: Tela[] = [
  {
    nome: "Início",
    em: /^\/painel$/,
    rota: "/painel",
    passos: [
      { alvo: "nova", titulo: "Tudo começa aqui", texto: "Chegou um cliente? Toque em Nova negociação, no menu de qualquer tela." },
      { alvo: "resumo", titulo: "O seu mês em três números", texto: "Negociações abertas, propostas enviadas e vendas. Toque em um número para ver de onde ele vem." },
      { alvo: "hoje", titulo: "O que fazer primeiro", texto: "Quem falta cotar, quem espera a proposta e o que está vencendo, do mais urgente para o menos." },
    ],
  },
  { nome: "Nova negociação", em: /^\/painel\/negociacoes\/nova$/, rota: "/painel/negociacoes/nova", passos: DADOS_DA_NEGOCIACAO },
  {
    nome: "Funil",
    em: /^\/painel\/funil$/,
    rota: "/painel/funil",
    passos: [
      { alvo: "pipelines", titulo: "Uma pipeline por vez", texto: "Vendas, reuniões, clientes que faltaram: escolha na lista qual funil ver. Pelo Mover, a negociação passa de uma pipeline para outra." },
      { alvo: "etapas", titulo: "Cada coluna é uma etapa", texto: "Arraste o cartão ou use o botão Mover. Em Vendas, gerar e enviar a cotação já movem sozinhos." },
      { alvo: "filtros", titulo: "Ache rápido", texto: "Busque por cliente, placa ou veículo, ou veja só as propostas que estão vencendo." },
    ],
  },
  {
    nome: "Cotações",
    em: /^\/painel\/cotacoes$/,
    rota: "/painel/cotacoes",
    passos: [{ alvo: "cotacoes", titulo: "Tudo o que já foi cotado", texto: "Cada cotação tem número e não muda mais. Abra a proposta para ver o que o cliente recebeu." }],
  },
  {
    nome: "Cotar",
    em: /^\/painel\/negociacoes\/[^/]+\/cotar$/,
    passos: [
      { alvo: "ajustes", titulo: "Cupom e data", texto: "O cupom desconta só na mensalidade. A data define qual tabela de preços vale." },
      { alvo: "planos", titulo: "Compare e escolha", texto: "O que muda de um plano para o outro vem em destaque. Marque adicionais e combine a adesão aqui mesmo." },
      { alvo: "gerar", titulo: "Gere a cotação", texto: "Ela ganha um número, vale 7 dias e os valores não mudam mais. Sem plano escolhido, o cliente decide na proposta." },
    ],
  },
  { nome: "Corrigir a negociação", em: /^\/painel\/negociacoes\/[^/]+\/editar$/, passos: DADOS_DA_NEGOCIACAO },
  {
    nome: "Negociação",
    em: /^\/painel\/negociacoes\/[^/]+$/,
    passos: [
      { alvo: "cotacao", titulo: "A cotação atual", texto: "Daqui você envia a proposta pelo WhatsApp ou copia o link. Para mudar algo, faça uma nova cotação." },
      { alvo: "origem", titulo: "De onde o cliente veio", texto: "O canal, a campanha do link e quanto tempo ele levou na conversa do site. Ajuda a puxar o assunto certo no primeiro contato." },
      { alvo: "historico", titulo: "O que já aconteceu", texto: "Mostra cada passo da negociação, inclusive quando o cliente abriu a proposta." },
    ],
  },
];

const cadastro = (nome: string, endereco: string, texto: string, noCompleto = false): Tela => ({
  nome,
  em: new RegExp(`^/painel/config/${endereco}$`),
  rota: noCompleto ? `/painel/config/${endereco}` : undefined,
  passos: [{ alvo: "lista", titulo: nome, texto }],
});

const DO_ADMINISTRADOR: Tela[] = [
  cadastro("Pipelines", "pipelines", "A ordem daqui é a do Funil. Abra uma pipeline para mudar as etapas e o movimento automático.", true),
  cadastro("Formulários", "formularios", "Copie o link e cole no site, na bio ou no WhatsApp. O pedido cai na etapa escolhida, para o vendedor certo.", true),
  cadastro("Tabelas de preços", "tabelas", "Cada regional usa a tabela que vale no dia. Para mudar preços, crie a próxima a partir da atual.", true),
  cadastro("Planos", "planos", "Abra um plano para mudar os serviços de cada regional e os adicionais que ele oferece."),
  cadastro("Adicionais", "adicionais", "O preço muda nas próximas cotações. As que já foram geradas ficam como estão."),
  cadastro("Serviços", "servicos", "São os itens que formam os planos. O nome escrito aqui é o que o cliente lê na proposta."),
  cadastro("Regionais", "regionais", "Cada estado pertence a uma regional só, e é ela que define os preços."),
  cadastro("Bases de vendas", "bases", "A base diz em quais regionais cada equipe pode vender."),
  cadastro("Usuários", "usuarios", "O lápis edita os dados. O outro ícone tira ou devolve o acesso na hora.", true),
  {
    nome: "Pipeline",
    em: /^\/painel\/config\/pipelines\/[^/]+$/,
    passos: [{ alvo: "formulario", titulo: "Etapas e movimento", texto: "Renomeie, troque a ordem e o tipo das etapas. Ao apagar uma etapa com negociações, escolha para onde elas vão." }],
  },
  {
    nome: "Formulário",
    em: /^\/painel\/config\/formularios\/[^/]+$/,
    passos: [{ alvo: "formulario", titulo: "Para onde vai o pedido", texto: "Escolha a etapa e quem recebe. No rodízio, cada pedido vai para quem recebeu há mais tempo." }],
  },
  {
    nome: "Cadastro",
    em: /^\/painel\/config\/[^/]+\/[^/]+$/,
    passos: [{ alvo: "formulario", titulo: "Preencha e salve", texto: "Se faltar algo, o campo fica em vermelho e diz o que fazer. O que você mudar vale para as próximas cotações." }],
  },
];

const TODAS = [...DO_VENDEDOR, ...DO_ADMINISTRADOR];

export function TutorialDoPainel({ admin }: { admin: boolean }) {
  return <Tutorial telas={admin ? TODAS : DO_VENDEDOR} chave={admin ? "administrador" : "vendedor"} />;
}
