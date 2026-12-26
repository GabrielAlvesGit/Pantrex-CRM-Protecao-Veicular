import Link from "next/link";

/** Um filtro em forma de pílula: o escolhido fica cheio. Cada um é um link, e o filtro vai no endereço. */
export function Chip({ href, atual, children }: { href: string; atual: boolean; children: string }) {
  return (
    <Link
      href={href}
      aria-current={atual ? "page" : undefined}
      className="inline-flex min-h-11 items-center rounded-full border border-linha bg-papel px-4 font-semibold text-grafite hover:border-indigo hover:text-indigo-forte aria-[current=page]:border-indigo-forte aria-[current=page]:bg-indigo-forte aria-[current=page]:text-white"
    >
      {children}
    </Link>
  );
}
