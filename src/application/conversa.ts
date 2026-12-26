import { z } from "zod";
import { lerCelular, lerEmail, lerNome, type Leitura } from "@/domain/conversa";
import { ESTADOS } from "@/lib/formato";

/** Passa o texto pela leitura do domínio: o mesmo que a tela confere, o servidor confere de novo. */
const lido = (ler: (texto: string) => Leitura) =>
  z.string().max(400).transform((texto, ctx) => {
    const r = ler(texto);
    if ("erro" in r) {
      ctx.addIssue({ code: "custom", message: r.erro });
      return z.NEVER;
    }
    return r.valor;
  });

const conversa = z.uuid();

/**
 * RF42. Cada resposta marca até onde a conversa chegou. Só o nome e o celular são guardados, e o
 * banco só aceita os dois depois do de acordo. O resto das respostas vai só no envio. A senha
 * (RF47) só marca a etapa: ela nunca passa por aqui.
 */
export const regraDaResposta = z.discriminatedUnion("pergunta", [
  z.object({ conversa, pergunta: z.literal("nome"), nome: lido(lerNome) }),
  z.object({ conversa, pergunta: z.literal("celular"), celular: lido(lerCelular) }),
  z.object({ conversa, pergunta: z.literal("uf"), sem_veiculo: z.boolean() }),
  z.object({ conversa, pergunta: z.enum(["acordo", "email", "senha", "tipo", "marca", "modelo", "ano"]) }),
]);

export type Resposta = z.infer<typeof regraDaResposta>;

/** RF41. O pedido no fim da conversa. O veículo vem à parte, conferido na FIPE pelo servidor. */
export const regraDoEnvio = z.object({
  conversa,
  nome: lido(lerNome),
  celular: lido(lerCelular),
  // Obrigatório desde 26/12: é o login da área do cliente
  email: lido(lerEmail).pipe(z.email("Confira o e-mail: falta alguma parte, como o @ ou o .com.")),
  // Object.hasOwn: "constructor" também está "em" qualquer objeto
  uf: z.string().refine((uf) => Object.hasOwn(ESTADOS, uf), "Escolha o estado."),
});

export type Envio = z.infer<typeof regraDoEnvio>;
