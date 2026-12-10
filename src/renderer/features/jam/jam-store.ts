import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface JamStore {
    // Ajouts des invités (numéro n) déjà mis en file : un redémarrage ne les remet pas
    handled: number[];
    markHandled: (ns: number[]) => void;
    start: (token: string) => void;
    stop: () => void;
    token: null | string;
}

export const useJamStore = create<JamStore>()(
    persist(
        (set) => ({
            handled: [],
            markHandled: (ns) => set((s) => ({ handled: [...s.handled, ...ns] })),
            // L'API renvoie le jam déjà ouvert du compte : on garde alors ce qui a été traité
            start: (token) => set((s) => (s.token === token ? s : { handled: [], token })),
            stop: () => set({ handled: [], token: null }),
            token: null,
        }),
        { name: 'store_jam' },
    ),
);
