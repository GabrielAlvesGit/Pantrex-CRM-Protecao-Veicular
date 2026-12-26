"use client";

import { useState, useTransition, type FormEvent } from "react";
import { CAMINHO_DO_TIPO, useListaDaFipe } from "@/app/painel/negociacoes/use-fipe";
import { Aviso } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Busca, type ItemDaBusca } from "@/components/ui/busca";
import { Selecao } from "@/components/ui/campo";
import { Dialogo } from "@/components/ui/dialogo";
import { Icone } from "@/components/ui/icone";
import { avisar, fecharErros, tentar } from "@/components/ui/toast";
import { TIPOS_DE_VEICULO } from "@/domain/negociacao";
import type { TipoDeVeiculo } from "@/domain/tipos";
import type { Retorno } from "@/lib/formulario";

const TIPOS = Object.entries(TIPOS_DE_VEICULO) as [TipoDeVeiculo, string][];
/** A FIPE chama o zero km de 32000 */
const nomeDoAno = (nome: string) => nome.replace(/^32000/, "Zero km");

/** Os códigos da escolha na FIPE: o valor nunca sai daqui */
export interface EscolhaDoVeiculo {
  tipo: TipoDeVeiculo;
  marca: string;
  modelo: string;
  ano: string;
}

type Modo = "corrigir" | "informar";
const NOME: Record<Modo, string> = { corrigir: "Corrigir o veículo", informar: "Informar o veículo" };

/**
 * RF47 (26/12). O cliente corrige o veículo de um pedido fora da tabela, ou informa o de um pedido que
 * chegou sem ele, com a mesma escolha da conversa, pela tabela FIPE. Daqui saem só os códigos: o
 * valor é buscado de novo no servidor, e a cotação é refeita lá.
 */
export function CorrigirVeiculo({ modo, vendedor, acao }: { modo: Modo; vendedor: string; acao: (escolha: EscolhaDoVeiculo) => Promise<Retorno> }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Botao estilo="destaque" icone="editar" onClick={() => setAberto(true)}>
        {NOME[modo]}
      </Botao>
      {/* O diálogo só monta o formulário aberto: a FIPE só é consultada quando a pessoa pede */}
      <Dialogo aberto={aberto} titulo={NOME[modo]} aoFechar={() => setAberto(false)}>
        <Formulario modo={modo} vendedor={vendedor} acao={acao} aoFechar={() => setAberto(false)} />
      </Dialogo>
    </>
  );
}

function Formulario({ modo, vendedor, acao, aoFechar }: { modo: Modo; vendedor: string; acao: (escolha: EscolhaDoVeiculo) => Promise<Retorno>; aoFechar: () => void }) {
  const [tipo, setTipo] = useState<TipoDeVeiculo | "">("");
  const [marca, setMarca] = useState<ItemDaBusca | null>(null);
  const [modelo, setModelo] = useState<ItemDaBusca | null>(null);
  const [ano, setAno] = useState("");
  const [fipeFora, setFipeFora] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, iniciar] = useTransition();

  const raiz = tipo ? `${CAMINHO_DO_TIPO[tipo]}/brands` : null;
  const desistir = () => setFipeFora(true);
  const marcas = useListaDaFipe(raiz, desistir);
  const modelos = useListaDaFipe(raiz && marca ? `${raiz}/${marca.code}/models` : null, desistir);
  const anos = useListaDaFipe(raiz && marca && modelo ? `${raiz}/${marca.code}/models/${modelo.code}/years` : null, desistir);

  function escolherTipo(t: TipoDeVeiculo) {
    setTipo(t);
    setMarca(null);
    setModelo(null);
    setAno("");
    setFipeFora(false);
    setErro("");
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (!tipo || !marca || !modelo || !ano) return setErro("Escolha o tipo, a marca, o modelo e o ano do veículo.");
    setErro("");
    fecharErros();
    iniciar(async () => {
      const r = await tentar(() => acao({ tipo, marca: marca.code, modelo: modelo.code, ano }));
      if (r.erro) return setErro(r.erro);
      if (r.ok) avisar(r.ok, "sucesso");
      aoFechar();
    });
  }

  return (
    <form onSubmit={enviar} noValidate className="space-y-5">
      <p className="text-grafite">
        {modo === "corrigir"
          ? "Escolha o veículo como está no documento. A cotação é refeita na hora, com os preços de hoje."
          : "Escolha o veículo que você quer proteger. A cotação sai na hora, com os preços de hoje."}
      </p>
      <fieldset>
        <legend className="mb-2 font-medium">Tipo do veículo</legend>
        <div className="grid grid-cols-3 gap-2">
          {TIPOS.map(([valor, nome]) => (
            <label
              key={valor}
              className="suave flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-cartao border-2 border-linha bg-papel px-2 py-2 font-semibold text-grafite hover:border-indigo-forte hover:text-indigo-fundo has-checked:border-indigo-forte has-checked:bg-ceu-claro has-checked:text-indigo-fundo has-focus-visible:outline-3 has-focus-visible:outline-sol"
            >
              <input type="radio" name="tipo" value={valor} checked={tipo === valor} onChange={() => escolherTipo(valor)} className="sr-only" />
              <Icone nome={valor} className="size-8" />
              {nome}
            </label>
          ))}
        </div>
      </fieldset>

      {fipeFora ? (
        <Aviso tom="atencao" titulo="A tabela FIPE não respondeu agora">
          <p>Tente de novo em alguns minutos, ou fale com {vendedor} pelo botão do pedido.</p>
        </Aviso>
      ) : (
        tipo && (
          <div className="space-y-5">
            <Busca
              rotulo="Marca"
              icone="escudo"
              dica="Digite para achar, como fiat"
              vazio="Nada com esse nome. Confira como se escreve."
              itens={marcas.itens}
              carregando={marcas.carregando}
              escolhido={marca}
              aoEscolher={(m) => {
                setMarca(m);
                setModelo(null);
                setAno("");
              }}
            />
            <Busca
              rotulo="Modelo"
              icone={tipo}
              dica={marca ? "Digite uma parte do nome" : "Escolha a marca antes"}
              vazio="Nada com esse nome. Tente só uma parte."
              itens={modelos.itens}
              carregando={modelos.carregando}
              disabled={!marca}
              escolhido={modelo}
              aoEscolher={(m) => {
                setModelo(m);
                setAno("");
              }}
            />
            <Selecao rotulo="Ano" icone="calendario" value={ano} disabled={!modelo || anos.carregando} onChange={(e) => setAno(e.target.value)}>
              <option value="">{anos.carregando ? "Buscando os anos…" : modelo ? "Escolha o ano" : "Escolha o modelo antes"}</option>
              {anos.itens.map((a) => (
                <option key={a.code} value={a.code}>
                  {nomeDoAno(a.name)}
                </option>
              ))}
            </Selecao>
          </div>
        )
      )}

      {erro && (
        <p role="alert" className="font-medium text-perigo">
          {erro}
        </p>
      )}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Botao estilo="secundario" disabled={ocupado} onClick={aoFechar}>
          Agora não
        </Botao>
        <Botao type="submit" icone="cotacoes" ocupado={ocupado} disabled={fipeFora}>
          {ocupado ? "Cotando…" : modo === "corrigir" ? "Corrigir e cotar de novo" : "Informar e cotar"}
        </Botao>
      </div>
    </form>
  );
}
