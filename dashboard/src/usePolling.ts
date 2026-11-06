import { useEffect, useRef, useState } from 'react';

export interface PollState<T> {
  data: T | null;
  error: string | null;
  /** Moment (ms) de la dernière réponse réussie. */
  updatedAt: number | null;
  loading: boolean;
}

/**
 * Appelle `fetcher` immédiatement puis toutes les `intervalMs`.
 * Un appel ne démarre jamais tant que le précédent n'est pas terminé.
 * En cas d'erreur, `data` garde la dernière réponse reçue et `error` est rempli :
 * l'interface doit alors l'afficher comme périmée, pas comme du temps réel.
 */
export function usePolling<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  intervalMs: number,
  deps: unknown[] = [],
): PollState<T> {
  const [state, setState] = useState<PollState<T>>({
    data: null, error: null, updatedAt: null, loading: true,
  });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    setState((s) => ({ ...s, loading: true }));

    const tick = async () => {
      try {
        const data = await fetcherRef.current(controller.signal);
        setState({ data, error: null, updatedAt: Date.now(), loading: false });
      } catch (e) {
        if (controller.signal.aborted) return;
        const message = e instanceof Error ? e.message : String(e);
        setState((s) => ({ ...s, error: message, loading: false }));
      }
      if (!controller.signal.aborted) timer = setTimeout(tick, intervalMs);
    };
    tick();

    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, ...deps]);

  return state;
}

/** Horloge qui se met à jour toutes les secondes (pour « il y a N s »). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
