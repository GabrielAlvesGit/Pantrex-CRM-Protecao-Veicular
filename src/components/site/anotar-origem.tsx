"use client";

import { useEffect } from "react";
import type { OrigemAnotada } from "@/domain/origem";

/**
 * RF43. Anota, só nesta aba, de onde a pessoa chegou ao site: o "?..." do link, o site anterior e a
 * primeira página. Nada sai do navegador até a pessoa começar a conversa, e o servidor lê tudo de novo.
 */
const CHAVE = "pantrex-origem";
const MARCADO = /[?&](utm_(source|medium|campaign|term|content)|gclid|gbraid|wbraid|fbclid|msclkid|ttclid)=/i;

// O Next troca de página sem recarregar, e o document.referrer continua o da primeira: anotar só uma
// vez por carga, senão a página de dentro do site viraria a de entrada, com o site de antes
let anotadaNestaCarga = false;

function daPagina(): OrigemAnotada {
  let referencia = "";
  try {
    if (document.referrer && new URL(document.referrer).host !== location.host) referencia = document.referrer;
  } catch {
    // Referência que não é endereço: fica sem
  }
  return {
    busca: MARCADO.test(location.search) ? location.search.slice(0, 2000) : "",
    referencia: referencia.slice(0, 2000),
    pagina: location.pathname.slice(0, 300),
  };
}

/** Um link marcado ou a chegada de outro site substitui a anotação; andar pelo site, não */
function anotarOrigem() {
  if (anotadaNestaCarga) return;
  anotadaNestaCarga = true;
  try {
    const agora = daPagina();
    if (sessionStorage.getItem(CHAVE) && !agora.busca && !agora.referencia) return;
    sessionStorage.setItem(CHAVE, JSON.stringify(agora));
  } catch {
    // Navegador sem armazenamento: a conversa usa a própria página
  }
}

/** O que vai junto quando a conversa começa */
export function origemAnotada(): OrigemAnotada {
  anotarOrigem();
  try {
    const guardada: unknown = JSON.parse(sessionStorage.getItem(CHAVE) ?? "null");
    if (typeof guardada === "object" && guardada !== null) return guardada as OrigemAnotada;
  } catch {
    // Anotação ilegível ou sem armazenamento
  }
  return daPagina();
}

/** Fica no layout do site: a primeira página da visita é anotada assim que abre */
export function AnotarOrigem() {
  useEffect(anotarOrigem, []);
  return null;
}
