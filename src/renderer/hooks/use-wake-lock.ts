import { useEffect } from 'react';

// Garde l'écran allumé tant que `enabled`. Le système libère le verrou dès que l'app passe en
// arrière-plan : il faut le redemander au retour.
export const useWakeLock = (enabled: boolean) => {
    useEffect(() => {
        if (!enabled || !('wakeLock' in navigator)) return undefined;

        let lock: null | WakeLockSentinel = null;
        let cancelled = false;

        const request = async () => {
            if (document.visibilityState !== 'visible') return;
            try {
                const acquired = await navigator.wakeLock.request('screen');
                if (cancelled) void acquired.release();
                else lock = acquired;
            } catch {
                /* refusé (batterie faible) : l'écran s'éteindra normalement */
            }
        };

        void request();
        document.addEventListener('visibilitychange', request);

        return () => {
            cancelled = true;
            document.removeEventListener('visibilitychange', request);
            void lock?.release();
        };
    }, [enabled]);
};
