import type { TipoDeVeiculo } from "@/domain/tipos";

/** Como a API da FIPE chama cada tipo de veículo */
export const CAMINHO_DO_TIPO: Record<TipoDeVeiculo, string> = { carro: "cars", moto: "motorcycles", caminhao: "trucks" };
