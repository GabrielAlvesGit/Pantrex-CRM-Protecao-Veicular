"use client";

import { useState } from "react";
import { Aviso } from "@/components/ui/aviso";
import { Botao, BotaoDeIcone } from "@/components/ui/botao";
import { Entrada, Selecao } from "@/components/ui/campo";
import { TIPOS_DE_ETAPA, type Etapa, type Pipeline, type TipoDeEtapa } from "@/domain/negociacao";
import { Moldura } from "../moldura";
import { salvar } from "./acoes";

export type EtapaNoEditor = Pick<Etapa, "id" | "nome" | "tipo">;

const MAXIMO = 12;
const negociacoes = (n: number) => (n === 1 ? "1 negociação" : `${n} negociações`);
const juntar = (nomes: string[]) => (nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0] ?? "");

/**
 * RF30 e RF32. As etapas ganham o id aqui mesmo, ao serem criadas: assim a etapa nova já pode ser
 * o destino das negociações de uma etapa apagada, tudo no mesmo salvar.
 */
export function EditorDaPipeline({ pipeline, modelo, contagem, formularios }: {
  pipeline?: Pipeline;
  /** As etapas de uma pipeline nova, com os ids já sorteados no servidor */
  modelo: EtapaNoEditor[];
  contagem: Record<string, number>;
  /** Os formulários ligados que mandam pedidos para esta pipeline */
  formularios: string[];
}) {
  const [etapas, setEtapas] = useState<EtapaNoEditor[]>(() => (pipeline ? pipeline.etapas.map(({ id, nome, tipo }) => ({ id, nome, tipo })) : modelo));
  const [destinos, setDestinos] = useState<Record<string, string>>({});
  const [aoCotar, setAoCotar] = useState(pipeline?.etapa_ao_cotar ?? "");
  const [aoEnviar, setAoEnviar] = useState(pipeline?.etapa_ao_enviar ?? "");
  const [aoCobrar, setAoCobrar] = useState(pipeline?.etapa_ao_cobrar ?? "");
  const [aoPagar, setAoPagar] = useState(pipeline?.etapa_ao_pagar ?? "");
  const [aoVencer, setAoVencer] = useState(pipeline?.etapa_ao_vencer ?? "");
  const [arquivada, setArquivada] = useState(pipeline?.arquivada ?? false);

  const originais = pipeline?.etapas ?? [];
  // Só as apagadas com negociações precisam de destino; as vazias somem e pronto
  const removidas = originais.filter((o) => !etapas.some((e) => e.id === o.id) && (contagem[o.id] ?? 0) > 0);
  const comNome = etapas.filter((e) => e.nome.trim().length > 0);
  const naoPerdidas = comNome.filter((e) => e.tipo !== "perdida");
  const marco = (id: string) => (naoPerdidas.some((e) => e.id === id) ? id : "");
  const abertas = comNome.filter((e) => e.tipo === "aberta");
  const aberta = (id: string) => (abertas.some((e) => e.id === id) ? id : "");
  const destinoDe = (id: string) => (comNome.some((e) => e.id === destinos[id]) ? destinos[id]! : "");

  const json = JSON.stringify({
    id: pipeline?.id ?? "",
    arquivada,
    etapas,
    destinos: Object.fromEntries(removidas.flatMap((r) => (destinoDe(r.id) ? [[r.id, destinoDe(r.id)]] : []))),
    etapa_ao_cotar: marco(aoCotar),
    etapa_ao_enviar: marco(aoEnviar),
    // Sempre os três: sem a chave, o banco mantém a marca que já havia
    etapa_ao_cobrar: aberta(aoCobrar),
    etapa_ao_pagar: marco(aoPagar),
    etapa_ao_vencer: aberta(aoVencer),
  });

  const mudar = (i: number, parte: Partial<EtapaNoEditor>) => setEtapas(etapas.map((e, j) => (j === i ? { ...e, ...parte } : e)));
  const trocar = (i: number, j: number) => {
    const copia = [...etapas];
    [copia[i], copia[j]] = [copia[j]!, copia[i]!];
    setEtapas(copia);
  };
  const inserir = (etapa: EtapaNoEditor, em: number) => setEtapas([...etapas.slice(0, em), etapa, ...etapas.slice(em)]);
  // A nova entra depois da última aberta, antes das que encerram
  const acrescentar = () => {
    let depois = -1;
    etapas.forEach((e, i) => e.tipo === "aberta" && (depois = i));
    inserir({ id: crypto.randomUUID(), nome: "", tipo: "aberta" }, depois + 1);
  };

  return (
    <Moldura acao={salvar} voltar="/painel/config/pipelines">
      {(erros) => (
        <>
          <input type="hidden" name="json" value={json} />
          <Entrada
            rotulo="Nome"
            icone="pipelines"
            name="nome"
            defaultValue={pipeline?.nome ?? ""}
            maxLength={40}
            autoComplete="off"
            ajuda="Aparece no seletor do Funil, como Vendas, Reunião ou No-show."
            erro={erros.nome}
            className="max-w-md"
          />

          <fieldset aria-invalid={erros.etapas ? true : undefined} tabIndex={-1}>
            <legend className="text-xl font-bold">Etapas, na ordem do funil</legend>
            <p className="mt-1 text-grafite">
              Aberta: a conversa segue. Ganha e perdida encerram a negociação, e a perdida pede o motivo.
            </p>
            {erros.etapas && <p role="alert" className="mt-2 font-medium text-perigo">{erros.etapas}</p>}
            <ol className="mt-4 space-y-3">
              {etapas.map((e, i) => {
                const quantas = contagem[e.id] ?? 0;
                const nome = e.nome.trim() || `etapa ${i + 1}`;
                return (
                  <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-cartao border border-linha p-3 sm:grid-cols-[1.5rem_minmax(0,1fr)_9.5rem_8.25rem] sm:items-start">
                    <span aria-hidden="true" className="hidden pt-3 text-center font-titulo font-bold text-grafite sm:block">{i + 1}</span>
                    <Entrada
                      rotulo={`Nome da etapa ${i + 1}`}
                      rotuloOculto
                      value={e.nome}
                      onChange={(ev) => mudar(i, { nome: ev.target.value })}
                      maxLength={40}
                      autoComplete="off"
                      placeholder="Nome da etapa"
                      ajuda={quantas > 0 ? `${negociacoes(quantas)} aqui: por isso o tipo não muda.` : undefined}
                      erro={erros[`etapas.${i}.nome`]}
                      className="col-span-2 sm:col-span-1"
                    />
                    <Selecao
                      rotulo={`Tipo da etapa ${i + 1}`}
                      rotuloOculto
                      value={e.tipo}
                      disabled={quantas > 0}
                      onChange={(ev) => mudar(i, { tipo: ev.target.value as TipoDeEtapa })}
                    >
                      {Object.entries(TIPOS_DE_ETAPA).map(([valor, rotulo]) => (
                        <option key={valor} value={valor}>{rotulo}</option>
                      ))}
                    </Selecao>
                    <div className="flex items-center justify-end gap-1">
                      <BotaoDeIcone icone="subir" rotulo={`Subir ${nome}`} disabled={i === 0} onClick={() => trocar(i, i - 1)} />
                      <BotaoDeIcone icone="descer" rotulo={`Descer ${nome}`} disabled={i === etapas.length - 1} onClick={() => trocar(i, i + 1)} />
                      <BotaoDeIcone
                        icone="excluir"
                        tom="perigo"
                        rotulo={`Apagar ${nome}`}
                        disabled={etapas.length === 1}
                        onClick={() => setEtapas(etapas.filter((_, j) => j !== i))}
                      />
                    </div>
                  </li>
                );
              })}
            </ol>
            <Botao estilo="secundario" icone="mais" className="mt-4" disabled={etapas.length >= MAXIMO} onClick={acrescentar}>
              Acrescentar etapa
            </Botao>
          </fieldset>

          {removidas.length > 0 && (
            <section aria-labelledby="titulo-destinos" className="rounded-cartao border border-linha bg-nevoa p-5">
              <h3 id="titulo-destinos" className="text-lg font-bold">Para onde vão as negociações das etapas apagadas</h3>
              <p className="mt-1 text-grafite">Sem destino, a etapa não pode sair. Os formulários dela vão junto, se o destino for uma etapa aberta.</p>
              <div className="mt-4 space-y-4">
                {removidas.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-end gap-x-4 gap-y-2">
                    <Selecao
                      rotulo={`${r.nome}: ${negociacoes(contagem[r.id] ?? 0)} vão para`}
                      value={destinoDe(r.id)}
                      onChange={(ev) => setDestinos({ ...destinos, [r.id]: ev.target.value })}
                      className="min-w-64 flex-1"
                    >
                      <option value="">Escolha a etapa</option>
                      {comNome.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
                    </Selecao>
                    <Botao estilo="discreto" onClick={() => inserir({ id: r.id, nome: r.nome, tipo: r.tipo }, Math.min(r.ordem, etapas.length))}>
                      Manter {r.nome}
                    </Botao>
                  </div>
                ))}
              </div>
            </section>
          )}

          <fieldset>
            <legend className="text-xl font-bold">Movimento automático</legend>
            <p className="mt-1 text-grafite">
              A negociação anda sozinha quando está numa etapa aberta antes da escolhida. Nunca volta, e nunca vai para uma perdida.
            </p>
            <div className="mt-4 grid gap-5 sm:grid-cols-2">
              <Selecao rotulo="Ao gerar a cotação, levar para" icone="cotacoes" value={marco(aoCotar)} onChange={(e) => setAoCotar(e.target.value)} erro={erros.etapa_ao_cotar}>
                <option value="">Não mover</option>
                {naoPerdidas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
              </Selecao>
              <Selecao rotulo="Ao enviar a proposta, levar para" icone="enviadas" value={marco(aoEnviar)} onChange={(e) => setAoEnviar(e.target.value)} erro={erros.etapa_ao_enviar}>
                <option value="">Não mover</option>
                {naoPerdidas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
              </Selecao>
            </div>
            <p className="mt-3 text-sm text-grafite">
              Com um dos dois marcado, a pipeline é de venda: a etapa ganha conta nas vendas do Início, e quem está sem cotação aparece no que fazer primeiro.
              Em pipelines que não cotam, como reunião, deixe Não mover.
            </p>
          </fieldset>

          <fieldset>
            <legend className="text-xl font-bold">Pagamento pelo Pix</legend>
            <p className="mt-1 text-grafite">
              O Pix sai pelo Asaas, com a adesão e a 1ª mensalidade. Depois do pagamento, a mensalidade vence todo mês no mesmo dia.
            </p>
            <div className="mt-4 grid gap-5 sm:grid-cols-2">
              <Selecao
                rotulo="Ao gerar o Pix, levar para"
                icone="pix"
                value={aberta(aoCobrar)}
                onChange={(e) => setAoCobrar(e.target.value)}
                erro={erros.etapa_ao_cobrar}
                ajuda="Mover o card para esta etapa pede o plano e gera o Pix."
              >
                <option value="">Não mover</option>
                {abertas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
              </Selecao>
              <Selecao
                rotulo="Ao receber o pagamento, levar para"
                icone="visto"
                value={marco(aoPagar)}
                onChange={(e) => setAoPagar(e.target.value)}
                erro={erros.etapa_ao_pagar}
                ajuda="Vale de qualquer etapa, menos de uma ganha."
              >
                <option value="">Não mover</option>
                {naoPerdidas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
              </Selecao>
              <Selecao
                rotulo="Mensalidade vencida abre um caso em"
                icone="alerta"
                value={aberta(aoVencer)}
                onChange={(e) => setAoVencer(e.target.value)}
                erro={erros.etapa_ao_vencer}
                ajuda="Só uma pipeline recebe os casos: marcar aqui tira a marca de onde estiver."
              >
                <option value="">Nesta pipeline, não</option>
                {abertas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
              </Selecao>
            </div>
          </fieldset>

          {pipeline && (
            <div className="space-y-3">
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={arquivada} onChange={(e) => setArquivada(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-indigo-forte" />
                <span>
                  <span className="font-medium">Arquivar esta pipeline</span>
                  <span className="block text-grafite">
                    Sai do Funil e não recebe negociações novas. As que estão nela continuam guardadas, e dá para desarquivar quando quiser.
                  </span>
                </span>
              </label>
              {arquivada && formularios.length > 0 && (
                <Aviso tom="atencao">
                  {formularios.length === 1 ? `O formulário ${formularios[0]} para` : `Os formulários ${juntar(formularios)} param`} de receber pedidos
                  enquanto ela estiver arquivada.
                </Aviso>
              )}
            </div>
          )}
        </>
      )}
    </Moldura>
  );
}
