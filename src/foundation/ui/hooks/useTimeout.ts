import { useEffect, useEffectEvent } from "react";

// ある様子の間だけ動くタイマー
export function useTimeout(run: () => void, ms: number | null, key?: unknown): void {
  const onTimeout = useEffectEvent(run);
  useEffect(() => {
    if (ms === null) return;
    const timer = setTimeout(() => onTimeout(), ms);
    return () => clearTimeout(timer);
  }, [ms, key]);
}
