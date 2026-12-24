"use client";

import Link from "next/link";
import { useState } from "react";
import { useListaDaFipe } from "@/app/painel/negociacoes/use-fipe";
import { Aviso } from "@/components/ui/aviso";
import { Botao, BotaoLink } from "@/components/ui/botao";
import { Busca, type ItemDaBusca } from "@/components/ui/busca";
import { Entrada, Selecao } from "@/components/ui/campo";
import { useFormulario } from "@/components/ui/formulario";
import { Icone } from "@/components/ui/icone";
import { TIPOS_DE_VEICULO } from "@/domain/negociacao";
import type { TipoDeVeiculo } from "@/domain/tipos";
import { CAMINHO_DO_TIPO } from "@/lib/fipe";
import { celularBr, ESTADOS, limparCelular, linkDoWhatsapp } from "@/lib/formato";
import { enviar, type RetornoDoPedido } from "./acoes";

const TIPOS = Object.entries(TIPOS_DE_VEICULO) as [TipoDeVeiculo, string][];
const ESTADOS_EM_ORDEM = Object.entries(ESTADOS).sort((a, b) => a[1].localeCompare(b[1]));
const nomeDoAno = (nome: string) => nome.replace(/^32000/, "Zero km");

/** RF35. O cliente se apresenta e, se o formulário pedir, escolhe o veículo na tabela FIPE. */
export function PedidoDoCliente({ endereco, pedeVeiculo }: { endereco: string; pedeVeiculo: boolean }) {
  const { retorno, erros, enviando, form } = useFormulario(enviar.bind(null, endereco));
  const pronto = (retorno as RetornoDoPedido).pronto;

  const [tipo, setTipo] = useState<TipoDeVeiculo>("carro");
  const [marca, setMarca] = useState<ItemDaBusca | null>(null);
  const [modelo, setModelo] = useState<ItemDaBusca | null>(null);
  const [ano, setAno] = useState("");
  const [fipeFora, setFipeFora] = useState(false);

  const desistir = () => setFipeFora(true);
  const raiz = `${CAMINHO_DO_TIPO[tipo]}/brands`;
  const marcas = useListaDaFipe(pedeVeiculo && !fipeFora ? raiz : null, desistir);
  const modelos = useListaDaFipe(marca && !fipeFora ? `${raiz}/${marca.code}/models` : null, desistir);
  const anos = useListaDaFipe(marca && modelo && !fipeFora ? `${raiz}/${marca.code}/models/${modelo.code}/years` : null, desistir);

  if (pronto) return <Pronto {...pronto} />;

  return (
    <form {...form} className="space-y-8 rounded-cartao border border-linha bg-papel p-5 shadow-sm md:p-8">
      {/* Isca para robôs: escondida de quem usa e de quem ouve a tela */}
      <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden">
        <label>
          Deixe em branco
          <input name="site" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <fieldset className="space-y-5">
        <legend className="mb-4 text-2xl font-bold">Seus dados</legend>
        <Entrada rotulo="Nome" icone="cliente" name="nome" autoComplete="name" erro={erros.nome} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Entrada
            rotulo="Celular com DDD"
            icone="telefone"
            name="celular"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="(11) 91234-5678"
            onBlur={(e) => (e.target.value = celularBr(limparCelular(e.target.value)))}
            ajuda="É por ele que o consultor chama você no WhatsApp."
            erro={erros.celular}
          />
          <Entrada rotulo="E-mail" icone="email" opcional name="email" type="email" autoComplete="email" erro={erros.email} />
        </div>
      </fieldset>

      {pedeVeiculo && (
        <fieldset className="space-y-5">
          <legend className="mb-1 text-2xl font-bold">Seu veículo</legend>
          <p className="text-grafite">Com ele, o consultor já chega com os preços. Se não achar, pode enviar sem: ele completa com você.</p>
          <input type="hidden" name="tipo" value={tipo} />
          <input type="hidden" name="fipe_marca" value={marca?.code ?? ""} />
          <input type="hidden" name="fipe_modelo" value={modelo?.code ?? ""} />
          <input type="hidden" name="fipe_ano" value={ano} />
          <div role="radiogroup" aria-label="Tipo do veículo" className="grid grid-cols-3 gap-3">
            {TIPOS.map(([valor, nome]) => (
              <label
                key={valor}
                className="suave flex cursor-pointer flex-col items-center gap-1 rounded-cartao border-2 border-linha px-2 py-3 font-semibold text-grafite hover:border-ceu has-checked:border-indigo-forte has-checked:bg-ceu-claro has-checked:text-indigo-fundo has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-sol"
              >
                <input
                  type="radio"
                  name="tipo_escolhido"
                  value={valor}
                  checked={valor === tipo}
                  onChange={() => {
                    setTipo(valor);
                    setMarca(null);
                    setModelo(null);
                    setAno("");
                  }}
                  className="sr-only"
                />
                <Icone nome={valor} className="size-9" />
                {nome}
              </label>
            ))}
          </div>
          {fipeFora ? (
            <Aviso tom="atencao" titulo="A tabela FIPE não respondeu agora">
              Envie o pedido assim mesmo: o consultor confirma o veículo com você.
            </Aviso>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2">
              <Busca
                rotulo="Marca"
                icone="escudo"
                dica="Digite para achar"
                vazio="Nada com esse nome. Confira como se escreve ou envie sem o veículo."
                itens={marcas.itens}
                carregando={marcas.carregando}
                escolhido={marca}
                aoEscolher={(m) => {
                  setMarca(m);
                  setModelo(null);
                  setAno("");
                }}
              />
              <Selecao
                rotulo="Ano"
                icone="calendario"
                className="order-last sm:order-none"
                value={ano}
                disabled={!modelo}
                onChange={(e) => setAno(e.target.value)}
              >
                <option value="">{anos.carregando ? "Buscando…" : modelo ? "Escolha o ano" : "Escolha o modelo antes"}</option>
                {anos.itens.map((a) => <option key={a.code} value={a.code}>{nomeDoAno(a.name)}</option>)}
              </Selecao>
              <div className="sm:col-span-2">
                <Busca
                  rotulo="Modelo"
                  icone={tipo}
                  dica={marca ? "Digite parte do nome, como onix 1.0" : "Escolha a marca antes"}
                  vazio="Nada com esse nome. Tente só uma parte, como onix."
                  itens={modelos.itens}
                  carregando={modelos.carregando}
                  disabled={!marca}
                  escolhido={modelo}
                  aoEscolher={(m) => {
                    setModelo(m);
                    setAno("");
                  }}
                />
              </div>
            </div>
          )}
        </fieldset>
      )}

      <div className="space-y-5">
        <Selecao
          rotulo={pedeVeiculo ? "Estado onde o veículo roda" : "Seu estado"}
          icone="regionais"
          name="uf"
          defaultValue=""
          ajuda={pedeVeiculo ? "É ele que define a tabela de preços." : undefined}
          erro={erros.uf}
          className="sm:max-w-sm"
        >
          <option value="">Escolha o estado</option>
          {ESTADOS_EM_ORDEM.map(([sigla, nome]) => <option key={sigla} value={sigla}>{nome}</option>)}
        </Selecao>

        <label className="flex cursor-pointer items-start gap-3" aria-invalid={erros.consentimento ? true : undefined}>
          <input type="checkbox" name="consentimento" value="sim" className="mt-0.5 size-5 shrink-0 accent-indigo-forte" />
          <span>
            Aceito que a Pantrex use estes dados para falar comigo sobre a proteção do meu veículo, como explica a{" "}
            <Link href="/privacidade" target="_blank" className="font-semibold text-indigo-forte underline underline-offset-4">
              política de privacidade
            </Link>
            .
            {erros.consentimento && <span role="alert" className="mt-1 block font-medium text-perigo">{erros.consentimento}</span>}
          </span>
        </label>
      </div>

      <Botao type="submit" estilo="destaque" icone="enviadas" ocupado={enviando} className="w-full sm:w-auto">Enviar pedido</Botao>
    </form>
  );
}

function Pronto({ cliente, vendedor, whatsapp, numero }: NonNullable<RetornoDoPedido["pronto"]>) {
  const mensagem = `Oi, ${vendedor}! Acabei de enviar o pedido nº ${numero} pelo site da Pantrex.`;
  return (
    <div role="status" className="rounded-cartao border border-linha bg-papel p-6 text-center shadow-sm md:p-10">
      <span className="mx-auto grid size-16 place-items-center rounded-full bg-sucesso-claro text-sucesso">
        <Icone nome="visto" className="size-9" />
      </span>
      <h2 className="mt-5 text-3xl font-bold">Pronto, {cliente}!</h2>
      <p className="mx-auto mt-3 max-w-md text-lg text-grafite">
        {vendedor} vai chamar você no WhatsApp. O número do seu pedido é <strong className="text-noite">{numero}</strong>.
      </p>
      <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
        {whatsapp && (
          <BotaoLink estilo="destaque" icone="conversa" href={linkDoWhatsapp(whatsapp, mensagem)} target="_blank" rel="noopener">
            Chamar {vendedor} agora
          </BotaoLink>
        )}
        <BotaoLink estilo="secundario" href="/planos">Conhecer os planos</BotaoLink>
      </div>
    </div>
  );
}
