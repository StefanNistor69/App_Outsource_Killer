import React, { createContext, useContext, useState } from "react";
import type { P, Route } from "./road";
interface Goal extends P { name: string; address?: string }
interface Trip { goal: Goal | null; route: Route | null; from: P | null; setGoal(g: Goal | null): void; setRoute(r: Route | null, from: P | null): void }
const Ctx = createContext<Trip>(null as any);
export const useTrip = () => useContext(Ctx);
export function TripProvider({ children }: { children: React.ReactNode }) {
  const [goal, setGoal] = useState<Goal | null>(null), [r, set] = useState<{ route: Route | null; from: P | null }>({ route: null, from: null });
  return <Ctx.Provider value={{ goal, ...r, setGoal: (g) => { setGoal(g); set({ route: null, from: null }); }, setRoute: (route, from) => set({ route, from }) }}>{children}</Ctx.Provider>;
}
