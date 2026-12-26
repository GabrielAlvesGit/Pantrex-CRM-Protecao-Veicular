import { describe, expect, it } from "vitest";
import { regraDaPipeline, regraDoFormulario } from "@/application/pipelines";
import {
  acharEtapa, antesDoEnvio, ehDeVenda, etapasDeEntrada, etapasDoTipo, foraDaTabelaParaOCliente, gruposParaMover, nomeDoVeiculo, podeCotar,
  type Negociacao, type Pipeline,
} from "@/domain/negociacao";
import { reais } from "@/lib/formato";
import { validar } from "@/lib/formulario";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const etapa = (n: number, pipeline: string, nome: string, tipo: "aberta" | "ganha" | "perdida", ordem: number) => ({ id: id(n), pipeline_id: pipeline, nome, tipo, ordem });

const VENDAS: Pipeline = {
  id: id(1), nome: "Vendas", ordem: 0, arquivada: false, etapa_ao_cotar: id(12), etapa_ao_enviar: id(13),
  etapa_ao_cobrar: null, etapa_ao_pagar: id(14), etapa_ao_vencer: null,
  etapas: [etapa(11, id(1), "Novo lead", "aberta", 0), etapa(12, id(1), "Cotação", "aberta", 1), etapa(13, id(1), "Em negociação", "aberta", 2), etapa(14, id(1), "Venda", "ganha", 3), etapa(15, id(1), "Perdida", "perdida", 4)],
};
const REUNIAO: Pipeline = {
  id: id(2), nome: "Reunião", ordem: 1, arquivada: false, etapa_ao_cotar: null, etapa_ao_enviar: null,
  etapa_ao_cobrar: null, etapa_ao_pagar: null, etapa_ao_vencer: null,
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

  it("o Mover marca a etapa que gera o Pix (RF44), e só ela", () => {
    const comPix = { ...VENDAS, etapa_ao_cobrar: id(13) };
    const [vendas] = gruposParaMover([comPix, REUNIAO], id(1));
    expect(vendas!.etapas.filter((e) => e.pix).map((e) => e.nome)).toEqual(["Em negociação"]);
    expect(gruposParaMover(TODAS, id(1)).flatMap((g) => g.etapas).some((e) => e.pix)).toBe(false);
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
  it("o Pix e a mensalidade vencida levam só para etapa aberta; o pagamento, também para a ganha (RF44 e RF45)", () => {
    const comPix = { ...pipeline, etapa_ao_cobrar: id(41), etapa_ao_pagar: id(42), etapa_ao_vencer: id(41) };
    expect(validar(regraDaPipeline, comPix).dados).toMatchObject({ etapa_ao_cobrar: id(41), etapa_ao_pagar: id(42), etapa_ao_vencer: id(41) });

    const naGanha = validar(regraDaPipeline, { ...pipeline, etapa_ao_cobrar: id(42), etapa_ao_vencer: id(42) }).erros;
    expect(naGanha?.etapa_ao_cobrar).toMatch(/etapa aberta/);
    expect(naGanha?.etapa_ao_vencer).toMatch(/etapa aberta/);

    const perdida = { ...pipeline, etapas: [...pipeline.etapas, { id: id(44), nome: "Cancelou", tipo: "perdida" }], etapa_ao_pagar: id(44) };
    expect(validar(regraDaPipeline, perdida).erros?.etapa_ao_pagar).toMatch(/perdida/);
  });
  it("sem as marcas do Pix, elas vão vazias: o editor sempre manda as três", () => {
    expect(validar(regraDaPipeline, pipeline).dados).toMatchObject({ etapa_ao_cobrar: null, etapa_ao_pagar: null, etapa_ao_vencer: null });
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

describe("aviso ao cliente quando o veículo fica fora da tabela", () => {
  const quem = { cliente: "  Gabriel Josué Viana ", vendedor: "Júlia", veiculo: "Chevrolet Onix 1.0" };
  const aviso = (r: Parameters<typeof foraDaTabelaParaOCliente>[0]) => foraDaTabelaParaOCliente(r, quem, reais);

  it("começa pelo primeiro nome, assina com quem atende e pede para conferir os dados", () => {
    const texto = aviso({ motivo: "nao_coberto", teto_centavos: null, cobre_desde: null });
    expect(texto.startsWith("Olá, Gabriel! Aqui é Júlia, da Pantrex.")).toBe(true);
    expect(texto).toContain("Conferi a cotação do Chevrolet Onix 1.0 e, por enquanto, não consigo fazer a proteção: esse modelo não está na nossa tabela de preços.");
    expect(texto).toContain("me conta aqui que eu refaço a cotação");
  });

  it("diz o motivo de cada caso, sem o nome interno da categoria", () => {
    expect(aviso({ motivo: "ano_nao_coberto", teto_centavos: null, cobre_desde: 2010 })).toContain("para essa marca, a nossa cobertura começa no ano 2010.");
    expect(aviso({ motivo: "sem_faixa", teto_centavos: null, cobre_desde: null })).toContain("ainda não temos preço para esse tipo de veículo.");
    expect(aviso({ motivo: "acima_do_teto", teto_centavos: 30000000, cobre_desde: null })).toContain(`o valor FIPE dele passa do limite de ${reais(30000000)} que a gente cobre.`);
  });
});
