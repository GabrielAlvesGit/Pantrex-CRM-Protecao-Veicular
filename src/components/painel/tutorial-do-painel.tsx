"use client";

import { Tutorial, type Tela } from "@/components/ui/tutorial";

const DADOS_DA_NEGOCIACAO: Tela["passos"] = [
  {
    alvo: "cliente",
    titulo: "Quem é o cliente",
    texto: "Nome, celular com DDD e e-mail. O e-mail é o login dele na área do cliente, onde ele paga e conversa com você.",
  },
  { alvo: "veiculo", titulo: "Qual é o veículo", texto: "Escolha marca, modelo e ano: o valor FIPE vem sozinho. Ainda não sabe? Deixe em branco e complete antes de cotar." },
  { alvo: "salvar", titulo: "Salve e veja os preços", texto: "Com o veículo, os planos aparecem lado a lado. Na negociação nova, escolha também em que pipeline e etapa ela começa." },
];

/** O Início muda com o perfil: o administrador vê a equipe inteira e o rodízio dos formulários */
const inicio = (admin: boolean): Tela => ({
  nome: "Início",
  em: /^\/painel$/,
  rota: "/painel",
  passos: [
    { alvo: "nova", titulo: "Tudo começa aqui", texto: "Chegou um cliente? Toque em Nova negociação, no menu de qualquer tela." },
    {
      alvo: "resumo",
      titulo: admin ? "O mês da equipe em três números" : "O seu mês em três números",
      texto: "Negociações abertas, propostas enviadas e vendas. Toque em um número para ver de onde ele vem.",
    },
    { alvo: "hoje", titulo: "O que fazer primeiro", texto: "Quem falta cotar, quem espera a proposta e o que está vencendo, do mais urgente para o menos." },
    {
      alvo: "agora",
      titulo: "O funil agora",
      texto: "Quantas negociações estão em cada etapa e quanto somam por mês. As outras pipelines aparecem embaixo, com o total de abertas.",
    },
    ...(admin
      ? [
          {
            alvo: "rodizio",
            titulo: "Rodízio dos vendedores",
            texto: "Quem recebe os próximos pedidos do site: primeiro quem está há mais tempo sem receber. Formulário ligado a um vendedor fica fora do rodízio.",
          },
        ]
      : []),
  ],
});

const DO_DIA_A_DIA: Tela[] = [
  { nome: "Nova negociação", em: /^\/painel\/negociacoes\/nova$/, rota: "/painel/negociacoes/nova", passos: DADOS_DA_NEGOCIACAO },
  {
    nome: "Funil",
    em: /^\/painel\/funil$/,
    rota: "/painel/funil",
    passos: [
      {
        alvo: "pipelines",
        titulo: "Uma pipeline por vez",
        texto: "Vendas, inadimplência, reuniões: escolha na lista qual funil ver. Pelo Mover, a negociação passa de uma pipeline para outra.",
      },
      {
        alvo: "etapas",
        titulo: "Cada coluna é uma etapa",
        texto:
          "Arraste o cartão ou use o Mover. Ele também anda sozinho: ao gerar a cotação, ao enviar a proposta, ao cobrar e quando o pagamento cai. A mensalidade vencida abre um cartão na inadimplência.",
      },
      {
        alvo: "filtros",
        titulo: "Ache rápido",
        texto: "Busque por cliente, placa ou veículo. Nos filtros, veja só as cotações que estão vencendo ou os pedidos de uma origem, como uma campanha.",
      },
    ],
  },
  {
    nome: "Cotações",
    em: /^\/painel\/cotacoes$/,
    rota: "/painel/cotacoes",
    passos: [{ alvo: "cotacoes", titulo: "Tudo o que já foi cotado", texto: "Cada cotação tem número e não muda mais. Abra a proposta para ver o que o cliente recebeu." }],
  },
  {
    nome: "Atendimentos",
    em: /^\/painel\/atendimentos$/,
    rota: "/painel/atendimentos",
    passos: [
      {
        alvo: "filtros",
        titulo: "Quem espera resposta",
        texto: "Em análise ficam os abertos, com quem espera resposta primeiro. O número ao lado de Atendimentos, no menu, conta quantos esperam.",
      },
      {
        alvo: "lista",
        titulo: "Abra e responda",
        texto: "Cada atendimento é um pedido que o cliente fez pela área do cliente. Toque para ler a conversa e responder.",
        opcional: true,
      },
    ],
  },
  {
    nome: "Atendimento",
    em: /^\/painel\/atendimentos\/[^/]+$/,
    passos: [
      { alvo: "conversa", titulo: "A conversa", texto: "Responda aqui embaixo. O cliente lê na área do cliente, com o aviso de resposta nova." },
      {
        alvo: "situacao",
        titulo: "Resolvido ou concluído",
        texto: "Marque como resolvido quando responder: se o cliente escrever de novo, volta para análise. Concluir encerra o atendimento, com um resumo do que foi feito.",
        opcional: true,
      },
      { alvo: "sobre", titulo: "Sobre o atendimento", texto: "O cliente, o pedido, o assunto e quando começou. Daqui você abre a negociação." },
    ],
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
      {
        alvo: "cotacao",
        titulo: "A cotação atual",
        texto: "Daqui você envia a proposta pelo WhatsApp ou copia o link. Para mudar algo, faça uma nova cotação.",
        opcional: true,
      },
      {
        alvo: "pagamento",
        titulo: "O pagamento",
        texto: "O cliente paga pela proposta, no Pix ou no cartão, e a cobrança aparece aqui com o comprovante. Quando o pagamento cai, a negociação anda sozinha.",
        opcional: true,
      },
      {
        alvo: "conversas",
        titulo: "Conversas com o cliente",
        texto: "O que o cliente pede pela área do cliente aparece aqui. Toque em um atendimento para responder.",
        opcional: true,
      },
      {
        alvo: "area",
        titulo: "A área do cliente",
        texto: "O cliente acompanha o pedido e paga as mensalidades por ela. Se ele esquecer a senha, gere aqui o link de uma nova.",
        opcional: true,
      },
      {
        alvo: "origem",
        titulo: "De onde o cliente veio",
        texto: "O canal, a campanha do link e quanto tempo ele levou na conversa do site. Ajuda a puxar o assunto certo no primeiro contato.",
        // O caso de inadimplência mostra de qual venda ele nasceu, não um canal
        opcional: true,
      },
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
  {
    nome: "Conversão por etapa",
    em: /^\/painel\/conversas$/,
    rota: "/painel/conversas",
    passos: [
      { alvo: "filtros", titulo: "Qual conversa e quando", texto: "Cada formulário tem a sua conversa. Escolha qual ver e o período: 7, 30 ou 90 dias." },
      {
        alvo: "resumo",
        titulo: "Quem chegou ao fim",
        texto: "De quem abriu a conversa: quantos enviaram o pedido, quantos pararam depois de deixar o celular e quantos saíram antes.",
        opcional: true,
      },
      {
        alvo: "origens",
        titulo: "De onde vieram",
        texto: "Anúncio, redes sociais, busca ou link direto. Ponha utm no link do formulário e a campanha aparece aqui.",
        opcional: true,
      },
      {
        alvo: "perguntas",
        titulo: "Etapa por etapa",
        texto: "Quantas pessoas passaram de cada etapa da conversa. A maior queda mostra onde vale mexer.",
        opcional: true,
      },
      {
        alvo: "pararam",
        titulo: "Quem parou no meio",
        texto: "Deixaram o nome e o celular, mas não enviaram. Vale chamar pelo WhatsApp: a pessoa já mostrou interesse.",
        opcional: true,
      },
    ],
  },
  cadastro("Pipelines", "pipelines", "A ordem daqui é a do Funil. Abra uma pipeline para mudar as etapas e o movimento automático.", true),
  cadastro("Formulários", "formularios", "Copie o link e cole no site, na bio ou no WhatsApp. O pedido cai na etapa escolhida, para o vendedor certo.", true),
  {
    nome: "Pagamentos",
    em: /^\/painel\/config\/pagamentos$/,
    passos: [
      {
        alvo: "conexao",
        titulo: "A conexão com o Asaas",
        texto: "Mostra se o sistema fala com o Asaas, a chave Pix da conta e o aviso de pagamento, que confirma cada pagamento sozinho.",
      },
      {
        alvo: "avisos",
        titulo: "O que o Asaas avisou",
        texto: "Cada pagamento, vencimento ou devolução que chegou do Asaas. Se uma negociação não andou sozinha, comece por aqui.",
      },
    ],
  },
  cadastro("Tabelas de preços", "tabelas", "Cada regional usa a tabela que vale no dia. Para mudar preços, crie a próxima a partir da atual.", true),
  cadastro("Planos", "planos", "Abra um plano para mudar os serviços de cada regional e os adicionais que ele oferece."),
  cadastro("Adicionais", "adicionais", "O preço muda nas próximas cotações. As que já foram geradas ficam como estão."),
  cadastro("Serviços", "servicos", "São os itens que formam os planos. O nome escrito aqui é o que o cliente lê na proposta."),
  cadastro("Regionais", "regionais", "Cada estado pertence a uma regional só, e é ela que define os preços."),
  cadastro("Bases de vendas", "bases", "A base diz em quais regionais cada equipe pode vender."),
  cadastro("Usuários", "usuarios", "O lápis edita os dados. O outro ícone tira ou devolve o acesso na hora.", true),
  {
    nome: "Conferência",
    em: /^\/painel\/config\/conferencia$/,
    passos: [
      {
        alvo: "casos",
        titulo: "Os 10 casos de referência",
        texto: "Cada caso é calculado agora, com as tabelas do sistema, e comparado com o resultado conhecido. Todos devem bater ao centavo.",
      },
      { alvo: "outros", titulo: "Confira outros casos", texto: "Cole casos no mesmo formato e o sistema calcula cada um na hora." },
    ],
  },
  {
    nome: "Pipeline",
    em: /^\/painel\/config\/pipelines\/[^/]+$/,
    passos: [{ alvo: "formulario", titulo: "Etapas e movimento", texto: "Renomeie, troque a ordem e o tipo das etapas. Ao apagar uma etapa com negociações, escolha para onde elas vão." }],
  },
  {
    nome: "Formulário",
    em: /^\/painel\/config\/formularios\/[^/]+$/,
    passos: [
      {
        alvo: "formulario",
        titulo: "Para onde vai o pedido",
        texto: "Escolha a etapa e quem recebe. No rodízio, cada pedido vai para quem está há mais tempo sem receber, e o Início mostra quem é o próximo.",
      },
    ],
  },
  {
    nome: "Cadastro",
    em: /^\/painel\/config\/[^/]+\/[^/]+$/,
    passos: [{ alvo: "formulario", titulo: "Preencha e salve", texto: "Se faltar algo, o campo fica em vermelho e diz o que fazer. O que você mudar vale para as próximas cotações." }],
  },
];

const DO_VENDEDOR = [inicio(false), ...DO_DIA_A_DIA];
const TODAS = [inicio(true), ...DO_DIA_A_DIA, ...DO_ADMINISTRADOR];

export function TutorialDoPainel({ admin }: { admin: boolean }) {
  return <Tutorial telas={admin ? TODAS : DO_VENDEDOR} chave={admin ? "administrador" : "vendedor"} />;
}
