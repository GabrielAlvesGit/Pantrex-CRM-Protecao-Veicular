"use client";

import { useTransition } from "react";
import { BotaoDeIcone } from "@/components/ui/botao";
import { fazer } from "@/components/ui/toast";
import { mover } from "./acoes";

export function Ordem({ id, nome, primeira, ultima }: { id: string; nome: string; primeira: boolean; ultima: boolean }) {
  const [movendo, iniciar] = useTransition();
  const levar = (paraCima: boolean) => iniciar(async () => void (await fazer(() => mover(id, paraCima))));
  return (
    <>
      <BotaoDeIcone icone="subir" rotulo={`Subir ${nome}`} disabled={primeira || movendo} onClick={() => levar(true)} />
      <BotaoDeIcone icone="descer" rotulo={`Descer ${nome}`} disabled={ultima || movendo} onClick={() => levar(false)} />
    </>
  );
}
