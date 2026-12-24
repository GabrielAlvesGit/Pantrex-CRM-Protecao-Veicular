import { caminhoFipeValido, consultarFipe } from "@/infrastructure/fipe";
import { contarAcesso, ipDe } from "@/infrastructure/supabase/bloqueio";
import { obterSessao } from "@/infrastructure/supabase/sessao";

/**
 * A API da FIPE tem limite de uso. Quem entrou usa à vontade; sem login (o formulário público, RF35),
 * cada IP tem uma cota. A resposta fica guardada por um dia, então a mesma busca não sai de novo.
 */
export async function GET(pedido: Request, { params }: RouteContext<"/api/fipe/[...caminho]">) {
  if (!(await obterSessao())) {
    const espera = await contarAcesso("fipe", ipDe(pedido.headers));
    if (espera > 0) return Response.json({ erro: "Muitas buscas seguidas. Espere alguns minutos." }, { status: 429 });
  }
  const caminho = (await params).caminho.join("/");
  if (!caminhoFipeValido(caminho)) return Response.json({ erro: "Consulta inválida." }, { status: 400 });
  const resposta = await consultarFipe(caminho);
  return resposta
    ? Response.json(resposta)
    : Response.json({ erro: "A tabela FIPE não respondeu. Digite os dados à mão." }, { status: 502 });
}
