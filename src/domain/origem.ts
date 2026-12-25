/**
 * RF43. De onde veio cada pedido: as marcações do link (UTM), o site de onde a pessoa chegou, a
 * página de entrada, o aparelho e o canal. O navegador só manda o que anotou; tudo é lido e
 * classificado aqui, no servidor, e só os campos conhecidos são guardados.
 */

import { limparTexto } from "@/domain/conversa";

export const CANAIS = {
  anuncio: "Anúncio",
  social: "Redes sociais",
  busca: "Busca",
  whatsapp: "WhatsApp",
  email: "E-mail",
  sites: "Outros sites",
  outras: "Outras origens",
  direto: "Direto",
} as const;
export type Canal = keyof typeof CANAIS;

/** A negociação também pode ter sido cadastrada no painel, ou ter chegado antes do registro da origem */
export const CANAIS_DO_PEDIDO = { ...CANAIS, painel: "Cadastro no painel", sem_registro: "Sem registro" } as const;
export type CanalDoPedido = keyof typeof CANAIS_DO_PEDIDO;

export const APARELHOS = { celular: "Celular", tablet: "Tablet", computador: "Computador" } as const;
export type Aparelho = keyof typeof APARELHOS;

/** O anúncio marca o clique com um identificador; guardamos só de onde ele é, nunca o identificador */
export const CLIQUES = { google: "Google Ads", meta: "Meta (Facebook e Instagram)", microsoft: "Microsoft Ads", tiktok: "TikTok Ads" } as const;
export type Clique = keyof typeof CLIQUES;

export interface Origem {
  canal: Canal;
  /** utm_source */
  fonte?: string;
  /** utm_medium */
  midia?: string;
  /** utm_campaign */
  campanha?: string;
  /** utm_term */
  termo?: string;
  /** utm_content */
  conteudo?: string;
  /** O site de onde a pessoa veio, só o endereço, sem caminho */
  site?: string;
  /** A primeira página do site que ela abriu */
  pagina?: string;
  clique?: Clique;
  aparelho?: Aparelho;
}

/** O que o navegador anotou na primeira página: o "?..." do endereço, o site anterior e o caminho */
export interface OrigemAnotada {
  busca?: string;
  referencia?: string;
  pagina?: string;
}

const MARCACOES = { utm_source: "fonte", utm_medium: "midia", utm_campaign: "campanha", utm_term: "termo", utm_content: "conteudo" } as const;
const TAMANHO = { fonte: 60, midia: 60, campanha: 100, termo: 100, conteudo: 100 } as const;
const IDS_DE_CLIQUE: Record<string, Clique> = { gclid: "google", gbraid: "google", wbraid: "google", fbclid: "meta", msclkid: "microsoft", ttclid: "tiktok" };

/**
 * A mesma limpeza das respostas da conversa, cortada no tamanho do campo. O corte pode partir um
 * emoji ao meio, e meio caractere o banco recusa: ele sai junto.
 */
function texto(valor: string | null | undefined, maximo: number): string | undefined {
  return (valor && limparTexto(valor).slice(0, maximo).replace(/\p{Cs}/gu, "").trim()) || undefined;
}

/** O endereço do site de origem, sem "www."; aceita também o app de Android que abriu o link */
function siteDe(referencia: string | undefined, hostDoSite: string): string | undefined {
  if (!referencia) return undefined;
  let url: URL;
  try {
    url = new URL(referencia);
  } catch {
    return undefined;
  }
  if (!["http:", "https:", "android-app:"].includes(url.protocol)) return undefined;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || host.length > 120) return undefined;
  // Andar dentro do próprio site não é origem
  if (host === hostDoSite.toLowerCase().replace(/^www\./, "").replace(/:\d+$/, "")) return undefined;
  return host;
}

function paginaDe(pagina: string | undefined): string | undefined {
  if (!pagina?.startsWith("/") || pagina.startsWith("//")) return undefined;
  try {
    return texto(new URL(pagina, "https://pantrex.invalid").pathname, 120);
  } catch {
    return undefined;
  }
}

export function aparelhoDe(agente: string | null | undefined): Aparelho | undefined {
  if (!agente) return undefined;
  if (/iPad|Tablet|PlayBook|Silk|Kindle/i.test(agente) || (/Android/i.test(agente) && !/Mobile/i.test(agente))) return "tablet";
  if (/Mobi|iPhone|iPod|Android|Windows Phone/i.test(agente)) return "celular";
  return "computador";
}

const PAGAS = new Set(["cpc", "ppc", "cpm", "cpv", "paid", "pago", "paga", "ads", "ad", "anuncio", "anúncio", "anuncios", "paidsocial", "paid_social", "paid-social", "display", "banner", "remarketing", "retargeting"]);
const MIDIAS_DE_EMAIL = new Set(["email", "e-mail", "newsletter"]);
const MIDIAS_SOCIAIS = new Set(["social", "social-media", "social_media", "rede-social", "redes-sociais", "redes_sociais", "organic_social", "organic-social"]);
const MIDIAS_DE_BUSCA = new Set(["organic", "organico", "orgânico", "seo"]);
const MIDIAS_DE_INDICACAO = new Set(["referral", "indicacao", "indicação", "parceiro", "parceria"]);

const FONTES_SOCIAIS = new Set(["facebook", "fb", "instagram", "ig", "meta", "tiktok", "youtube", "yt", "linkedin", "twitter", "x", "pinterest", "kwai", "threads", "snapchat", "reddit"]);
const FONTES_DE_BUSCA = new Set(["google", "bing", "duckduckgo", "yahoo", "yandex", "ecosia", "brave", "baidu"]);
const FONTES_DE_WHATSAPP = new Set(["whatsapp", "wpp", "zap", "wa"]);
const FONTES_DE_EMAIL = new Set(["email", "e-mail", "newsletter", "gmail", "outlook"]);

const SITES_SOCIAIS = [
  "facebook.com", "fb.com", "instagram.com", "tiktok.com", "youtube.com", "youtu.be", "linkedin.com", "lnkd.in", "twitter.com", "x.com", "t.co",
  "pinterest.com", "kwai.com", "threads.net", "snapchat.com", "reddit.com",
  "com.instagram.android", "com.facebook.katana", "com.facebook.orca", "com.zhiliaoapp.musically", "com.ss.android.ugc.trill",
  "com.google.android.youtube", "com.linkedin.android", "com.twitter.android", "com.kwai.video",
];
const SITES_DE_WHATSAPP = ["whatsapp.com", "whatsapp.net", "wa.me", "com.whatsapp", "com.whatsapp.w4b"];
const SITES_DE_EMAIL = ["mail.google.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "mail.yahoo.com", "com.google.android.gm", "com.microsoft.office.outlook"];
const SITES_DE_BUSCA = ["bing.com", "duckduckgo.com", "search.yahoo.com", "ecosia.org", "search.brave.com", "baidu.com", "com.google.android.googlequicksearchbox"];

/** O site é o domínio ou um endereço dentro dele: l.instagram.com é instagram.com */
const ehDe = (site: string | undefined, dominios: readonly string[]) => !!site && dominios.some((d) => site === d || site.endsWith(`.${d}`));
const ehBusca = (site: string | undefined) => !!site && (ehDe(site, SITES_DE_BUSCA) || /(^|\.)(google|yandex)\.[a-z]{2,3}(\.[a-z]{2})?$/.test(site));

/** O canal, da regra mais forte para a mais fraca: quem pagou pelo clique vem antes de onde ele apareceu */
export function canalDa(o: Omit<Origem, "canal">): Canal {
  const midia = o.midia ?? "";
  const fonte = o.fonte ?? "";
  if (PAGAS.has(midia) || o.clique === "google" || o.clique === "microsoft" || o.clique === "tiktok") return "anuncio";
  if (MIDIAS_DE_EMAIL.has(midia) || FONTES_DE_EMAIL.has(fonte) || ehDe(o.site, SITES_DE_EMAIL)) return "email";
  if (FONTES_DE_WHATSAPP.has(fonte) || midia === "whatsapp" || ehDe(o.site, SITES_DE_WHATSAPP)) return "whatsapp";
  if (MIDIAS_SOCIAIS.has(midia) || FONTES_SOCIAIS.has(fonte) || ehDe(o.site, SITES_SOCIAIS) || o.clique === "meta") return "social";
  if (MIDIAS_DE_BUSCA.has(midia) || FONTES_DE_BUSCA.has(fonte) || ehBusca(o.site)) return "busca";
  // O site de onde veio é a prova mais concreta; sem ele, a marcação de um panfleto ou QR code
  if (o.site || MIDIAS_DE_INDICACAO.has(midia)) return "sites";
  if (o.fonte || o.midia || o.campanha) return "outras";
  return "direto";
}

/**
 * Lê a anotação do navegador. Nada aqui confia no que chegou: um campo estranho é ignorado, um
 * texto longo é cortado, e a conversa começa mesmo sem origem nenhuma.
 */
export function lerOrigem(anotada: OrigemAnotada, contexto: { hostDoSite: string; agente?: string | null }): Origem {
  const campos: Omit<Origem, "canal"> = {};
  const busca = typeof anotada.busca === "string" ? anotada.busca.slice(0, 2000) : "";
  const parametros = new URLSearchParams(busca.startsWith("?") ? busca.slice(1) : busca);
  for (const [chave, campo] of Object.entries(MARCACOES)) {
    const valor = texto(parametros.get(chave), TAMANHO[campo]);
    if (!valor) continue;
    // A fonte e a mídia agrupam os pedidos: "Instagram" e "instagram" são a mesma
    campos[campo] = campo === "fonte" || campo === "midia" ? valor.toLocaleLowerCase("pt-BR") : valor;
  }
  for (const [id, clique] of Object.entries(IDS_DE_CLIQUE)) {
    if (parametros.get(id)) {
      campos.clique = clique;
      break;
    }
  }
  const site = siteDe(typeof anotada.referencia === "string" ? anotada.referencia.slice(0, 2000) : undefined, contexto.hostDoSite);
  if (site) campos.site = site;
  const pagina = paginaDe(typeof anotada.pagina === "string" ? anotada.pagina.slice(0, 300) : undefined);
  if (pagina) campos.pagina = pagina;
  const aparelho = aparelhoDe(contexto.agente);
  if (aparelho) campos.aparelho = aparelho;
  return { canal: canalDa(campos), ...campos };
}

/** Quantas conversas o canal trouxe no período e quantas viraram pedido */
export interface ConversasDoCanal {
  canal: Canal | "sem_registro";
  abriram: number;
  enviaram: number;
}

/** O mesmo, por fonte e campanha dentro do canal */
export interface ConversasDaCampanha {
  canal: Canal;
  fonte: string | null;
  campanha: string | null;
  abriram: number;
  enviaram: number;
}

const LISTA = new Intl.ListFormat("pt-BR", { type: "conjunction" });

/**
 * A frase acima do gráfico de canais. Conta só as conversas com origem anotada: "Sem registro" (o
 * que chegou antes de 25/12) não entra na conta, para não fazer um canal parecer maior do que é.
 */
export function resumoDosCanais(canais: ConversasDoCanal[]): string {
  const anotados = canais.filter((c) => c.canal !== "sem_registro" && c.abriram > 0);
  if (!anotados.length) return "As conversas deste período chegaram antes de o sistema anotar a origem.";
  const total = anotados.reduce((soma, c) => soma + c.abriram, 0);
  const maior = Math.max(...anotados.map((c) => c.abriram));
  const deQuantas = `de ${total}${canais.some((c) => c.canal === "sem_registro" && c.abriram > 0) ? " com origem anotada" : ""}`;
  const primeiros = anotados.filter((c) => c.abriram === maior);
  if (primeiros.length > 1) {
    const nomes = primeiros.map((c) => CANAIS_DO_PEDIDO[c.canal]).sort((a, b) => a.localeCompare(b, "pt-BR"));
    return `Empate entre ${LISTA.format(nomes)}: ${maior} ${maior === 1 ? "conversa" : "conversas"} cada, ${deQuantas}.`;
  }
  const { canal, enviaram } = primeiros[0]!;
  const pedidos =
    enviaram === 0 ? "nenhuma virou pedido"
    : enviaram === maior ? (maior === 1 ? "ela virou pedido" : "todas viraram pedido")
    : enviaram === 1 ? "uma virou pedido"
    : `${enviaram} viraram pedido`;
  return `Canal com mais conversas: ${CANAIS_DO_PEDIDO[canal]}, ${maior} ${deQuantas}, e ${pedidos}.`;
}

/** A origem como a negociação guarda: a da conversa e a hora em que ela começou */
export type OrigemDoPedido = Partial<Origem> & { conversa_em?: string };

const NOMES_DE_FONTE: Record<string, string> = {
  facebook: "Facebook", fb: "Facebook", instagram: "Instagram", ig: "Instagram", meta: "Meta", tiktok: "TikTok", youtube: "YouTube", yt: "YouTube",
  linkedin: "LinkedIn", twitter: "X (Twitter)", x: "X (Twitter)", pinterest: "Pinterest", kwai: "Kwai", threads: "Threads", google: "Google",
  bing: "Bing", whatsapp: "WhatsApp", wpp: "WhatsApp", zap: "WhatsApp", email: "E-mail", "e-mail": "E-mail", newsletter: "Newsletter",
};

/** "instagram" vira "Instagram"; uma fonte que não conhecemos fica como veio */
export const nomeDaFonte = (fonte: string) => NOMES_DE_FONTE[fonte] ?? fonte;

/** O canal do pedido: o da conversa, "Cadastro no painel" ou "Sem registro" para o que veio antes */
export function canalDoPedido(n: { formulario_id: string | null; origem: OrigemDoPedido | null }): CanalDoPedido {
  if (!n.formulario_id) return "painel";
  const canal = n.origem?.canal;
  return canal && Object.hasOwn(CANAIS, canal) ? canal : "sem_registro";
}

/** Fonte e campanha numa frase curta, com maiúscula no começo: "Instagram, campanha natal", "Campanha natal" */
export function fonteECampanha(o: { fonte?: string | null; campanha?: string | null }): string | null {
  const frase = [o.fonte && nomeDaFonte(o.fonte), o.campanha && `campanha ${o.campanha}`].filter(Boolean).join(", ");
  return frase ? frase.charAt(0).toLocaleUpperCase("pt-BR") + frase.slice(1) : null;
}

/** Quanto tempo entre abrir a conversa e o pedido entrar: "1 min 20 s", "3 h 5 min" */
export function duracao(de: string, ate: string): string | null {
  const segundos = Math.round((Date.parse(ate) - Date.parse(de)) / 1000);
  if (!Number.isFinite(segundos) || segundos < 0) return null;
  if (segundos < 60) return `${segundos} s`;
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) return segundos % 60 ? `${minutos} min ${segundos % 60} s` : `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return minutos % 60 ? `${horas} h ${minutos % 60} min` : `${horas} h`;
  const dias = Math.floor(horas / 24);
  return `${dias} ${dias === 1 ? "dia" : "dias"}`;
}
