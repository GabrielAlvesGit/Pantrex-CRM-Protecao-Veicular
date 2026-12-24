import { describe, expect, it } from "vitest";
import { regraDaPipeline, regraDoFormulario, regraDoPedido } from "@/application/pipelines";
import {
  acharEtapa, antesDoEnvio, ehDeVenda, etapasDeEntrada, etapasDoTipo, gruposParaMover, nomeDoVeiculo, podeCotar, type Negociacao, type Pipeline,
} from "@/domain/negociacao";
import { validar } from "@/lib/formulario";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const etapa = (n: number, pipeline: string, nome: string, tipo: "aberta" | "ganha" | "perdida", ordem: number) => ({ id: id(n), pipeline_id: pipeline, nome, tipo, ordem });

const VENDAS: Pipeline = {
  id: id(1), nome: "Vendas", ordem: 0, arquivada: false, etapa_ao_cotar: id(12), etapa_ao_enviar: id(13),
  etapas: [etapa(11, id(1), "Novo lead", "aberta", 0), etapa(12, id(1), "Cotação", "aberta", 1), etapa(13, id(1), "Em negociação", "aberta", 2), etapa(14, id(1), "Venda", "ganha", 3), etapa(15, id(1), "Perdida", "perdida", 4)],
};
const REUNIAO: Pipeline = {
  id: id(2), nome: "Reunião", ordem: 1, arquivada: false, etapa_ao_cotar: null, etapa_ao_enviar: null,
  etapas: [etapa(21, id(2), "Agendada", "aberta", 0), etapa(22, id(2), "Realizada", "ganha", 1), etapa(23, id(2), "Não compareceu", "perdida", 2)],
};
const ANTIGA: Pipeline = { ...REUNIAO, id: id(3), nome: "Antiga", arquivada: true, etapas: [etapa(31, id(3), "Aberta", "aberta", 0)] };
const TODAS = [VENDAS, REUNIAO, ANTIGA];

describe("pipelines (RF30 a RF33)", () => {
  it("acha a etapa e a pipeline dela, inclusive arquivada", () => {
    expect(acharEtapa(TODAS, id(22))?.pipeline.nome).toBe("Reunião");
    expect(acharEtapa(TODAS, id(31))?.pipeline.arquivada).toBe(true);
    expect(acharEtapa(TODAS, id(99))).toBeNull();
  });

  it("as abertas de todas as pipelines contam, até as arquivadas, que ainda têm negociações", () => {
    expect(etapasDoTipo(TODAS, "aberta")).toEqual([id(11), id(12), id(13), id(21), id(31)]);
  });

  it("negociação nova só começa numa etapa aberta de pipeline ativa", () => {
    const entrada = etapasDeEntrada(TODAS);
    expect(entrada.map((p) => p.nome)).toEqual(["Vendas", "Reunião"]);
    expect(entrada[1]!.etapas.map((e) => e.nome)).toEqual(["Agendada"]);
  });

  it("o Mover mostra primeiro a pipeline da negociação e nunca uma arquivada", () => {
    expect(gruposParaMover(TODAS, id(2)).map((g) => g.nome)).toEqual(["Reunião", "Vendas"]);
  });

  it("pipeline de venda é a que cota ou envia proposta", () => {
    expect(ehDeVenda(VENDAS)).toBe(true);
    expect(ehDeVenda(REUNIAO)).toBe(false);
  });

  it("antes do envio: só etapa aberta antes da marcada para o envio", () => {
    expect(antesDoEnvio(TODAS, id(11))).toBe(true);
    expect(antesDoEnvio(TODAS, id(12))).toBe(true);
    expect(antesDoEnvio(TODAS, id(13))).toBe(false);
    expect(antesDoEnvio(TODAS, id(14))).toBe(false);
    expect(antesDoEnvio(TODAS, id(21))).toBe(false); // Reunião não envia proposta
  });
});

describe("veículo opcional (RF33)", () => {
  const base = { tipo: "carro", marca: "Fiat", modelo: "ARGO 1.0", valor_fipe_centavos: 8_995_600, uf: "SP" } as unknown as Negociacao;
  it("só cota com o veículo inteiro e o estado", () => {
    expect(podeCotar(base)).toBe(true);
    expect(podeCotar({ ...base, uf: null })).toBe(false);
    expect(podeCotar({ ...base, marca: null, modelo: null, tipo: null, valor_fipe_centavos: null })).toBe(false);
  });
  it("sem veículo, o nome avisa", () => {
    expect(nomeDoVeiculo(base)).toBe("Fiat ARGO 1.0");
    expect(nomeDoVeiculo({ marca: null, modelo: null })).toBe("Sem veículo");
  });
});

describe("regra da pipeline", () => {
  const pipeline = {
    id: "", nome: "Pós-venda", arquivada: false, destinos: {}, etapa_ao_cotar: "", etapa_ao_enviar: "",
    etapas: [{ id: id(41), nome: "Boas-vindas", tipo: "aberta" }, { id: id(42), nome: "Ativo", tipo: "ganha" }],
  };
  it("aceita uma pipeline nova sem movimento automático", () => {
    const { dados } = validar(regraDaPipeline, pipeline);
    expect(dados).toMatchObject({ id: null, etapa_ao_cotar: null, etapa_ao_enviar: null });
  });
  it("exige uma etapa aberta", () => {
    expect(validar(regraDaPipeline, { ...pipeline, etapas: [pipeline.etapas[1]] }).erros?.etapas).toMatch(/pelo menos uma etapa aberta/);
  });
  it("não aceita dois-pontos nem nome repetido", () => {
    const erros = validar(regraDaPipeline, { ...pipeline, nome: "Pós: venda", etapas: [...pipeline.etapas, { id: id(43), nome: "ativo", tipo: "aberta" }] }).erros;
    expect(erros?.nome).toMatch(/dois-pontos/);
    expect(erros?.["etapas.2.nome"]).toMatch(/Já existe/);
  });
  it("o movimento automático não leva para perdida nem para etapa fora da lista", () => {
    const perdida = { ...pipeline, etapas: [...pipeline.etapas, { id: id(44), nome: "Cancelou", tipo: "perdida" }], etapa_ao_enviar: id(44), etapa_ao_cotar: id(99) };
    const erros = validar(regraDaPipeline, perdida).erros;
    expect(erros?.etapa_ao_enviar).toMatch(/perdida/);
    expect(erros?.etapa_ao_cotar).toMatch(/não está mais na lista/);
  });
});

describe("regra do formulário (RF34)", () => {
  const formulario = {
    id: "", nome: "Site", endereco: "Cotacao-Site", titulo: "Quero uma cotação", texto: "", etapa_id: id(11),
    recebe: "equipe", base_id: "ligados-internos", vendedor_id: "", pede_veiculo: true, ativo: true,
  };
  it("rodízio na equipe: sem base e sem vendedor, e o endereço fica minúsculo", () => {
    expect(validar(regraDoFormulario, formulario).dados).toMatchObject({ endereco: "cotacao-site", base_id: null, vendedor_id: null });
  });
  it("rodízio de uma base guarda a base; um vendedor exige escolher", () => {
    expect(validar(regraDoFormulario, { ...formulario, recebe: "base" }).dados?.base_id).toBe("ligados-internos");
    expect(validar(regraDoFormulario, { ...formulario, recebe: "vendedor" }).erros?.vendedor_id).toBe("Escolha o vendedor.");
  });
  it("endereço só com letras sem acento, números e hífen", () => {
    expect(validar(regraDoFormulario, { ...formulario, endereco: "cotação site" }).erros?.endereco).toMatch(/sem acento/);
  });
});

describe("pedido do cliente (RF35)", () => {
  const pedido = { nome: "Mariana Costa", celular: "(11) 98700-1122", email: "", uf: "SP", consentimento: "sim" };
  it("limpa o celular e aceita sem e-mail", () => {
    expect(validar(regraDoPedido, pedido).dados).toMatchObject({ celular: "11987001122", email: null });
  });
  it("sem o de acordo, não entra", () => {
    expect(validar(regraDoPedido, { ...pedido, consentimento: "" }).erros?.consentimento).toMatch(/de acordo/);
  });
  it("estado precisa existir", () => {
    expect(validar(regraDoPedido, { ...pedido, uf: "XX" }).erros?.uf).toBe("Escolha o estado.");
  });
});
