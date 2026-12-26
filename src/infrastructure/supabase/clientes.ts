import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { cookieOptions, cookieOptionsDaConta } from "./cookies";

function ambiente(nome: string, valor: string | undefined): string {
  if (!valor) throw new Error(`Falta a variável ${nome}`);
  return valor;
}

const url = () => ambiente("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);

/** Age em nome de quem está logado no painel: as políticas do banco valem. É o cliente padrão. */
export const clienteDaSessao = () => clienteComCookie(cookieOptions);

/**
 * RF47. Age em nome do cliente logado na área do cliente, com a sessão num cookie só dele. A sessão
 * do painel fica onde está: quem testa os dois no mesmo navegador não sai de nenhum.
 */
export const clienteDaConta = () => clienteComCookie(cookieOptionsDaConta);

async function clienteComCookie(opcoes: typeof cookieOptions | typeof cookieOptionsDaConta) {
  const loja = await cookies();
  const chave = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return createServerClient(url(), ambiente("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", chave), {
    cookieOptions: opcoes,
    cookies: {
      getAll: () => loja.getAll(),
      setAll: (novos) => {
        try {
          for (const { name, value, options } of novos) loja.set(name, value, options);
        } catch {
          // Em Server Component não dá para gravar cookie: o proxy.ts já renova a sessão
        }
      },
    },
  });
}

/**
 * RF58. Sem cookie e sem guardar a sessão: confere a senha de hoje do cliente sem trocar a sessão do
 * navegador. A sessão que nasce aqui é fechada logo depois, ou passa a ser a do navegador.
 */
export function clienteSemSessao() {
  const chave = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return createClient(url(), ambiente("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", chave), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Passa por cima das políticas. Só para gravar cotação, ler a proposta pelo link e criar usuário. */
export function clienteSecreto() {
  return createClient(url(), ambiente("SUPABASE_SECRET_KEY", process.env.SUPABASE_SECRET_KEY), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
