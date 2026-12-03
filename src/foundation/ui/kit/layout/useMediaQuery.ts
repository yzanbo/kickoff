import { useSyncExternalStore } from "react";

/** メディアクエリに合っているか（画面の幅などが変わったら描き直す） */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const list = matchMedia(query);
      list.addEventListener("change", listener);
      return () => list.removeEventListener("change", listener);
    },
    () => matchMedia(query).matches,
  );
}

/** 縦 1 列の画面の境目（styles/layout.css などの @media (max-width: 720px) と同じ。メインのウィンドウの最小の幅はこれより広い） */
const NARROW_LAYOUT_QUERY = "(max-width: 720px)";

/** 縦 1 列の画面か（ツールパネルを下へ移す・共通ヘッダーを使わないなどを、CSS の縦 1 列と同じ境目で決める） */
export function useNarrowLayout(): boolean {
  return useMediaQuery(NARROW_LAYOUT_QUERY);
}
