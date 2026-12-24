"use server";

import { headers } from "next/headers";
import { regraDoPedido, regraDoVeiculoDaFipe } from "@/application/pipelines";
import { caminhoFipeValido, consultarFipe } from "@/infrastructure/fipe";
import { contarAcesso, ipDe } from "@/infrastructure/supabase/bloqueio";
import { ErroDoBanco, lerFormularioPublico, receberFormulario, type PedidoRecebido } from "@/infrastructure/supabase/repositorios";
import { CAMINHO_DO_TIPO } from "@/lib/fipe";
import { validar, type Retorno } from "@/lib/formulario";

export interface RetornoDoPedido extends Retorno {
  pronto?: PedidoRecebido & { cliente: string };
}

const FORA_DO_AR = "Este formulário não está recebendo pedidos agora. Fale com a gente pelos outros canais do site.";
const texto = (f: FormData, campo: string) => String(f.get(campo) ?? "");

/**
 * RF35. O cliente não entra no sistema: tudo é conferido aqui, e o banco só aceita o pedido vindo
 * do servidor. O valor do veículo nunca vem da tela: o servidor busca de novo na FIPE pelos códigos.
 */
export async function enviar(endereco: string, _: Retorno, f: FormData): Promise<RetornoDoPedido> {
  // Isca: o campo fica escondido de quem usa, e só um robô preenche
  if (texto(f, "site")) return { erro: "Não deu para enviar. Tente de novo." };

  const { dados, erros } = validar(regraDoPedido, {
    nome: texto(f, "nome"), celular: texto(f, "celular"), email: texto(f, "email"), uf: texto(f, "uf"), consentimento: texto(f, "consentimento"),
  });
  if (erros) return { erros };

  const espera = await contarAcesso("formularios", ipDe(await headers()));
  if (espera > 0) return { erro: `Recebemos muitos pedidos seguidos da sua rede. Tente de novo em ${Math.ceil(espera / 60)} min.` };

  try {
    const formulario = await lerFormularioPublico(endereco);
    if (!formulario) return { erro: FORA_DO_AR };

    // Sem o veículo (ou com a FIPE fora do ar), o pedido entra assim mesmo, e o consultor completa
    let veiculo = {};
    const codigos = regraDoVeiculoDaFipe.safeParse({ tipo: texto(f, "tipo"), marca: texto(f, "fipe_marca"), modelo: texto(f, "fipe_modelo"), ano: texto(f, "fipe_ano") });
    if (formulario.pede_veiculo && codigos.success) {
      const { tipo, marca, modelo, ano } = codigos.data;
      const caminho = `${CAMINHO_DO_TIPO[tipo]}/brands/${marca}/models/${modelo}/years/${ano}`;
      const achado = caminhoFipeValido(caminho) ? await consultarFipe(caminho) : null;
      if (achado && !Array.isArray(achado))
        veiculo = { tipo, marca: achado.marca, modelo: achado.modelo, ano_modelo: achado.ano_modelo, valor_fipe_centavos: achado.valor_centavos };
    }

    const recebido = await receberFormulario({
      endereco, cliente_nome: dados.nome, cliente_celular: dados.celular, cliente_email: dados.email, uf: dados.uf, ...veiculo,
    });
    return { pronto: { ...recebido, cliente: dados.nome.split(/\s+/)[0]! } };
  } catch (e) {
    if (e instanceof ErroDoBanco && e.codigo === "P0002") return { erro: FORA_DO_AR };
    console.error(e);
    return { erro: "Não deu para enviar agora. O que você preencheu continua aqui: tente de novo." };
  }
}
