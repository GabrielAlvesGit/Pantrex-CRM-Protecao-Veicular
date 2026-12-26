import { SITUACOES, type SituacaoDoAtendimento } from "@/domain/atendimento";

const TOM: Record<SituacaoDoAtendimento, string> = {
  em_analise: "bg-ceu-claro text-indigo-fundo",
  resolvido: "bg-sucesso-claro text-sucesso",
  concluido: "bg-nevoa text-grafite",
};

export function SeloDaSituacao({ situacao }: { situacao: SituacaoDoAtendimento }) {
  return <span className={`inline-flex rounded-full px-3 py-1 text-sm font-semibold whitespace-nowrap ${TOM[situacao]}`}>{SITUACOES[situacao]}</span>;
}

/** Na tela da equipe: o cliente escreveu por último e o atendimento está em análise */
export function SeloDeEspera() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-sol px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-noite">
      <span aria-hidden="true" className="size-2 rounded-full bg-noite" />
      Espera resposta
    </span>
  );
}

/** Quantas respostas novas: o aviso no pedido e na lista */
export function SeloDeNovidade({ quantas }: { quantas: number }) {
  if (quantas < 1) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-sol px-2.5 py-0.5 text-sm font-semibold text-noite">
      <span aria-hidden="true" className="size-2 rounded-full bg-noite" />
      {quantas === 1 ? "Resposta nova" : `${quantas} respostas novas`}
    </span>
  );
}
