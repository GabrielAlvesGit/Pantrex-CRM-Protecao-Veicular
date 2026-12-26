import { Fragment } from "react";

/**
 * A Urbanist, fonte dos títulos, desenha º e ª como letras comuns: "Atendimento nº 1" sai "no 1".
 * Num título, os dois sinais saem na fonte do texto, como o "Nº" do cartão da cotação, e o número fica
 * na mesma linha do "nº".
 */
export function ComOrdinais({ children }: { children: string }) {
  const partes = children.replace(/([ºª]) (?=\d)/g, "$1\u00a0").split(/([ºª])/);
  if (partes.length === 1) return children;
  return partes.map((parte, i) =>
    parte === "º" || parte === "ª" ? (
      <span key={i} className="font-texto">
        {parte}
      </span>
    ) : (
      <Fragment key={i}>{parte}</Fragment>
    ),
  );
}
