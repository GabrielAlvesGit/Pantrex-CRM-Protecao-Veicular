"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import {
  mudarMeuEmail, mudarMeusDados, mudarMinhaSenha, regraDaSenhaNova, regraDoEmailNovo, regraDosMeusDados, type MudancaNosDados,
} from "@/application/conta";
import { asaas } from "@/infrastructure/asaas";
import { contarAcesso, ipDe } from "@/infrastructure/supabase/bloqueio";
import { contaDoCliente, exigirConta } from "@/infrastructure/supabase/conta";
import { validar, type Retorno } from "@/lib/formulario";

const portas = { contas: contaDoCliente, asaas };
const NAO_SALVOU = "Não deu para salvar agora. Confira a internet e tente de novo.";

/** Onde o que mudou já aparece, além da conta */
function nosPedidos(pedidos: number, oQue: "dados" | "email") {
  if (pedidos === 0) return "";
  const onde = pedidos === 1 ? "no seu pedido" : `nos seus ${pedidos} pedidos`;
  return ` ${oQue === "dados" ? "Eles já aparecem" : "Ele já aparece"} ${onde}, e o seu consultor vê a mudança no histórico.`;
}

const esperar = (segundos: number) => ({ erro: `Muitas tentativas seguidas. Espere ${Math.ceil(segundos / 60)} min e tente de novo.` });

function erroDaConta(motivo: Extract<MudancaNosDados, { situacao: "erro" }>["motivo"]): Retorno {
  switch (motivo) {
    case "senha_errada":
      return { erros: { senha_atual: "A senha atual não confere." } };
    case "muitas_tentativas":
      return { erro: "Muitas tentativas seguidas. Espere um minuto e tente de novo." };
    case "em_uso":
      return { erros: { email: "Este e-mail já tem uma conta. Use outro e-mail." } };
    case "mesma":
      return { erros: { senha: "A senha nova é igual à de hoje. Escolha outra." } };
    case "fraca":
      return { erros: { senha: "Essa senha não foi aceita. Use pelo menos 8 caracteres e misture letras e números." } };
  }
}

/** A senha de hoje errada conta por IP (como no login) e por conta; a certa é devolvida no fim */
async function limiteDaSenha(conta: string): Promise<number> {
  const ip = ipDe(await headers());
  const [porIp, porConta] = await Promise.all([contarAcesso("senhas", ip), contarAcesso("senhasDaConta", conta)]);
  return Math.max(porIp, porConta);
}
async function devolverSenha(conta: string) {
  const ip = ipDe(await headers());
  await Promise.all([contarAcesso("senhas", ip, -1), contarAcesso("senhasDaConta", conta, -1)]);
}

/**
 * RF58. O nome e o celular: valem na conta, em todos os pedidos dela e no Asaas. Pede a senha de hoje,
 * porque o celular é por onde o consultor manda o link de nova senha
 */
export async function salvarMeusDados(_: Retorno, formulario: FormData): Promise<Retorno> {
  const conta = await exigirConta();
  const { dados, erros } = validar(regraDosMeusDados, Object.fromEntries(formulario));
  if (erros) return { erros };
  const espera = Math.max(await limiteDaSenha(conta.id), await contarAcesso("dadosDaConta", conta.id));
  if (espera) return esperar(espera);
  try {
    const r = await mudarMeusDados(portas, conta, dados);
    if (r.situacao !== "erro" || r.motivo !== "senha_errada") await devolverSenha(conta.id);
    if (r.situacao === "igual") return { ok: "Nada mudou: esses já são os seus dados." };
    if (r.situacao === "erro") return erroDaConta(r.motivo);
    refresh();
    return { ok: `Dados salvos.${nosPedidos(r.pedidos, "dados")}` };
  } catch (e) {
    console.error("Dados da área do cliente:", e instanceof Error ? e.message : e);
    return { erro: NAO_SALVOU };
  }
}

/** RF58. O e-mail de acesso, que é também o dos pedidos. Pede a senha de hoje */
export async function trocarMeuEmail(_: Retorno, formulario: FormData): Promise<Retorno> {
  const conta = await exigirConta();
  const { dados, erros } = validar(regraDoEmailNovo, Object.fromEntries(formulario));
  if (erros) return { erros };
  const espera = Math.max(await limiteDaSenha(conta.id), await contarAcesso("dadosDaConta", conta.id));
  if (espera) return esperar(espera);
  try {
    const r = await mudarMeuEmail(portas, conta, dados);
    if (r.situacao !== "erro" || r.motivo !== "senha_errada") await devolverSenha(conta.id);
    if (r.situacao === "erro") return erroDaConta(r.motivo);
    if (r.situacao === "igual") return { ok: "Esse já é o seu e-mail de acesso." };
    refresh();
    return { ok: `E-mail trocado. Agora você entra com ${dados.email}.${nosPedidos(r.pedidos, "email")}` };
  } catch (e) {
    console.error("E-mail da área do cliente:", e instanceof Error ? e.message : e);
    return { erro: NAO_SALVOU };
  }
}

/** RF58. A senha da área. Pede a de hoje; depois, as outras sessões da conta fecham */
export async function trocarMinhaSenha(_: Retorno, formulario: FormData): Promise<Retorno> {
  const conta = await exigirConta();
  const { dados, erros } = validar(regraDaSenhaNova, Object.fromEntries(formulario));
  if (erros) return { erros };
  const espera = await limiteDaSenha(conta.id);
  if (espera) return esperar(espera);
  try {
    const r = await mudarMinhaSenha(portas, conta, dados);
    if (r.situacao !== "erro" || r.motivo !== "senha_errada") await devolverSenha(conta.id);
    if (r.situacao === "erro") return erroDaConta(r.motivo);
    return { ok: "Senha trocada. Se a sua conta estava aberta em outro aparelho, ela fechou lá." };
  } catch (e) {
    console.error("Senha da área do cliente:", e instanceof Error ? e.message : e);
    return { erro: "A senha não foi trocada agora. Confira a internet e tente de novo." };
  }
}
