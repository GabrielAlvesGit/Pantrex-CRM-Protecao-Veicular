const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** 24999 → "R$ 249,99" */
export const reais = (centavos: number) => moeda.format(centavos / 100);

/** 24999 → "249,99", para dentro de um campo */
export const valorParaCampo = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Entende "R$ 77.829,00", "77829", "77.829" e "77829.5". Devolve centavos, ou null se não for um valor. */
export function lerReais(texto: string): number | null {
  const t = texto.replace(/R\$|\s/g, "");
  let inteiros: string;
  let decimais = "";
  if (/^[\d.]*\d,\d{0,2}$/.test(t)) {
    [inteiros = "", decimais = ""] = t.replaceAll(".", "").split(",") as [string, string];
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    inteiros = t.replaceAll(".", "");
  } else if (/^\d+(\.\d{1,2})?$/.test(t)) {
    [inteiros = "", decimais = ""] = t.split(".") as [string, string];
  } else {
    return null;
  }
  const centavos = Number(inteiros + decimais.padEnd(2, "0"));
  return Number.isSafeInteger(centavos) ? centavos : null;
}

/** "2026-12-21" → "21/12/2026" */
export const dataBr = (data: string) => data.slice(0, 10).split("-").reverse().join("/");

const fuso = { timeZone: "America/Sao_Paulo" } as const;

export const dataHoraBr = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { ...fuso, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** A hora de um instante em São Paulo, como 14:05 */
export const horaBr = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { ...fuso, hour: "2-digit", minute: "2-digit" });

/** O dia de hoje em São Paulo, como AAAA-MM-DD, seja qual for o fuso do servidor. */
export const hojeEmSaoPaulo = (agora = new Date()) => new Intl.DateTimeFormat("en-CA", fuso).format(agora);

/** Quando foi, no calendário de São Paulo: "hoje às 14:05", "24/12 às 09:30" ou, de outro ano, "30/12/2025 às 18:00" */
export function quandoBr(iso: string, hoje = hojeEmSaoPaulo()): string {
  const dia = hojeEmSaoPaulo(new Date(iso));
  if (dia === hoje) return `hoje às ${horaBr(iso)}`;
  return `${dia.slice(0, 4) === hoje.slice(0, 4) ? dataBr(dia).slice(0, 5) : dataBr(dia)} às ${horaBr(iso)}`;
}

/** O mesmo, no meio da frase: "escreveu hoje às 14:05", "escreveu em 24/12 às 09:30" */
export function quandoNaFrase(iso: string, hoje = hojeEmSaoPaulo()): string {
  const quando = quandoBr(iso, hoje);
  return quando.startsWith("hoje") ? quando : `em ${quando}`;
}

/** O primeiro instante do mês em São Paulo, para filtrar no banco. */
export const inicioDoMes = (hoje: string) => `${hoje.slice(0, 7)}-01T00:00:00-03:00`;

export const numeroDaCotacao = (numero: number) => String(numero).padStart(6, "0");

/** "1 saiu", "2 saíram": a palavra certa para a quantidade */
export const plural = (n: number, singular: string, varios: string) => (n === 1 ? singular : varios);

/** "Vendas, Reunião e Inadimplência" */
export const juntarNomes = (nomes: string[]) => (nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : (nomes[0] ?? ""));

/** Só os números do celular, sem o 55 do país */
export function limparCelular(texto: string): string {
  const n = texto.replace(/\D/g, "");
  return n.length > 11 && n.startsWith("55") ? n.slice(2) : n;
}

export function celularBr(numeros: string): string {
  const m = /^(\d{2})(\d{4,5})(\d{4})$/.exec(numeros);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : numeros;
}

/** 123.456.789-01, enquanto a pessoa digita */
export function cpfComMascara(texto: string): string {
  const n = texto.replace(/\D/g, "").slice(0, 11);
  const inicio = [n.slice(0, 3), n.slice(3, 6), n.slice(6, 9)].filter(Boolean).join(".");
  return n.length > 9 ? `${inicio}-${n.slice(9)}` : inicio;
}

export const limparPlaca = (texto: string) => texto.toUpperCase().replace(/[^A-Z0-9]/g, "");

export const linkDoWhatsapp = (celular: string, mensagem?: string) =>
  `https://wa.me/55${celular}${mensagem ? `?text=${encodeURIComponent(mensagem)}` : ""}`;

export const ESTADOS: Record<string, string> = {
  AC: "Acre", AL: "Alagoas", AM: "Amazonas", AP: "Amapá", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal",
  ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MG: "Minas Gerais", MS: "Mato Grosso do Sul", MT: "Mato Grosso",
  PA: "Pará", PB: "Paraíba", PE: "Pernambuco", PI: "Piauí", PR: "Paraná", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte",
  RO: "Rondônia", RR: "Roraima", RS: "Rio Grande do Sul", SC: "Santa Catarina", SE: "Sergipe", SP: "São Paulo", TO: "Tocantins",
};

/** "Carro reserva +30" → "carro_reserva_30", para o id de um cadastro novo */
export const criarId = (nome: string) =>
  nome.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);

/** O JSON comum troca NaN por null, e um valor mal digitado passaria por campo em branco. Aqui ele vai como texto, e o servidor recusa. */
export const emJson = (valor: unknown) => JSON.stringify(valor, (_, v) => (Number.isNaN(v) ? "inválido" : v));
