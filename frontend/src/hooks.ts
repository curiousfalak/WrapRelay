import { useCallback, useEffect, useRef, useState } from 'react';
import { api, describe } from './api';
import type { AppState } from './types';

export function useWrapRelay() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const receivedAt = useRef(Date.now());
  const inFlight = useRef(false);
  const queued = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) {
      queued.current = true;
      return;
    }
    inFlight.current = true;
    try {
      do {
        queued.current = false;
        const res = await api.getState();
        if (res.status === 200) {
          receivedAt.current = Date.now();
          setState(res.body as AppState);
          setError(null);
        } else {
          setError(describe(res));
        }
      } while (queued.current);
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const poll = setInterval(() => void refresh(), 3000);
    const tick = setInterval(() => setTick((t) => t + 1), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [refresh]);

  // Lease countdowns run off the server clock plus local elapsed time, never the browser's wall clock.
  const nowSec = state ? state.serverTime + (Date.now() - receivedAt.current) / 1000 : 0;
  return { state, error, refresh, nowSec };
}
