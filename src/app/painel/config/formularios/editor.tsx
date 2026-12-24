"use client";

import { useState } from "react";
import { AreaDeTexto, Entrada, Opcoes, Selecao } from "@/components/ui/campo";
import type { GrupoDeEtapas } from "@/domain/negociacao";
import type { Formulario } from "@/infrastructure/supabase/repositorios";
import { Moldura } from "../moldura";
import { salvar } from "./acoes";

type Recebe = "equipe" | "base" | "vendedor";

interface ComNome {
  id: string;
  nome: string;
}

/** "Cotação do site" vira "cotacao-do-site" */
const enderecoDe = (nome: string) =>
  nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** RF34 */
export function EditorDoFormulario({ formulario, entrada, vendedores, bases }: {
  formulario?: Formulario;
  entrada: GrupoDeEtapas[];
  vendedores: ComNome[];
  bases: ComNome[];
}) {
  const [nome, setNome] = useState(formulario?.nome ?? "");
  const [endereco, setEndereco] = useState(formulario?.endereco ?? "");
  const [enderecoMexido, setEnderecoMexido] = useState(Boolean(formulario));
  const [recebe, setRecebe] = useState<Recebe>(formulario?.vendedor_id ? "vendedor" : formulario?.base_id ? "base" : "equipe");
  const atual = entrada.some((p) => p.etapas.some((e) => e.id === formulario?.etapa_id)) ? formulario!.etapa_id : "";

  return (
    <Moldura acao={salvar} voltar="/painel/config/formularios">
      {(erros) => (
        <>
          <input type="hidden" name="id" value={formulario?.id ?? ""} />
          <div className="grid gap-5 md:grid-cols-2">
            <Entrada
              rotulo="Nome"
              icone="formularios"
              name="nome"
              value={nome}
              onChange={(e) => {
                setNome(e.target.value);
                if (!enderecoMexido) setEndereco(enderecoDe(e.target.value));
              }}
              maxLength={60}
              autoComplete="off"
              ajuda="Só a equipe vê. Aparece no histórico da negociação."
              erro={erros.nome}
            />
            <Entrada
              rotulo="Endereço do link"
              icone="externo"
              name="endereco"
              value={endereco}
              onChange={(e) => {
                setEnderecoMexido(true);
                setEndereco(e.target.value.toLowerCase());
              }}
              maxLength={40}
              autoComplete="off"
              ajuda={`O link fica /f/${endereco || "endereco"}. Mudar o endereço faz o link antigo parar de abrir.`}
              erro={erros.endereco}
            />
          </div>

          <div className="grid gap-5">
            <Entrada rotulo="Título" name="titulo" defaultValue={formulario?.titulo ?? ""} maxLength={80} autoComplete="off" ajuda="A primeira coisa que o cliente lê, como Quero uma cotação." erro={erros.titulo} />
            <AreaDeTexto rotulo="Texto" opcional name="texto" defaultValue={formulario?.texto ?? ""} maxLength={400} ajuda="Diga o que acontece depois de enviar." erro={erros.texto} />
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <Selecao rotulo="Onde o pedido cai" icone="funil" name="etapa_id" defaultValue={atual} erro={erros.etapa_id} ajuda="Uma etapa aberta de uma pipeline ativa.">
              <option value="">Escolha a etapa</option>
              {entrada.map((p) => (
                <optgroup key={p.id} label={p.nome}>
                  {p.etapas.map((e) => <option key={e.id} value={e.id}>{p.nome}, {e.nome}</option>)}
                </optgroup>
              ))}
            </Selecao>
            <div className="space-y-4">
              <Opcoes
                rotulo="Quem recebe"
                icone="usuarios"
                nome="recebe"
                valor={recebe}
                aoMudar={setRecebe}
                opcoes={[
                  { valor: "equipe", nome: "Rodízio na equipe" },
                  { valor: "base", nome: "Rodízio de uma base" },
                  { valor: "vendedor", nome: "Um vendedor" },
                ]}
              />
              {recebe === "base" && (
                <Selecao rotulo="Base" icone="bases" name="base_id" defaultValue={formulario?.base_id ?? ""} erro={erros.base_id}>
                  <option value="">Escolha a base</option>
                  {bases.map((b) => <option key={b.id} value={b.id}>{b.nome}</option>)}
                </Selecao>
              )}
              {recebe === "vendedor" && (
                <Selecao rotulo="Vendedor" icone="cliente" name="vendedor_id" defaultValue={formulario?.vendedor_id ?? ""} erro={erros.vendedor_id}>
                  <option value="">Escolha o vendedor</option>
                  {vendedores.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}
                </Selecao>
              )}
              <p className="text-sm text-grafite">
                {recebe === "vendedor"
                  ? "Todo pedido vai para essa pessoa."
                  : "Cada pedido vai para o vendedor que recebeu pelo formulário há mais tempo, para dividir por igual."}
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <Caixa name="pede_veiculo" marcada={formulario?.pede_veiculo ?? true} titulo="Pedir o veículo">
              O cliente escolhe marca, modelo e ano na tabela FIPE, e o vendedor já recebe pronto para cotar. Sem o veículo, ele completa depois.
            </Caixa>
            <Caixa name="ativo" marcada={formulario?.ativo ?? true} titulo="Recebendo pedidos">
              Desligado, o link continua abrindo, mas avisa que o formulário não está recebendo pedidos agora.
            </Caixa>
          </div>
        </>
      )}
    </Moldura>
  );
}

function Caixa({ name, marcada, titulo, children }: { name: string; marcada: boolean; titulo: string; children: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" name={name} value="sim" defaultChecked={marcada} className="mt-0.5 size-5 shrink-0 accent-indigo-forte" />
      <span>
        <span className="font-medium">{titulo}</span>
        <span className="block text-grafite">{children}</span>
      </span>
    </label>
  );
}
