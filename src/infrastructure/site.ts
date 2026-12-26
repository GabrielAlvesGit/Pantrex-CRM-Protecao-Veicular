import "server-only";

/** Endereço completo da proposta, para copiar e mandar pelo WhatsApp. */
export function linkDaProposta(token: string): string {
  return new URL(`/p/${token}`, process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").toString();
}

/** RF57. Um endereço da área do cliente, completo, para mandar pelo WhatsApp: o pagamento de uma cobrança */
export function linkDaArea(caminho: string): string {
  return new URL(caminho, process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").toString();
}

/**
 * RF47. O link de nova senha da área do cliente. O código vai depois do #, que o navegador não manda
 * ao servidor: nem a prévia do link no WhatsApp nem o registro de acessos chegam a vê-lo.
 */
export function linkDaNovaSenha(codigo: string): string {
  return new URL(`/conta/nova-senha#${codigo}`, process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").toString();
}

/** RF44. O endereço que o Asaas chama a cada mudança de cobrança. Null: sem https, o Asaas não chega aqui. */
export function enderecoDoAviso(): string | null {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  if (!site) return null;
  const url = new URL("/api/asaas", site);
  return url.protocol === "https:" ? url.toString() : null;
}
