import { z } from "zod";
import { MOTIVOS, TAMANHOS, type Motivo } from "@/domain/atendimento";

/** Conta como o banco conta (char_length): um emoji é um caractere, e não dois */
const tamanho = (texto: string) => [...texto].length;

/** Tira os espaços das pontas e confere o tamanho. O banco confere de novo. */
function texto([min, max]: readonly [number, number], curto: string, longo: string) {
  return z
    .string(curto)
    .max(max * 4, longo)
    .transform((t) => t.trim())
    .refine((t) => tamanho(t) >= min, curto)
    .refine((t) => tamanho(t) <= max, longo);
}

export const regraDaMensagem = texto(TAMANHOS.mensagem, "Escreva a mensagem.", "A mensagem passa de 2.000 caracteres. Divida em duas.");
export const regraDoTitulo = texto(TAMANHOS.titulo, "Dê um título curto, como \"Boleto de janeiro\".", "O título passa de 80 caracteres.");
export const regraDoResumo = texto(TAMANHOS.resumo, "Escreva em uma frase o que foi feito, com pelo menos 10 letras.", "O resumo passa de 500 caracteres.");

const motivos = Object.keys(MOTIVOS) as [Motivo, ...Motivo[]];

/** RF46. Abrir um atendimento: o motivo, o título e a primeira mensagem */
export const regraDeAbrir = z.object({
  motivo: z.enum(motivos, "Escolha o motivo."),
  titulo: regraDoTitulo,
  texto: regraDaMensagem,
});

/** RF46. Concluir pede o resumo; resolver e reabrir, não */
export const regraDaMudanca = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("resolver") }),
  z.object({ acao: z.literal("reabrir") }),
  z.object({ acao: z.literal("concluir"), resumo: regraDoResumo }),
]);
