import { z } from "zod";
import { TIPOS_DE_ETAPA, type TipoDeEtapa } from "@/domain/negociacao";
import { ESTADOS, limparCelular } from "@/lib/formato";

const texto = z.string().trim();
const uuidOuNulo = z.preprocess((v) => (v === "" || v === undefined ? null : v), z.uuid().nullable());

/** O ":" separa a etapa do motivo da perda no histórico ("Perdida: achou caro") */
const nomeCurto = (falta: string) =>
  texto.min(2, falta).max(40, "Use até 40 letras.").refine((n) => !n.includes(":"), "Escreva sem dois-pontos.");

const TIPOS = Object.keys(TIPOS_DE_ETAPA) as [TipoDeEtapa, ...TipoDeEtapa[]];

/**
 * RF30 e RF32. A tela manda a pipeline inteira: as etapas na ordem do funil, para onde vão as
 * negociações das etapas apagadas e as etapas do movimento automático.
 */
export const regraDaPipeline = z
  .object({
    id: uuidOuNulo,
    nome: nomeCurto("Dê um nome à pipeline, como Vendas ou Reunião."),
    arquivada: z.boolean(),
    etapas: z
      .array(z.object({ id: z.uuid(), nome: nomeCurto("Dê um nome à etapa."), tipo: z.enum(TIPOS, "Escolha o tipo da etapa.") }))
      .min(1, "Crie pelo menos uma etapa.")
      .max(12, "Use até 12 etapas: mais que isso não cabe no funil."),
    destinos: z.record(z.uuid(), z.uuid()),
    etapa_ao_cotar: uuidOuNulo,
    etapa_ao_enviar: uuidOuNulo,
  })
  .superRefine((p, ctx) => {
    const problema = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    if (!p.etapas.some((e) => e.tipo === "aberta")) problema(["etapas"], "Deixe pelo menos uma etapa aberta: é nela que as negociações começam.");
    const vistos = new Map<string, number>();
    p.etapas.forEach((e, i) => {
      const chave = e.nome.toLocaleLowerCase("pt-BR");
      if (vistos.has(chave)) problema(["etapas", i, "nome"], "Já existe uma etapa com esse nome.");
      vistos.set(chave, i);
    });
    for (const marco of ["etapa_ao_cotar", "etapa_ao_enviar"] as const) {
      const alvo = p[marco];
      if (alvo === null) continue;
      const etapa = p.etapas.find((e) => e.id === alvo);
      if (!etapa) problema([marco], "Essa etapa não está mais na lista.");
      else if (etapa.tipo === "perdida") problema([marco], "O movimento automático não leva para uma etapa perdida.");
    }
  });

export type DadosDaPipeline = z.infer<typeof regraDaPipeline>;

/** RF34. Quem recebe: um vendedor, o rodízio de uma base ou o rodízio na equipe toda. */
export const regraDoFormulario = z
  .object({
    id: uuidOuNulo,
    nome: texto.min(2, "Dê um nome para você reconhecer o formulário.").max(60, "Use até 60 letras."),
    endereco: texto
      .toLowerCase()
      .min(3, "O endereço precisa de pelo menos 3 letras.")
      .max(40, "Use até 40 letras.")
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use só letras sem acento, números e hífen, como cotacao-site."),
    titulo: texto.min(2, "Escreva o título que o cliente vai ler.").max(80, "Use até 80 letras."),
    texto: texto.max(400, "Use até 400 letras."),
    etapa_id: z.uuid("Escolha onde o pedido cai."),
    recebe: z.enum(["equipe", "base", "vendedor"], "Escolha quem recebe os pedidos."),
    base_id: texto,
    vendedor_id: texto,
    pede_veiculo: z.boolean(),
    ativo: z.boolean(),
  })
  .superRefine((f, ctx) => {
    if (f.recebe === "base" && !f.base_id) ctx.addIssue({ code: "custom", path: ["base_id"], message: "Escolha a base." });
    if (f.recebe === "vendedor" && !z.uuid().safeParse(f.vendedor_id).success)
      ctx.addIssue({ code: "custom", path: ["vendedor_id"], message: "Escolha o vendedor." });
  })
  .transform(({ recebe, base_id, vendedor_id, ...resto }) => ({
    ...resto,
    base_id: recebe === "base" ? base_id : null,
    vendedor_id: recebe === "vendedor" ? vendedor_id : null,
  }));

export type DadosDoFormulario = z.infer<typeof regraDoFormulario>;

/** RF35. O que o cliente manda pelo formulário público. O veículo vem à parte, conferido na FIPE pelo servidor. */
export const regraDoPedido = z.object({
  nome: texto.min(2, "Digite o seu nome.").max(120, "Use até 120 letras."),
  celular: texto.transform(limparCelular).refine((n) => /^[1-9]{2}(9\d{8}|[2-9]\d{7})$/.test(n), "Digite o celular com DDD, como (11) 91234-5678."),
  email: texto.max(160, "Use até 160 letras.").transform((v) => v || null).pipe(z.email("Confira o e-mail: falta alguma parte.").nullable()),
  uf: texto.refine((uf) => uf in ESTADOS, "Escolha o estado."),
  consentimento: z.literal("sim", "Marque o de acordo para o consultor poder falar com você."),
});

/** Os códigos que a FIPE deu ao que o cliente escolheu: o servidor busca o veículo de novo com eles */
export const regraDoVeiculoDaFipe = z.object({
  tipo: z.enum(["carro", "moto", "caminhao"]),
  marca: z.string().regex(/^\d{1,6}$/),
  modelo: z.string().regex(/^\d{1,7}$/),
  ano: z.string().regex(/^\d{4,5}-\d$/),
});
