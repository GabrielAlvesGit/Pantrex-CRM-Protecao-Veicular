import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { Icone, type NomeDoIcone } from "@/components/ui/icone";
import { Toasts } from "@/components/ui/toast";

const LADOS = {
  cliente: {
    nome: "Área do cliente",
    href: "/conta/entrar",
    icone: "cliente",
    frase: "A sua proteção, os pagamentos e o seu consultor, num lugar só.",
    explica: "Use o e-mail e a senha que você criou na cotação.",
  },
  equipe: {
    nome: "Painel da equipe",
    href: "/entrar",
    icone: "usuarios",
    frase: "Do primeiro contato à proposta, na mesma conversa.",
    explica: "Use o e-mail e a senha que o administrador criou para você.",
  },
} satisfies Record<string, { nome: string; href: string; icone: NomeDoIcone; frase: string; explica: string }>;

export type LadoDaEntrada = keyof typeof LADOS;

/**
 * A tela de entrar, a mesma para o cliente e para a equipe (RF47, 26/12). As abas são links: cada lado
 * tem o seu endereço, o Entrar do cabeçalho abre direto o escolhido e o voltar do navegador funciona.
 */
export function TelaDeEntrada({ lado, children }: { lado: LadoDaEntrada; children: ReactNode }) {
  const atual = LADOS[lado];
  return (
    <main className="grid min-h-dvh max-lg:grid-rows-[auto_1fr] lg:grid-cols-[1.1fr_1fr]">
      <div className="amanhecer-faixa relative flex min-h-44 flex-col justify-between px-6 py-8 lg:amanhecer lg:px-14 lg:py-12">
        <Link href="/" aria-label="Pantrex, página inicial" className="w-fit">
          <Image src="/marca/logo-claro.svg" alt="" width={154} height={36} priority unoptimized />
        </Link>
        <p className="hidden max-w-sm font-titulo text-5xl leading-tight font-bold text-balance text-white lg:mb-[36vh] lg:block">
          {atual.frase}
        </p>
      </div>
      <div className="grid justify-items-center px-6 py-10 lg:items-center lg:py-12">
        <div className="w-full max-w-sm">
          <nav aria-label="Onde entrar" className="mb-8">
            <ul className="grid grid-cols-2 gap-1 rounded-full bg-nevoa p-1">
              {(Object.keys(LADOS) as LadoDaEntrada[]).map((chave) => (
                <li key={chave}>
                  <Link
                    href={LADOS[chave].href}
                    aria-current={chave === lado ? "page" : undefined}
                    className="suave flex min-h-11 items-center justify-center gap-2 rounded-full px-3 text-sm font-semibold text-grafite hover:text-noite aria-[current=page]:bg-papel aria-[current=page]:text-indigo-forte aria-[current=page]:shadow-sm aria-[current=page]:shadow-noite/10"
                  >
                    <Icone nome={LADOS[chave].icone} className="size-4" />
                    {LADOS[chave].nome}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <h1 className="text-3xl font-bold">Entrar</h1>
          <p className="mt-2 text-grafite">{atual.explica}</p>
          {children}
        </div>
      </div>
      <Toasts />
    </main>
  );
}
