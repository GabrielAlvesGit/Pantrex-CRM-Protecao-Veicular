"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icone } from "@/components/ui/icone";

/**
 * RF57. O pagamento caiu com a página aberta: ela mostra que deu certo e leva a pessoa para a área do
 * cliente, onde ficam o comprovante e as mensalidades. Só a mudança vista nesta aba leva: quem abre de
 * novo o link de algo já pago fica onde está. Fica sempre no mesmo lugar da página, para lembrar como
 * ela abriu enquanto a página se atualiza sozinha.
 */
export function SeguirDepoisDePagar({ pago, destino, texto }: {
  pago: boolean;
  /** Para onde ir quando o pagamento cair. Null: a página fica, como para quem é da equipe */
  destino: string | null;
  texto: string;
}) {
  const router = useRouter();
  const [pagoAoAbrir] = useState(pago);
  const [demorou, setDemorou] = useState(false);
  const seguir = pago && !pagoAoAbrir && destino !== null;

  useEffect(() => {
    if (!seguir || !destino) return;
    router.replace(destino);
    // Se a área demorar a abrir, o link fica à mão
    const vez = setTimeout(() => setDemorou(true), 8000);
    return () => clearTimeout(vez);
  }, [seguir, destino, router]);

  if (!seguir || !destino) return null;
  return (
    <div role="status" className="fixed inset-0 z-50 grid place-items-center bg-noite/50 p-6 backdrop-blur-sm print:hidden">
      <div className="w-full max-w-sm rounded-cartao bg-papel px-6 py-8 text-center shadow-2xl shadow-noite/20">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-sucesso-claro text-sucesso">
          <Icone nome="visto" className="size-7" />
        </span>
        <p className="mt-4 font-titulo text-2xl font-bold">Pagamento confirmado</p>
        <p className="mt-1 text-grafite">{texto}</p>
        <span aria-hidden="true" className="mx-auto mt-6 block size-6 animate-spin rounded-full border-2 border-indigo border-t-transparent" />
        {demorou && (
          <Link href={destino} replace className="mt-4 inline-flex min-h-11 items-center font-semibold text-indigo-forte underline underline-offset-4">
            Abrir a área do cliente
          </Link>
        )}
      </div>
    </div>
  );
}
