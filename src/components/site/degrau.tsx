/**
 * O degrau da capa: uma curva em S que desce da esquerda para a direita, na cor da moldura.
 * "cima" pinta o que fica acima da curva (a faixa do menu começa nele); "baixo", o que fica abaixo
 * (o recorte dos números termina nele). A altura acompanha a faixa ou o recorte.
 */
export function Degrau({ lado }: { lado: "cima" | "baixo" }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="w-(--largura-do-degrau) shrink-0 self-stretch fill-noite"
    >
      <path d={lado === "cima" ? "M0 0C40 0 60 100 100 100V0Z" : "M0 0C40 0 60 100 100 100H0Z"} />
    </svg>
  );
}
