/** A sessão só é lida no servidor: nenhum script da página precisa alcançar o cookie. */
export const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" } as const;

/**
 * RF47. A sessão da área do cliente, noutro cookie. O nome não começa com "sb-": o proxy.ts usa
 * esse começo para saber se havia sessão do painel.
 */
export const COOKIE_DA_CONTA = "pantrex-conta";
export const cookieOptionsDaConta = { ...cookieOptions, name: COOKIE_DA_CONTA } as const;
