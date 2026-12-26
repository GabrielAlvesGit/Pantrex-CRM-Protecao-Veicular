import { z } from "zod";
import { ESTADOS, lerReais, limparCelular, limparPlaca } from "@/lib/formato";

const texto = z.string().trim();
const vazioViraNulo = (v: string) => v || null;
/** O modelo do ano que vem já é vendido neste ano */
const anoMaximo = () => new Date().getFullYear() + 1;

const uuidOuNulo = texto.transform(vazioViraNulo).pipe(z.uuid().nullable());
/** A pipeline e a etapa só estão no formulário da criação: na edição, nem chegam */
const uuidSoNaCriacao = texto.optional().transform((v) => v || null).pipe(z.uuid().nullable());

/**
 * RF03 e RF33. Placa e ano são opcionais: no primeiro contato, o vendedor pode ainda não ter. O veículo
 * também: sem ele, a negociação existe, mas só cota depois de completar. Se vier, vem inteiro.
 * O e-mail é obrigatório (RF51, 26/12): é o login do cliente, e só com ele anotado a proposta cria a
 * área do cliente, onde ele paga e conversa com o consultor.
 */
export const regraDaNegociacao = z
  .object({
    id: uuidOuNulo,
    // Só na criação: depois, a etapa muda pelo "Mover"
    pipeline_id: uuidSoNaCriacao,
    etapa_id: uuidSoNaCriacao,
    cliente_nome: texto.min(2, "Digite o nome do cliente.").max(120, "Use até 120 letras."),
    cliente_celular: texto.transform(limparCelular).refine((n) => /^[1-9]{2}(9\d{8}|[2-9]\d{7})$/.test(n), "Digite o celular com DDD, como (11) 91234-5678."),
    cliente_email: texto.min(1, "Digite o e-mail do cliente: é o login dele na área do cliente.").pipe(z.email("Confira o e-mail: falta alguma parte.")),
    placa: texto
      .transform(limparPlaca)
      .refine((p) => p === "" || /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(p), "A placa tem 7 caracteres, como ABC1D23 ou ABC-1234.")
      .transform(vazioViraNulo),
    tipo: z.enum(["carro", "moto", "caminhao"], "Escolha o tipo do veículo."),
    marca: texto.max(80),
    modelo: texto.max(160),
    ano_modelo: texto
      .refine((a) => a === "" || /^\d{4}$/.test(a), "Digite o ano com 4 números.")
      .refine((a) => !/^\d{4}$/.test(a) || (Number(a) >= 1900 && Number(a) <= anoMaximo()), {
        error: () => `Digite um ano entre 1900 e ${anoMaximo()}.`,
      })
      .transform((a) => (a ? Number(a) : null)),
    valor_fipe_centavos: texto.transform((v) => (v ? lerReais(v) : null)),
    uf: texto.refine((uf) => uf === "" || uf in ESTADOS, "Escolha o estado onde o cliente está.").transform(vazioViraNulo),
  })
  .superRefine((n, ctx) => {
    if (!n.marca && !n.modelo && !n.valor_fipe_centavos) return;
    const falta = (campo: string, mensagem: string) => ctx.addIssue({ code: "custom", path: [campo], message: mensagem });
    if (!n.marca) falta("marca", "Escolha a marca.");
    if (!n.modelo) falta("modelo", "Escolha o modelo.");
    if (!n.valor_fipe_centavos) falta("valor_fipe_centavos", "Informe o valor FIPE, como 77.829,00.");
  })
  .transform(({ tipo, marca, modelo, valor_fipe_centavos, ...resto }) => {
    const veiculo = Boolean(marca && modelo && valor_fipe_centavos);
    return {
      ...resto,
      tipo: veiculo ? tipo : null,
      marca: veiculo ? marca : null,
      modelo: veiculo ? modelo : null,
      valor_fipe_centavos: veiculo ? valor_fipe_centavos : null,
    };
  });

export type DadosDaNegociacao = z.infer<typeof regraDaNegociacao>;

export const regraDoMovimento = z.object({
  negociacao: z.uuid(),
  para: z.uuid("Escolha a etapa."),
  motivo: texto.max(300, "Use até 300 letras.").optional(),
});

// Tudo isso fica guardado no retrato da cotação: sem limite, caberia qualquer coisa nele
const id = z.string().max(80);
const poucos = (planos: object) => Object.keys(planos).length <= 50;

/** O que a tela de cotação manda. O preço não está aqui: ele é sempre calculado no servidor. */
export const regraDosAjustes = z.object({
  data: id,
  base: id,
  plano: id.nullable(),
  adicionais: z.record(id, z.array(id).max(50)).refine(poucos),
  adesoes: z.record(id, z.number().int().min(0).max(100_000_00)).refine(poucos),
  cupom_pct: z.number().nullable(),
});

/**
 * RF56. O que a montagem do plano pela área do cliente manda: só o plano e os adicionais. A data, a
 * base, o cupom e a adesão vêm da proposta, no servidor; qualquer outro campo que chegar é descartado.
 */
export const regraDaEscolha = z.object({
  plano: id.nullable(),
  adicionais: z.record(id, z.array(id).max(50)).refine(poucos),
});
