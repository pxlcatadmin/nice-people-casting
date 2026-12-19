"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { InitialCasting } from "./initialCasting";

const InitialCastingContext = createContext<InitialCasting | null>(null);

/** Hands the casting read on the server to the form (null: the form loads it itself). */
export function InitialCastingProvider({ casting, children }: { casting: InitialCasting | null; children: ReactNode }) {
  return <InitialCastingContext.Provider value={casting}>{children}</InitialCastingContext.Provider>;
}

export function useInitialCasting() {
  return useContext(InitialCastingContext);
}
