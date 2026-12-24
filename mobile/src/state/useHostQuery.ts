// 画面が本体から読む値（読み込みの決まりは lib/hostQuery.ts）。本体から読む所は、手で useEffect を書かずにこれを使う
import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { BusEvent } from "@shared/foundation/contract";
import type { HostApi } from "../lib/hostApi";
import { createHostQuery, type HostQueryView } from "../lib/hostQuery";
import type { HostSession } from "./hostSession";

interface HostQueryOptions<T> {
  initial: T;
  when?: "open" | "now";
  deps?: readonly (string | number | boolean | null)[];
  onEvent?: (value: T, e: BusEvent) => T;
}

const NOTHING = () => () => {};

export function useHostQuery<T>(
  session: HostSession | null,
  key: string | number | readonly (string | number | null)[] | null,
  load: (client: HostApi) => Promise<T>,
  { initial, when = "open", deps = [], onEvent }: HostQueryOptions<T>,
): HostQueryView<T> & { setData: (edit: (value: T) => T) => void } {
  const keyText = session === null || key === null ? null : JSON.stringify(key);
  const query = useMemo(() => createHostQuery(initial), [session, keyText]);
  const depsText = JSON.stringify(deps);
  const subscribe = useCallback(
    (listener: () => void) => (session === null || keyText === null ? NOTHING() : query.start({ link: session, load: () => load(session.client), when, onEvent }, listener)),
    [query, depsText],
  );
  return { ...useSyncExternalStore(subscribe, query.view), setData: query.setData };
}
