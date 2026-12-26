import { describe, expect, it } from "vitest";
import { regraDaNegociacao } from "@/application/negociacao";

/** O formulário do painel, como chega à ação: tudo em texto, sem o veículo */
const FORMULARIO = {
  id: "",
  pipeline_id: "",
  etapa_id: "",
  cliente_nome: "Ana Souza",
  cliente_celular: "(11) 98888-7777",
  cliente_email: "ana@cliente.example",
  placa: "",
  tipo: "carro",
  marca: "",
  modelo: "",
  ano_modelo: "",
  valor_fipe_centavos: "",
  uf: "",
};

describe("o cadastro da negociação no painel (RF03 e RF51)", () => {
  it("pede o e-mail do cliente, que é o login dele na área do cliente", () => {
    expect(regraDaNegociacao.parse(FORMULARIO).cliente_email).toBe("ana@cliente.example");
    const vazio = regraDaNegociacao.safeParse({ ...FORMULARIO, cliente_email: "   " });
    expect(vazio.error?.issues.map((i) => [i.path.join("."), i.message])).toEqual([
      ["cliente_email", "Digite o e-mail do cliente: é o login dele na área do cliente."],
    ]);
    const torto = regraDaNegociacao.safeParse({ ...FORMULARIO, cliente_email: "ana@" });
    expect(torto.error?.issues.map((i) => i.message)).toEqual(["Confira o e-mail: falta alguma parte."]);
  });

  it("placa, ano e veículo continuam opcionais no primeiro contato", () => {
    const lido = regraDaNegociacao.parse(FORMULARIO);
    expect(lido).toMatchObject({ placa: null, ano_modelo: null, tipo: null, marca: null, modelo: null, valor_fipe_centavos: null, uf: null });
  });
});
