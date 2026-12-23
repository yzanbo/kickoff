// テストの画面に、重ねて出すもの（lib/overlays.ts が見る、開いているダイアログ・メニュー）を置く（DOM のない所で使う）
import { vi } from "vitest";

/** 開いているもの */
type OpenOverlay = "dialog[open]" | "[role=menu]";

/** テストの間だけ、書いたものだけが開いている画面にする（何も書かなければ、どれも開いていない。vi.stubGlobal なので、テストが終われば戻る） */
export function stubOverlays(...open: OpenOverlay[]): void {
  vi.stubGlobal("document", { querySelector: (selector: string) => open.find((o) => selector.split(", ").includes(o)) ?? null });
}
