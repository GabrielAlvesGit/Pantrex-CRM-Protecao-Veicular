import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { pagarComCartao } from "@/app/(site)/conta/cartao";
import { PagarNoCartao } from "@/components/pagamento/cartao";
import { SeguirDepoisDePagar } from "@/components/pagamento/depois-de-pagar";
import { AcompanharPagamento, QrCodeDoPix } from "@/components/pagamento/pix";
import { BotaoLink } from "@/components/ui/botao";
import { ComIcone, Icone, type NomeDoIcone } from "@/components/ui/icone";
import { pagosAConferir, pixQueFechou, primeiraCobranca, type Cobranca } from "@/domain/cobranca";
import { areaDepoisDePagar, caminhoDoPagamento } from "@/domain/conta";
import type { PlanoCotado } from "@/domain/tipos";
import { situacaoDaChave } from "@/infrastructure/asaas";
import { bancoDeCobrancas, ehACotacaoMaisRecente, lerNegociacaoDaProposta } from "@/infrastructure/supabase/cobrancas";
import { obterConta } from "@/infrastructure/supabase/conta";
import { lerCotacaoPeloToken } from "@/infrastructure/supabase/repositorios";
import { obterSessao } from "@/infrastructure/supabase/sessao";
import { dataBr, ESTADOS, hojeEmSaoPaulo, numeroDaCotacao, reais } from "@/lib/formato";
import { CriarAreaDepois, FalarComOConsultor, type Area } from "./area";
import { ContaDoPlano, Servicos } from "./plano";
import { BotaoDeImprimir, MarcarVisualizacao } from "./interacoes";
import { AcessoParaOCartao, QueroEstePlano, TrocarForma } from "./pix";

const lerProposta = cache(lerCotacaoPeloToken);

// RF57: o cartão digitado aqui vai à operadora, que pode levar até 30 s para responder
export const maxDuration = 60;

export async function generateMetadata({ params }: PageProps<"/p/[token]">): Promise<Metadata> {
  const proposta = await lerProposta((await params).token);
  if (!proposta) return { title: "Proposta não encontrada", robots: { index: false } };
  const titulo = `Proposta ${numeroDaCotacao(proposta.numero)}`;
  // Aparece na prévia do WhatsApp: sem o nome do cliente
  const description = `Proteção para ${proposta.retrato.veiculo.marca} ${proposta.retrato.veiculo.modelo}. Vale até ${dataBr(proposta.valida_ate ?? "")}.`;
  return { title: titulo, description, openGraph: { title: `${titulo} | Pantrex`, description, locale: "pt_BR" }, robots: { index: false, follow: false } };
}

/**
 * RF12: aberta, sem login. Lê o retrato gravado e não mostra telefone, e-mail nem placa do cliente.
 * RF58: o nome é o de hoje no pedido, que o cliente pode ter corrigido depois da cotação.
 */
export default async function Proposta({ params, searchParams }: PageProps<"/p/[token]">) {
  await connection();
  const { token } = await params;
  // RF56: quem montou o plano na área do cliente chega com o pagamento do plano escolhido já aberto
  const contratar = (await searchParams).contratar === "1";
  const proposta = await lerProposta(token);
  if (!proposta || proposta.retrato.resultado.status !== "ok") notFound();

  const { resultado, veiculo, vendedor, cliente, entrada } = proposta.retrato;
  const numero = numeroDaCotacao(proposta.numero);
  const validade = dataBr(resultado.valida_ate);
  const hoje = hojeEmSaoPaulo();
  const vencida = resultado.valida_ate < hoje;
  const escolhido = resultado.planos.find((p) => p.selecionado);
  const outros = resultado.planos.filter((p) => p !== escolhido);
  const primeiroNome = vendedor.nome.split(" ")[0] ?? vendedor.nome;

  // RF44 e RF48: a cobrança desta proposta, no Pix ou no cartão. Só a mais recente da negociação,
  // ainda válida, pode ser paga
  const [cobrancas, ultima, negociacao, visitante, equipe] = await Promise.all([
    bancoDeCobrancas.pixDaNegociacao(proposta.negociacao_id),
    ehACotacaoMaisRecente(proposta.negociacao_id, proposta.id),
    lerNegociacaoDaProposta(proposta.negociacao_id),
    // RF51: quem abriu o link e já está logado na área do cliente. Mostra só o e-mail da própria sessão
    obterConta().catch(() => null),
    // O vendedor que abre a proposta do cliente não é levado para o login do cliente quando ela é paga
    obterSessao().catch(() => null),
  ]);
  const paga = pixQueFechou(cobrancas);
  // Pago por uma cobrança que já não valia: o vendedor confere antes de confirmar o plano
  const aConferir = paga ? undefined : pagosAConferir(cobrancas)[0];
  const recebido = paga ?? aConferir;
  const pendente = cobrancas.find((c) => c.status === "pendente" && c.cotacao_id === proposta.id && c.vencimento >= hoje);
  // Sem o Asaas ligado, o botão só daria erro: a proposta fica só para consulta, e a conversa segue pela área do cliente
  const podePagar = !recebido && !vencida && ultima && negociacao !== null && situacaoDaChave() === "ok";
  // RF56 e RF57: o dono do pedido, logado, monta o plano na área dele e digita o cartão aqui mesmo
  const dono = Boolean(negociacao?.conta_id && visitante?.id === negociacao.conta_id);
  const montar = !recebido && ultima && dono && negociacao ? `/conta/pedidos/${negociacao.numero}/plano` : null;
  // RF57: pago com a página aberta, quem pagou segue para a área do cliente, onde ficam o comprovante e
  // as mensalidades. Sem login, passa por ele. Quem é da equipe, ou entrou com outra conta, fica aqui
  const aoPagar = !negociacao?.conta_id
    ? null
    : dono
      ? areaDepoisDePagar(negociacao.numero)
      : visitante || equipe
        ? null
        : `/conta/entrar?para=${encodeURIComponent(areaDepoisDePagar(negociacao.numero))}`;

  // RF51: o pagamento e as conversas com o consultor ficam na área do cliente do pedido. Pela proposta,
  // ela só nasce com o e-mail que o consultor anotou
  const area: Area = negociacao?.conta_id
    ? "tem"
    : !negociacao?.tem_email
      ? "sem_email"
      : visitante
        ? { logada: visitante.email }
        : "criar";
  const conversas = negociacao && `/conta/pedidos/${negociacao.numero}/atendimentos${vencida ? "?assunto=proposta_nova" : ""}`;
  const falar = !conversas
    ? null
    : !negociacao?.conta_id
      ? { depois: conversas }
      : { href: visitante?.id === negociacao.conta_id ? conversas : `/conta/entrar?para=${encodeURIComponent(conversas)}` };
  const rotuloDeFalar = vencida ? "Pedir uma proposta nova" : `Falar com ${primeiroNome}`;
  const areaDoPagamento = (p: PlanoCotado, principal: boolean) => {
    if (!podePagar || !negociacao) return null;
    if (pendente?.plano === p.plano) {
      if (pendente.forma === "pix") return <PagueComPix pix={pendente} token={token} />;
      const pagarAqui = caminhoDoPagamento(negociacao.numero, pendente.id);
      return (
        <PagueComCartao cobranca={pendente} token={token}>
          {dono ? (
            <PagarNoCartao valor_centavos={pendente.valor_centavos} pagar={pagarComCartao.bind(null, negociacao.numero, pendente.id)} />
          ) : area !== "tem" ? (
            <AcessoParaOCartao token={token} area={area} consultor={primeiroNome} />
          ) : visitante ? (
            // Logado com outra conta: o pedido é de outro e-mail
            <p className="text-grafite">
              Este pedido está na área do cliente de outro e-mail. Saia da sua conta e entre com o e-mail do pedido para pagar no cartão.
            </p>
          ) : (
            <div className="space-y-3">
              <p className="text-grafite">Para digitar o cartão, entre na sua área do cliente. É nela que ficam o comprovante e as próximas mensalidades.</p>
              <BotaoLink icone="cliente" href={`/conta/entrar?para=${encodeURIComponent(pagarAqui)}`}>
                Entrar e pagar no cartão
              </BotaoLink>
            </div>
          )}
        </PagueComCartao>
      );
    }
    const conta = primeiraCobranca(resultado, p.plano);
    if (!conta) return null;
    const trocaDe = pendente ? pendente.plano_nome : null;
    return (
      <QueroEstePlano
        token={token}
        conta={conta}
        pedeCpf={!negociacao?.asaas_cliente}
        principal={principal}
        abrir={principal && contratar}
        trocaDe={trocaDe}
        area={area}
        consultor={primeiroNome}
      />
    );
  };

  return (
    <div className="bg-areia pb-24 md:py-12 print:bg-transparent print:p-0">
      <MarcarVisualizacao token={token} />
      <SeguirDepoisDePagar
        pago={Boolean(paga)}
        destino={aoPagar}
        texto={
          dono
            ? "Abrindo a sua área do cliente, onde ficam o comprovante e as mensalidades."
            : "Abrindo a entrada da sua área do cliente, onde ficam o comprovante e as mensalidades."
        }
      />
      <main className="mx-auto max-w-4xl overflow-clip bg-papel md:rounded-cartao md:border md:border-linha print:max-w-none print:rounded-none print:border-0">
        <header className="amanhecer-faixa px-6 pt-8 pb-12 text-white md:px-12 md:pt-10 md:pb-14">
          <div className="flex items-start justify-between gap-6">
            <Image src="/marca/logo-claro.svg" alt="Pantrex Proteção Veicular" width={154} height={36} priority unoptimized />
            <p className="dinheiro text-right font-semibold">Nº {numero}</p>
          </div>
          <h1 className="mt-12 max-w-[11ch] text-4xl leading-[1.1] font-bold md:mt-16 md:text-5xl">Proposta de proteção veicular</h1>
        </header>

        <div className="space-y-12 px-6 py-10 md:px-12 md:py-12 print:space-y-8 print:py-8">
          {paga ? (
            <div className="space-y-3">
              <div role="status" className="rounded-cartao bg-sucesso-claro px-5 py-4 text-sucesso [print-color-adjust:exact]">
                <p className="flex items-center gap-2 font-semibold">
                  <Icone nome="visto" /> Pagamento recebido{paga.paga_em && ` em ${dataBr(hojeEmSaoPaulo(new Date(paga.paga_em)))}`}
                </p>
                {/* O link da proposta circula: o comprovante e o cartão ficam só na área do cliente e no painel */}
                <p>
                  Plano {paga.plano_nome} contratado, pago {paga.forma === "cartao" ? "no cartão" : "no Pix"}. {primeiroNome} vai falar
                  com você sobre os próximos passos.
                </p>
                {/* RF50: uma proposta mais nova, depois da venda, serve para trocar de plano na área do cliente */}
                {negociacao?.conta_id &&
                  (ultima && !vencida && paga.cotacao_id !== proposta.id ? (
                    <p className="mt-2 text-noite print:hidden">
                      Para trocar para um plano desta proposta,{" "}
                      <Link href="/conta" className="font-semibold underline underline-offset-4">
                        entre na área do cliente
                      </Link>
                      . A mensalidade nova vale a partir da próxima cobrança, sem adesão de novo.
                    </p>
                  ) : (
                    <p className="mt-2 text-noite print:hidden">
                      O comprovante e as mensalidades ficam na{" "}
                      <Link href="/conta" className="font-semibold underline underline-offset-4">
                        área do cliente
                      </Link>
                      .
                    </p>
                  ))}
              </div>
              {/* RF51: pago sem área, como numa cobrança que o consultor gerou pelo painel. O acesso ainda pode ser criado */}
              {area !== "tem" && <CriarAreaDepois token={token} area={area} consultor={primeiroNome} />}
            </div>
          ) : aConferir ? (
            <div className="space-y-3">
              <div role="status" className="rounded-cartao bg-ceu-claro px-5 py-4">
                <p className="flex items-center gap-2 font-semibold">
                  <Icone nome="visto" /> Pagamento recebido{aConferir.paga_em && ` em ${dataBr(hojeEmSaoPaulo(new Date(aConferir.paga_em)))}`}
                </p>
                <p>{primeiroNome} vai confirmar o seu plano e falar com você.</p>
              </div>
              {area !== "tem" && <CriarAreaDepois token={token} area={area} consultor={primeiroNome} />}
            </div>
          ) : vencida ? (
            <div role="status" className="rounded-cartao bg-perigo-claro px-5 py-4 text-perigo">
              <p className="font-semibold">Esta proposta venceu em {validade}</p>
              {montar ? (
                <>
                  <p>Os valores podem ter mudado. Monte o plano de novo com os preços de hoje, ou peça uma proposta nova a {primeiroNome}.</p>
                  <BotaoLink estilo="secundario" icone="adicionais" href={montar} className="mt-3 print:hidden">
                    Montar com os preços de hoje
                  </BotaoLink>
                </>
              ) : (
                <p>Os valores podem ter mudado. Toque em Pedir uma proposta nova para falar com {primeiroNome}: a nova sai com os preços de hoje.</p>
              )}
            </div>
          ) : (
            !ultima && (
              <div role="status" className="rounded-cartao bg-ceu-claro px-5 py-4">
                <p className="font-semibold">Esta proposta foi atualizada</p>
                {negociacao?.conta_id ? (
                  <p>
                    {primeiroNome} preparou uma proposta mais nova para você. Ela está na sua{" "}
                    <Link href="/conta" className="font-semibold underline underline-offset-4">
                      área do cliente
                    </Link>
                    .
                  </p>
                ) : (
                  <p>
                    {primeiroNome} preparou uma proposta mais nova para você. Toque em Falar com {primeiroNome}: ela fica na sua área do
                    cliente, junto da conversa.
                  </p>
                )}
              </div>
            )
          )}

          <dl className="grid gap-x-10 gap-y-6 sm:grid-cols-[1.4fr_1fr] print:grid-cols-[1.4fr_1fr]">
            <Dado icone="cliente" nome="Preparada para"><span className="font-titulo text-2xl font-bold">{negociacao?.cliente_nome ?? cliente.nome}</span></Dado>
            <div className="grid grid-cols-2 gap-x-6">
              <Dado icone="calendario" nome="Emitida em">{dataBr(entrada.data)}</Dado>
              <Dado icone="relogio" nome="Vale até"><strong>{validade}</strong></Dado>
            </div>
            <Dado icone={veiculo.tipo ?? "carro"} nome="Veículo">
              {veiculo.marca} {veiculo.modelo}
              {veiculo.ano_modelo && <span className="dinheiro">, {veiculo.ano_modelo}</span>}
            </Dado>
            <div className="grid grid-cols-2 gap-x-6">
              <Dado icone="valor" nome="Valor FIPE">{reais(veiculo.valor_fipe_centavos)}</Dado>
              <Dado icone="regionais" nome="Circula em">{ESTADOS[veiculo.uf] ?? veiculo.uf}</Dado>
            </div>
          </dl>

          {escolhido ? (
            <section aria-labelledby="titulo-plano">
              <p className="text-grafite">O seu plano</p>
              <h2 id="titulo-plano" className="text-4xl font-bold">{escolhido.nome}</h2>
              <p className="mt-1 text-grafite">{escolhido.descricao}</p>
              {montar && !vencida && (
                <BotaoLink estilo="discreto" icone="adicionais" href={montar} className="mt-1 -ml-2 print:hidden">
                  Mudar o plano ou os adicionais
                </BotaoLink>
              )}
              <div className="mt-6 grid items-start gap-x-12 gap-y-8 md:grid-cols-2 print:grid-cols-2">
                <ContaDoPlano plano={escolhido} />
                <Pagamentos plano={escolhido} participacao={resultado.participacao} rastreador={resultado.cobra_rastreador} />
              </div>
              {podePagar && <div className="mt-6">{areaDoPagamento(escolhido, true)}</div>}
              <h3 className="mt-10 text-xl font-bold">O que está incluído</h3>
              <Servicos itens={escolhido.servicos} />
            </section>
          ) : (
            <section aria-labelledby="titulo-planos">
              <h2 id="titulo-planos" className="text-3xl font-bold">Os planos para o seu veículo</h2>
              {montar && !vencida ? (
                <>
                  <p className="mt-2 max-w-xl text-grafite">Compare e escolha o seu. Para acrescentar adicionais, monte o plano na sua área.</p>
                  <BotaoLink estilo="secundario" icone="adicionais" href={montar} className="mt-4 print:hidden">
                    Montar o meu plano
                  </BotaoLink>
                </>
              ) : (
                <p className="mt-2 max-w-xl text-grafite">Compare e conte para {primeiroNome} qual combina mais com você.</p>
              )}
            </section>
          )}

          {outros.length > 0 && (
            <section className="print:break-inside-avoid" aria-label={escolhido ? "Outras opções" : "Planos disponíveis"}>
              {escolhido && (
                <>
                  <h2 className="text-2xl font-bold">{outros.length > 1 ? "Outras opções" : "Outra opção"}</h2>
                  <p className="mt-1 text-grafite">Também vale para o seu veículo.</p>
                </>
              )}
              <ul className={`grid items-start gap-5 ${escolhido ? "mt-5" : ""} ${outros.length > 1 ? "md:grid-cols-2 print:grid-cols-2" : ""}`}>
                {outros.map((p) => (
                  <li key={p.plano} className="rounded-cartao border border-linha p-6 print:break-inside-avoid">
                    <h3 className="text-2xl font-bold">{p.nome}</h3>
                    <p className="text-grafite">{p.descricao}</p>
                    <div className={`mt-5 grid items-start gap-x-12 gap-y-6 ${outros.length > 1 ? "" : "md:grid-cols-2 print:grid-cols-2"}`}>
                      <ContaDoPlano plano={p} />
                      <Pagamentos plano={p} participacao={resultado.participacao} rastreador={resultado.cobra_rastreador} />
                    </div>
                    <details className="mt-5 border-t border-linha pt-3 print:hidden" open={!escolhido}>
                      <summary className="min-h-11 cursor-pointer py-2 font-semibold text-indigo-forte">O que está incluído</summary>
                      <Servicos itens={p.servicos} umaColuna={outros.length > 1} />
                    </details>
                    <p className="mt-4 hidden text-sm print:block">Inclui: {p.servicos.join("; ")}.</p>
                    {podePagar && <div className="mt-5">{areaDoPagamento(p, false)}</div>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <footer className="border-t-2 border-noite pt-6 print:break-inside-avoid">
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
              <div>
                <p className="text-grafite">Proposta feita por</p>
                <p className="font-titulo text-2xl font-bold">{vendedor.nome}</p>
                <p className="text-grafite">Consultor da Pantrex</p>
              </div>
              <div className="flex flex-wrap gap-3 print:hidden">
                {falar && (
                  <FalarComOConsultor
                    token={token}
                    area={area}
                    falar={falar}
                    consultor={primeiroNome}
                    rotulo={rotuloDeFalar}
                    className="hidden min-h-11 items-center gap-2 rounded-full bg-sol px-6 font-semibold text-noite hover:bg-sol-claro md:inline-flex"
                  />
                )}
                <BotaoDeImprimir />
              </div>
            </div>
            <p className="mt-6 max-w-2xl text-sm text-grafite">
              Valores calculados em {dataBr(entrada.data)} para os dados deste veículo. Se o modelo, o valor FIPE ou o estado mudarem, peça uma proposta
              nova.
            </p>
          </footer>
        </div>
      </main>

      {falar && (
        <div className="fixed inset-x-0 bottom-0 border-t border-linha bg-papel p-3 md:hidden print:hidden">
          <FalarComOConsultor
            token={token}
            area={area}
            falar={falar}
            consultor={primeiroNome}
            rotulo={rotuloDeFalar}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-sol font-semibold text-noite"
          />
        </div>
      )}
    </div>
  );
}

/** RF44. O Pix gerado para o plano, no lugar do botão. A página confere sozinha quando ele é pago. */
function PagueComPix({ pix, token }: { pix: Cobranca; token: string }) {
  return (
    <section id="pix" aria-labelledby="titulo-pix" className="rounded-cartao border-2 border-indigo p-5 md:p-6 print:hidden">
      <h3 id="titulo-pix" className="flex items-center gap-2 text-xl font-bold">
        <Icone nome="pix" className="size-6 text-indigo" /> Pague com Pix
      </h3>
      <p className="mt-1">
        <strong className="dinheiro">{reais(pix.valor_centavos)}</strong>, a adesão e a 1ª mensalidade do plano {pix.plano_nome}. Vence em{" "}
        <strong className="dinheiro">{dataBr(pix.vencimento)}</strong>.
      </p>
      <div className="mt-5">
        <QrCodeDoPix codigo={pix.pix_copia_e_cola} imagem={pix.pix_imagem} />
      </div>
      <p className="mt-5 text-sm text-grafite">Assim que o pagamento cair, esta página mostra a confirmação. Não precisa mandar comprovante.</p>
      {pix.plano && (
        <div className="mt-3 border-t border-linha pt-3">
          <TrocarForma token={token} plano={pix.plano} para="cartao" />
        </div>
      )}
      <AcompanharPagamento />
    </section>
  );
}

/**
 * RF48 e RF57. A cobrança no cartão, no lugar do botão. O cliente digita o cartão aqui mesmo, logado
 * na área do cliente: o servidor manda direto ao Asaas, e a página mostra quando o pagamento cai.
 */
function PagueComCartao({ cobranca, token, children }: { cobranca: Cobranca; token: string; children: React.ReactNode }) {
  return (
    <section id="cartao" aria-labelledby="titulo-cartao" className="rounded-cartao border-2 border-indigo p-5 md:p-6 print:hidden">
      <h3 id="titulo-cartao" className="flex items-center gap-2 text-xl font-bold">
        <Icone nome="cartao" className="size-6 text-indigo" /> Pague no cartão
      </h3>
      <p className="mt-1">
        <strong className="dinheiro">{reais(cobranca.valor_centavos)}</strong>, a adesão e a 1ª mensalidade do plano {cobranca.plano_nome}. Dá
        para pagar até <strong className="dinheiro">{dataBr(cobranca.vencimento)}</strong>.
      </p>
      <div className="mt-5">{children}</div>
      <p className="mt-5 text-sm text-grafite">Assim que o cartão for aprovado, esta página mostra a confirmação. Não precisa mandar comprovante.</p>
      {cobranca.plano && (
        <div className="mt-3 border-t border-linha pt-3">
          <TrocarForma token={token} plano={cobranca.plano} para="pix" />
        </div>
      )}
    </section>
  );
}

const Dado = ({ icone, nome, children }: { icone: NomeDoIcone; nome: string; children: React.ReactNode }) => (
  <div>
    <dt className="text-sm text-grafite"><ComIcone nome={icone}>{nome}</ComIcone></dt>
    <dd className="dinheiro mt-0.5">{children}</dd>
  </div>
);

function Pagamentos({ plano, participacao, rastreador }: {
  plano: PlanoCotado;
  participacao: { bps: number | null; valor_centavos: number };
  rastreador: boolean;
}) {
  return (
    <dl className="space-y-4">
      <div>
        <dt className="flex justify-between gap-4 font-semibold">
          Adesão <span className="dinheiro">{reais(plano.adesao_final_centavos)}</span>
        </dt>
        <dd className="text-sm text-grafite">Paga uma vez só, na contratação.</dd>
      </div>
      <div>
        <dt className="flex justify-between gap-4 font-semibold">
          Participação <span className="dinheiro">{reais(participacao.valor_centavos)}</span>
        </dt>
        <dd className="text-sm text-grafite">
          {participacao.bps !== null && `${(participacao.bps / 100).toLocaleString("pt-BR")}% do valor FIPE. `}
          Só paga se precisar acionar a proteção.
        </dd>
      </div>
      {rastreador && (
        <div>
          <dt className="font-semibold">Rastreador</dt>
          <dd className="text-sm text-grafite">Este veículo precisa de rastreador instalado.</dd>
        </div>
      )}
    </dl>
  );
}
