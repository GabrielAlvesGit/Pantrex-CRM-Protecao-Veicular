"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useSyncExternalStore, useTransition, type ChangeEvent, type FormEvent } from "react";
import { Botao } from "@/components/ui/botao";
import { Entrada } from "@/components/ui/campo";
import { Icone } from "@/components/ui/icone";
import { CAMPOS_DO_CARTAO, conferirCartao, type CampoDoCartao, type CartaoDigitado, type RespostaDoCartao } from "@/domain/cartao";
import { cpfComMascara, hojeEmSaoPaulo, reais } from "@/lib/formato";
import { AcompanharPagamento } from "./pix";

const VAZIO: CartaoDigitado = { numero: "", nome: "", validade: "", cvv: "", cpf: "", cep: "", numero_endereco: "" };

const so = (texto: string, ate: number) => texto.replace(/\D/g, "").slice(0, ate);

/** Cada campo aparece como está no cartão e no documento, enquanto a pessoa digita */
const MASCARAS: Partial<Record<CampoDoCartao, (texto: string) => string>> = {
  numero: (t) => so(t, 19).replace(/(\d{4})(?=\d)/g, "$1 "),
  validade: (t) => {
    const n = so(t, 4);
    return n.length > 2 ? `${n.slice(0, 2)}/${n.slice(2)}` : n;
  },
  cvv: (t) => so(t, 4),
  cpf: cpfComMascara,
  cep: (t) => {
    const n = so(t, 8);
    return n.length > 5 ? `${n.slice(0, 5)}-${n.slice(5)}` : n;
  },
};

/** Só no navegador, depois de a página carregar: antes disso, o botão não envia */
const nada = () => () => {};
const noNavegador = () => true;
const noServidor = () => false;

const SEM_SERVIDOR = "Não deu para falar com o servidor. Atualize a página antes de tentar de novo: se o cartão passou, o pagamento aparece aqui.";

type Feito = Extract<RespostaDoCartao, { ok: true }>["situacao"];

const FEITO: Record<Feito, [titulo: string, texto: string]> = {
  aprovado: ["Cartão aprovado", "Estamos confirmando o pagamento. Em alguns segundos, esta página mostra a confirmação."],
  em_analise: ["Pagamento em análise", "O Asaas está conferindo o pagamento, o que costuma levar poucos minutos. Assim que aprovar, esta página mostra a confirmação."],
  ja_pago: ["Pagamento já recebido", "Este pagamento já tinha sido feito. Esta página mostra a confirmação em seguida."],
};

/**
 * RF57. O cartão digitado na Pantrex, na proposta e na área do cliente. A tela confere cada campo na
 * hora; o servidor confere de novo e manda direto ao Asaas, com o valor que está no banco. Aprovado, os
 * campos se apagam e a página acompanha até o aviso do Asaas confirmar o pagamento.
 */
export function PagarNoCartao({ valor_centavos, pagar }: {
  valor_centavos: number;
  /** A ação do servidor, já presa à cobrança: daqui só sai o cartão */
  pagar: (cartao: CartaoDigitado) => Promise<RespostaDoCartao>;
}) {
  const router = useRouter();
  const base = useId();
  const [campos, setCampos] = useState<CartaoDigitado>(VAZIO);
  const [erros, setErros] = useState<Partial<Record<CampoDoCartao, string>>>({});
  const [erro, setErro] = useState("");
  const [feito, setFeito] = useState<Feito | null>(null);
  const [ocupado, iniciar] = useTransition();
  const pronto = useSyncExternalStore(nada, noNavegador, noServidor);

  const id = (nome: CampoDoCartao) => `${base}-${nome}`;
  const focarNoPrimeiro = (lista: Partial<Record<CampoDoCartao, string>>) => {
    const primeiro = CAMPOS_DO_CARTAO.find((c) => lista[c]);
    if (primeiro) document.getElementById(id(primeiro))?.focus();
  };

  // Sem name: se o formulário for enviado antes de a página carregar, nenhum campo vai junto
  const campo = (nome: CampoDoCartao) => ({
    id: id(nome),
    value: campos[nome],
    erro: erros[nome],
    disabled: ocupado,
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const valor = MASCARAS[nome]?.(e.target.value) ?? e.target.value;
      setCampos((c) => ({ ...c, [nome]: valor }));
      // Corrigiu o campo: o erro dele sai, e os dos outros ficam
      if (erros[nome])
        setErros((atuais) => {
          const resto = { ...atuais };
          delete resto[nome];
          return resto;
        });
    },
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    const lido = conferirCartao(campos, hojeEmSaoPaulo());
    if (!lido.ok) {
      setErro("");
      setErros(lido.erros);
      focarNoPrimeiro(lido.erros);
      return;
    }
    setErro("");
    setErros({});
    iniciar(async () => {
      try {
        const r = await pagar(campos);
        if (r.ok) {
          // O cartão não fica na tela depois de usado
          setCampos(VAZIO);
          setFeito(r.situacao);
          router.refresh();
          return;
        }
        setErro(r.erro);
        setErros(r.erros ?? {});
        if (r.limparCvv) setCampos((c) => ({ ...c, cvv: "" }));
        if (r.erros) focarNoPrimeiro(r.erros);
      } catch {
        setErro(SEM_SERVIDOR);
      }
    });
  }

  if (feito) {
    const [titulo, texto] = FEITO[feito];
    return (
      <div role="status" className="rounded-cartao bg-sucesso-claro px-5 py-4">
        <p className="flex items-center gap-2 font-semibold text-sucesso">
          <Icone nome="visto" /> {titulo}
        </p>
        <p className="mt-1">{texto}</p>
        <AcompanharPagamento />
      </div>
    );
  }

  return (
    <form method="post" onSubmit={enviar} noValidate aria-label="Dados do cartão" className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Entrada
          {...campo("numero")}
          rotulo="Número do cartão"
          inputMode="numeric"
          autoComplete="cc-number"
          placeholder="0000 0000 0000 0000"
          maxLength={23}
          className="sm:col-span-2"
        />
        <Entrada {...campo("nome")} rotulo="Nome impresso no cartão" autoComplete="cc-name" autoCapitalize="characters" spellCheck={false} maxLength={60} className="sm:col-span-2" />
        <Entrada {...campo("validade")} rotulo="Validade" inputMode="numeric" autoComplete="cc-exp" placeholder="MM/AA" maxLength={5} />
        <Entrada
          {...campo("cvv")}
          rotulo="Código de segurança"
          inputMode="numeric"
          autoComplete="cc-csc"
          placeholder="123"
          maxLength={4}
          ajuda="Os 3 ou 4 números do verso."
        />
        <Entrada {...campo("cpf")} rotulo="CPF do titular do cartão" inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" maxLength={14} className="sm:col-span-2" />
        <Entrada {...campo("cep")} rotulo="CEP do titular" inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" maxLength={9} />
        <Entrada {...campo("numero_endereco")} rotulo="Número do endereço" autoComplete="off" placeholder="120 ou S/N" maxLength={10} />
      </div>

      {erro && (
        <p role="alert" className="font-medium text-perigo">
          {erro}
        </p>
      )}

      <div className="space-y-3">
        <Botao type="submit" icone="cartao" ocupado={ocupado} disabled={!pronto} className="w-full sm:w-auto">
          {ocupado ? "Pagando…" : `Pagar ${reais(valor_centavos)}`}
        </Botao>
        <p className="flex gap-2 text-sm text-grafite">
          <Icone nome="senha" className="mt-0.5 size-4 shrink-0 text-indigo" />
          <span>Os dados do cartão vão direto para o Asaas, que processa o pagamento. A Pantrex não guarda o número, a validade nem o código de segurança.</span>
        </p>
      </div>
    </form>
  );
}
