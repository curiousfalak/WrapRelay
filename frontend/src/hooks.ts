import { useCallback, useEffect, useRef, useState } from 'react';
import { api, describe } from './api';
import type { AppState } from './types';

export function useWrapRelay() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const receivedAt = useRef(Date.now());
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const res = await api.getState();
    inFlight.current = false;
    if (res.status === 200) {
      receivedAt.current = Date.now();
      setState(res.body as AppState);
      setError(null);
    } else {
      setError(describe(res));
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
