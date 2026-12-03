import { useLayoutEffect, useRef, useState } from "react";
import { observeSize } from "@/foundation/ui/hooks/useSizeObserver";
import type { DbSurface } from "@/features/database/ui/state/surface";
import { dbClientLayout, type DbClientLayout } from "./narrowModel";

/**
 * DB クライアントの狭いときの並べ方（dbClientLayout）。ref は DB クライアント全体の要素に渡す。
 * 幅は共有の見張り observeSize で測り直し、並べ方が変わったときだけ描き直す（幅が変わるたびには描き直さない）。
 * 隠れて幅 0 の間は前の値のまま（右の欄の裏のタブなど。useNarrowerThan と同じ）
 */
export function useDbClientLayout(kind: DbSurface["kind"], listWidth: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<DbClientLayout>({ overlayList: false, compact: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      if (el.clientWidth <= 0) return;
      const next = dbClientLayout(kind, el.clientWidth, listWidth);
      setLayout((prev) => (prev.overlayList === next.overlayList && prev.compact === next.compact ? prev : next));
    };
    check();
    return observeSize(el, check);
  }, [kind, listWidth]);
  return { ref, ...layout };
}
