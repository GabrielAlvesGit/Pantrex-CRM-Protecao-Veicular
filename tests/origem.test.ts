import { describe, expect, it } from "vitest";
import { aparelhoDe, canalDa, canalDoPedido, duracao, fonteECampanha, lerOrigem, nomeDaFonte, resumoDosCanais } from "@/domain/origem";

const SITE = { hostDoSite: "pantrex-crm.vercel.app" };
const CELULAR = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const COMPUTADOR = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

describe("a leitura da origem (RF43)", () => {
  it("lê as cinco marcações do link, com a fonte e a mídia em minúsculas", () => {
    const o = lerOrigem(
      { busca: "?utm_source=Instagram&utm_medium=CPC&utm_campaign=Natal-2026&utm_term=proteção veicular&utm_content=video-1", pagina: "/planos" },
      { ...SITE, agente: CELULAR },
    );
    expect(o).toEqual({
      canal: "anuncio", fonte: "instagram", midia: "cpc", campanha: "Natal-2026", termo: "proteção veicular", conteudo: "video-1",
      pagina: "/planos", aparelho: "celular",
    });
  });

  it("aceita a busca sem o ponto de interrogação e ignora o que não é marcação", () => {
    const o = lerOrigem({ busca: "utm_source=google&nome=Ana&cpf=123&utm_medium=organic" }, SITE);
    expect(o).toEqual({ canal: "busca", fonte: "google", midia: "organic" });
    expect(JSON.stringify(o)).not.toMatch(/Ana|123/);
  });

  it("corta o texto longo e tira caracteres de controle e invisíveis", () => {
    const longo = "a".repeat(500);
    const o = lerOrigem({ busca: `?utm_campaign=${longo}&utm_source=x%00y%E2%80%AEz&utm_term=%0A%0Ad%C3%BAvida%09grande` }, SITE);
    expect(o.campanha).toHaveLength(100);
    expect(o.fonte).toBe("x yz");
    expect(o.termo).toBe("dúvida grande");
  });

  it("guarda só de onde veio o clique do anúncio, nunca o identificador", () => {
    const o = lerOrigem({ busca: "?gclid=Cj0KCQiA-segredo-do-clique" }, SITE);
    expect(o).toEqual({ canal: "anuncio", clique: "google" });
    expect(JSON.stringify(o)).not.toContain("segredo");
    expect(lerOrigem({ busca: "?fbclid=IwAR123" }, SITE)).toEqual({ canal: "social", clique: "meta" });
  });

  it("guarda só o endereço do site de origem, sem caminho e sem www", () => {
    expect(lerOrigem({ referencia: "https://www.google.com.br/search?q=placa+ABC1D23" }, SITE)).toEqual({ canal: "busca", site: "google.com.br" });
    expect(lerOrigem({ referencia: "https://l.instagram.com/?u=https%3A%2F%2Fpantrex" }, SITE)).toEqual({ canal: "social", site: "l.instagram.com" });
    expect(lerOrigem({ referencia: "android-app://com.google.android.gm/" }, SITE)).toEqual({ canal: "email", site: "com.google.android.gm" });
  });

  it("andar dentro do próprio site não é origem", () => {
    expect(lerOrigem({ referencia: "https://pantrex-crm.vercel.app/planos", pagina: "/" }, SITE)).toEqual({ canal: "direto", pagina: "/" });
    expect(lerOrigem({ referencia: "https://www.pantrex-crm.vercel.app/" }, SITE)).toEqual({ canal: "direto" });
  });

  it("recusa referência e página que não são endereços de verdade", () => {
    for (const referencia of ["javascript:alert(1)", "data:text/html,oi", "não é url", "https://", "ftp://arquivos.com.br/x"]) {
      expect(lerOrigem({ referencia }, SITE)).toEqual({ canal: "direto" });
    }
    for (const pagina of ["planos", "//outro-site.com/x", "https://outro.com/", ""]) {
      expect(lerOrigem({ pagina }, SITE)).toEqual({ canal: "direto" });
    }
    expect(lerOrigem({ pagina: "/f/cotacao?nome=Ana#topo" }, SITE)).toEqual({ canal: "direto", pagina: "/f/cotacao" });
  });

  it("não quebra com o que não é texto", () => {
    expect(lerOrigem({ busca: 42, referencia: { a: 1 }, pagina: null } as never, SITE)).toEqual({ canal: "direto" });
    expect(lerOrigem({}, { ...SITE, agente: COMPUTADOR })).toEqual({ canal: "direto", aparelho: "computador" });
  });
});

describe("o canal (RF43)", () => {
  it("quem pagou pelo clique vem antes de onde ele apareceu", () => {
    expect(canalDa({ fonte: "instagram", midia: "paid_social" })).toBe("anuncio");
    expect(canalDa({ fonte: "google", midia: "cpc" })).toBe("anuncio");
    expect(canalDa({ site: "instagram.com", clique: "tiktok" })).toBe("anuncio");
    expect(canalDa({ fonte: "facebook", clique: "meta" })).toBe("social");
  });

  it("e-mail, WhatsApp, redes sociais e busca, pela marcação ou pelo site", () => {
    expect(canalDa({ midia: "email", fonte: "rd" })).toBe("email");
    expect(canalDa({ site: "mail.google.com" })).toBe("email");
    expect(canalDa({ fonte: "whatsapp" })).toBe("whatsapp");
    expect(canalDa({ site: "wa.me" })).toBe("whatsapp");
    expect(canalDa({ site: "m.facebook.com" })).toBe("social");
    expect(canalDa({ site: "t.co" })).toBe("social");
    expect(canalDa({ midia: "social", fonte: "parceiro" })).toBe("social");
    expect(canalDa({ site: "google.com" })).toBe("busca");
    expect(canalDa({ site: "duckduckgo.com" })).toBe("busca");
    expect(canalDa({ fonte: "bing" })).toBe("busca");
  });

  it("um site que não conhecemos é Outros sites; uma marcação sem site, Outras origens", () => {
    expect(canalDa({ site: "blogdocarro.com.br" })).toBe("sites");
    expect(canalDa({ site: "parceiro.com.br", fonte: "parceiro" })).toBe("sites");
    expect(canalDa({ fonte: "parceiro", midia: "referral" })).toBe("sites");
    expect(canalDa({ fonte: "panfleto", campanha: "feira-dezembro" })).toBe("outras");
    expect(canalDa({})).toBe("direto");
  });

  it("um nome parecido não engana: o domínio precisa bater", () => {
    expect(canalDa({ site: "notinstagram.com" })).toBe("sites");
    expect(canalDa({ site: "google.com.evil.io" })).toBe("sites");
    expect(canalDa({ site: "x.com.br" })).toBe("sites");
  });
});

describe("o aparelho (RF43)", () => {
  it("celular, tablet e computador pelo navegador", () => {
    expect(aparelhoDe(CELULAR)).toBe("celular");
    expect(aparelhoDe("Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36")).toBe("celular");
    expect(aparelhoDe("Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 Chrome/131.0 Safari/537.36")).toBe("tablet");
    expect(aparelhoDe("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe("tablet");
    expect(aparelhoDe(COMPUTADOR)).toBe("computador");
    expect(aparelhoDe(null)).toBeUndefined();
  });
});

describe("a origem na negociação (RF43)", () => {
  it("cadastro no painel, sem registro e o canal da conversa", () => {
    expect(canalDoPedido({ formulario_id: null, origem: null })).toBe("painel");
    expect(canalDoPedido({ formulario_id: "f", origem: null })).toBe("sem_registro");
    expect(canalDoPedido({ formulario_id: "f", origem: { conversa_em: "2026-12-24T12:00:00Z" } })).toBe("sem_registro");
    expect(canalDoPedido({ formulario_id: "f", origem: { canal: "constructor" as never } })).toBe("sem_registro");
    expect(canalDoPedido({ formulario_id: "f", origem: { canal: "busca" } })).toBe("busca");
  });

  it("nomes e frases para a tela", () => {
    expect(nomeDaFonte("instagram")).toBe("Instagram");
    expect(nomeDaFonte("panfleto")).toBe("panfleto");
    expect(fonteECampanha({ fonte: "instagram", campanha: "natal" })).toBe("Instagram, campanha natal");
    expect(fonteECampanha({ campanha: "natal" })).toBe("Campanha natal");
    expect(fonteECampanha({ fonte: "panfleto", campanha: "feira" })).toBe("Panfleto, campanha feira");
    expect(fonteECampanha({})).toBeNull();
  });

  it("quanto tempo levou da conversa ao pedido", () => {
    const de = "2026-12-24T12:00:00Z";
    expect(duracao(de, "2026-12-24T12:00:45Z")).toBe("45 s");
    expect(duracao(de, "2026-12-24T12:01:20Z")).toBe("1 min 20 s");
    expect(duracao(de, "2026-12-24T12:05:00Z")).toBe("5 min");
    expect(duracao(de, "2026-12-24T15:05:00Z")).toBe("3 h 5 min");
    expect(duracao(de, "2026-12-24T14:00:00Z")).toBe("2 h");
    expect(duracao(de, "2026-12-26T13:00:00Z")).toBe("2 dias");
    expect(duracao(de, "2026-12-24T11:00:00Z")).toBeNull();
    expect(duracao("não é data", de)).toBeNull();
  });

  it("não corta um emoji ao meio no limite do campo, que o banco recusaria", () => {
    const o = lerOrigem({ busca: `?utm_campaign=${"a".repeat(99)}😀&utm_source=${"b".repeat(59)}😀&utm_term=${"c".repeat(98)}😀` }, SITE);
    expect(o.campanha).toBe("a".repeat(99));
    expect(o.fonte).toBe("b".repeat(59));
    expect(o.termo).toBe(`${"c".repeat(98)}😀`);
  });

  it("a origem mais longa possível cabe no limite de 2.000 bytes do banco", () => {
    // € ocupa 3 bytes: é o pior caso por letra. O banco guarda com espaço depois de ":" e de ","
    const o = lerOrigem(
      {
        busca: `?utm_source=${"€".repeat(80)}&utm_medium=${"€".repeat(80)}&utm_campaign=${"€".repeat(150)}&utm_term=${"€".repeat(150)}&utm_content=${"€".repeat(150)}&msclkid=x`,
        referencia: `https://${"a".repeat(60)}.${"b".repeat(55)}.com/`,
        pagina: `/${"c".repeat(299)}`,
      },
      { ...SITE, agente: COMPUTADOR },
    );
    expect(Object.keys(o)).toHaveLength(10);
    const naNegociacao = { ...o, conversa_em: "2026-12-25T01:12:28.123456+00:00" };
    const bytes = new TextEncoder().encode(JSON.stringify(naNegociacao)).length + 2 * Object.keys(naNegociacao).length;
    expect(bytes).toBeLessThanOrEqual(2000);
  });

  it("a frase dos canais conta só as conversas com origem anotada", () => {
    // Sem registro é o maior, mas não lidera: veio antes de a origem ser anotada
    expect(
      resumoDosCanais([
        { canal: "sem_registro", abriram: 12, enviaram: 4 },
        { canal: "whatsapp", abriram: 3, enviaram: 2 },
        { canal: "social", abriram: 1, enviaram: 0 },
      ]),
    ).toBe("Canal com mais conversas: WhatsApp, 3 de 4 com origem anotada, e 2 viraram pedido.");
    expect(resumoDosCanais([{ canal: "social", abriram: 5, enviaram: 0 }, { canal: "busca", abriram: 2, enviaram: 2 }])).toBe(
      "Canal com mais conversas: Redes sociais, 5 de 7, e nenhuma virou pedido.",
    );
    expect(resumoDosCanais([{ canal: "anuncio", abriram: 3, enviaram: 1 }])).toBe("Canal com mais conversas: Anúncio, 3 de 3, e uma virou pedido.");
    expect(resumoDosCanais([{ canal: "anuncio", abriram: 3, enviaram: 3 }])).toBe("Canal com mais conversas: Anúncio, 3 de 3, e todas viraram pedido.");
    expect(resumoDosCanais([{ canal: "direto", abriram: 1, enviaram: 1 }])).toBe("Canal com mais conversas: Direto, 1 de 1, e ela virou pedido.");
  });

  it("a frase dos canais avisa o empate e o período sem origem anotada", () => {
    expect(
      resumoDosCanais([
        { canal: "whatsapp", abriram: 1, enviaram: 1 },
        { canal: "anuncio", abriram: 1, enviaram: 0 },
        { canal: "sem_registro", abriram: 9, enviaram: 2 },
      ]),
    ).toBe("Empate entre Anúncio e WhatsApp: 1 conversa cada, de 2 com origem anotada.");
    expect(
      resumoDosCanais([
        { canal: "busca", abriram: 2, enviaram: 0 },
        { canal: "email", abriram: 2, enviaram: 1 },
        { canal: "sites", abriram: 2, enviaram: 2 },
      ]),
    ).toBe("Empate entre Busca, E-mail e Outros sites: 2 conversas cada, de 6.");
    expect(resumoDosCanais([{ canal: "sem_registro", abriram: 4, enviaram: 1 }])).toBe(
      "As conversas deste período chegaram antes de o sistema anotar a origem.",
    );
    expect(resumoDosCanais([])).toBe("As conversas deste período chegaram antes de o sistema anotar a origem.");
  });
});
