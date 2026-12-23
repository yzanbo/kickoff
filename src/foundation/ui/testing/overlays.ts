// テストの画面に、重ねて出すもの（lib/overlays.ts が見る、開いているダイアログ・メニューと、ポップオーバーの中の要素）を置く（DOM のない所で使う）
import { vi } from "vitest";

/** 開いているもの */
type OpenOverlay = "dialog[open]" | "[role=menu]";

/** テストの間だけ、書いたものだけが開いている画面にする（何も書かなければ、どれも開いていない。vi.stubGlobal なので、テストが終われば戻る） */
export function stubOverlays(...open: OpenOverlay[]): void {
  const querySelectorAll = (selector: string) => open.filter((o) => selector.split(", ").includes(o));
  vi.stubGlobal("document", { querySelectorAll, querySelector: (selector: string) => querySelectorAll(selector)[0] ?? null });
}

/** 押した所の要素（inside: ポップオーバーの中か） */
export const popoverTarget = (inside: boolean): EventTarget => ({ closest: (selector: string) => (inside && selector === "[role=dialog]" ? {} : null) }) as unknown as EventTarget;
