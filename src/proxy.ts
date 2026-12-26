import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { destinoDaArea } from "@/domain/conta";
import { contarAcesso, ipDe } from "@/infrastructure/supabase/bloqueio";
import { COOKIE_DA_CONTA, cookieOptions, cookieOptionsDaConta } from "@/infrastructure/supabase/cookies";

/** As páginas da área do cliente que abrem sem estar logado */
const ABERTAS_DA_CONTA = new Set(["/conta/entrar", "/conta/nova-senha"]);

/**
 * Barra quem faz pedidos demais e renova a sessão: a da equipe no painel e a do cliente na área do
 * cliente e na conversa. Quem não entrou vai para o login certo.
 * É só a primeira porta: cada página e cada ação confere a sessão de novo, e o banco confere uma terceira vez.
 */
export async function proxy(pedido: NextRequest) {
  const caminho = pedido.nextUrl.pathname;
  const naConta = caminho === "/conta" || caminho.startsWith("/conta/");
  const [bloqueio, resposta] = await Promise.all([
    contarAcesso("pedidos", ipDe(pedido.headers)),
    caminho.startsWith("/painel") ? daEquipe(pedido) : naConta || caminho.startsWith("/f/") ? doCliente(pedido, naConta && !ABERTAS_DA_CONTA.has(caminho)) : NextResponse.next(),
  ]);
  if (bloqueio === 0) return resposta;
  return new NextResponse(`Muitos acessos seguidos vindos da sua rede. Tente de novo em ${Math.ceil(bloqueio / 60)} min.`, {
    status: 429,
    headers: { "Retry-After": String(bloqueio), "Content-Type": "text/plain; charset=utf-8" },
  });
}

/**
 * Lê a sessão do cookie e, se o acesso venceu, grava o renovado na resposta. Uma página não consegue
 * gravar cookie: sem isto, cada página renovaria de novo com a mesma chave, que só vale uma vez.
 */
async function renovar(pedido: NextRequest, opcoes: typeof cookieOptions | typeof cookieOptionsDaConta) {
  let resposta = NextResponse.next({ request: pedido });
  const banco = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookieOptions: opcoes,
    cookies: {
      getAll: () => pedido.cookies.getAll(),
      setAll: (novos) => {
        for (const { name, value } of novos) pedido.cookies.set(name, value);
        resposta = NextResponse.next({ request: pedido });
        for (const { name, value, options } of novos) resposta.cookies.set(name, value, options);
      },
    },
  });
  const { data } = await banco.auth.getUser();
  return { logado: data.user !== null, resposta };
}

async function daEquipe(pedido: NextRequest) {
  const tinhaSessao = pedido.cookies.getAll().some((c) => c.name.startsWith("sb-"));
  const { logado, resposta } = await renovar(pedido, cookieOptions);
  // Numa Server Action, quem redireciona é o exigirSessao: redirecionar aqui repetiria o envio na tela de login
  if (logado || pedido.method === "POST") return resposta;

  const destino = pedido.nextUrl.clone();
  destino.pathname = "/entrar";
  destino.search = "";
  destino.searchParams.set("volta", pedido.nextUrl.pathname + pedido.nextUrl.search);
  // O cookie vencido fica até o próximo login: se uma busca em segundo plano o apagasse, o motivo se perderia
  if (tinhaSessao) destino.searchParams.set("motivo", "sessao");
  return NextResponse.redirect(destino);
}

/** RF47. Na conversa, só renova quem já tem conta; na área do cliente, quem não entrou vai para a porta dela */
async function doCliente(pedido: NextRequest, fechada: boolean) {
  const temConta = pedido.cookies.getAll().some((c) => c.name.startsWith(COOKIE_DA_CONTA));
  const { logado, resposta } = temConta ? await renovar(pedido, cookieOptionsDaConta) : { logado: false, resposta: NextResponse.next() };
  if (logado || !fechada || pedido.method === "POST") return resposta;

  // O link que o consultor mandou (a conversa, o pagamento) volta depois do login. Só os da própria área
  const voltar = destinoDaArea(pedido.nextUrl.pathname + pedido.nextUrl.search);
  const destino = pedido.nextUrl.clone();
  destino.pathname = "/conta/entrar";
  destino.search = "";
  if (voltar) destino.searchParams.set("para", voltar);
  return NextResponse.redirect(destino);
}

export const config = { matcher: ["/painel/:path*", "/entrar", "/p/:path*", "/f/:path*", "/conta/:path*", "/api/:path*"] };
