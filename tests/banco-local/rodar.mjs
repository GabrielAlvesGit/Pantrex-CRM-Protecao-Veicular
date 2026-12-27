// Os testes do banco: cada arquivo monta um Postgres na memória (PGlite) com todas as migrations em
// ordem e confere as funções, as travas e as permissões (RLS) como o Supabase faria. Não fala com o
// banco publicado: não precisa de chave nem de internet. Uso: npm run teste:banco
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TESTES = [
  ["pix.mjs", "o Pix e a pipeline de inadimplência (RF44 e RF45)"],
  ["conta.mjs", "a conta do cliente e a conversa do site (RF47)"],
  ["cartao.mjs", "o cartão, o cancelamento e a troca de plano (RF48 a RF50)"],
  ["reembolso-e-contestacao.mjs", "a reserva da venda, o reembolso em 7 dias e a contestação do cartão"],
  ["valor-diferente-e-vencida.mjs", "a mensalidade com outro valor e a vencida na troca de plano"],
  ["veiculo.mjs", "o cliente corrige o veículo pela área dele"],
  ["atendimentos.mjs", "os atendimentos entre o cliente e o consultor (RF46 e RF53)"],
  ["proposta-e-diferenca.mjs", "a área do cliente pela proposta e a diferença acertada (RF51 e RF52)"],
  ["rodizio.mjs", "a fila do rodízio que o administrador vê (RF55)"],
  ["trava-do-cartao.mjs", "uma tentativa de cada vez no cartão digitado na Pantrex (RF57)"],
  ["meus-dados.mjs", "o cliente muda os próprios dados, e eles chegam aos pedidos e ao histórico (RF58)"],
  ["dados-ficticios.mjs", "os pedidos de teste com dados reais passam a ter dados fictícios, sem apagar nada (RQ05)"],
];

let comFalha = 0;
let conferencias = 0;
for (const [arquivo, assunto] of TESTES) {
  const inicio = Date.now();
  const r = spawnSync(process.execPath, [fileURLToPath(new URL(arquivo, import.meta.url))], { encoding: "utf8" });
  const linhas = (r.stdout ?? "").split("\n");
  const certas = linhas.filter((l) => l.startsWith("ok ")).length;
  const falhas = linhas.filter((l) => l.startsWith("FALHOU"));
  conferencias += certas + falhas.length;
  const passou = r.status === 0 && falhas.length === 0;
  if (!passou) comFalha++;
  const tempo = ((Date.now() - inicio) / 1000).toFixed(1);
  console.log(`${passou ? "ok    " : "FALHOU"} ${arquivo}: ${assunto} (${certas} de ${certas + falhas.length}, ${tempo} s)`);
  if (!passou) {
    for (const l of falhas) console.log(`       ${l}`);
    // Uma migration que não aplica para o arquivo antes da primeira conferência
    const erro = (r.stderr ?? "").trim().split("\n").slice(-6);
    if (erro[0]) console.log(erro.map((l) => `       ${l}`).join("\n"));
  }
}

console.log(comFalha ? `\n${comFalha} arquivo(s) com falha` : `\n${conferencias} conferências, todas certas`);
process.exit(comFalha ? 1 : 0);
