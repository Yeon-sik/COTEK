import { createContext, useContext } from "react";

export const SomaAccess = createContext<{ login?: string; open(): void } | null>(null);
export const useSoma = () => useContext(SomaAccess);
