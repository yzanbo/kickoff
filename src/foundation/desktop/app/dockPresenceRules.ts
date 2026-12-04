// Dock に出すかの決め方（Electron に依らない）: Kickoff のウィンドウを閉じきったら Dock（⌘Tab）から消し、どれかを開いたら戻す。
// 閉じている間もメニューバーの項目・AI の作業・スマホ連携・通知は動き続ける（Electron の殻は dockPresence.ts）
import type { Clock, TimerHandle } from "@/foundation/core/clock";

/**
 * 出してから消せるようになるまでの間（ms）。Electron は出してから 1 秒たたないうちの dock.hide() を何もせずに捨てる
 * （出す・消すを素早く繰り返すと macOS の Dock にアイコンが残る不具合を避けるため）。少し足して、捨てられないところまで待つ
 */
export const HIDE_AFTER_SHOW_MS = 1100;

export interface DockPresenceDeps {
  show(): void;
  hide(): void;
  /** いま Dock に出ているか（起動したときの様子） */
  visible: boolean;
  clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
}

export interface DockPresence {
  /** 開いているウィンドウの数が変わった（0 なら消し、1 つ以上なら出す） */
  update(openWindows: number): void;
}

export function createDockPresence({ show, hide, visible, clock }: DockPresenceDeps): DockPresence {
  let shown = visible;
  let wanted = visible;
  /** 最後に出した時刻（起動してから出していなければ null = すぐ消せる） */
  let shownAt: number | null = null;
  let hideTimer: TimerHandle | null = null;

  const apply = () => {
    clock.clearTimeout(hideTimer);
    hideTimer = null;
    if (wanted && !shown) {
      shown = true;
      shownAt = clock.now();
      show();
      return;
    }
    if (!wanted && shown) {
      const wait = shownAt === null ? 0 : shownAt + HIDE_AFTER_SHOW_MS - clock.now();
      // 出したばかりなら、捨てられないところまで待ってから消す（待つ間に開き直したら消さない）
      if (wait > 0) {
        hideTimer = clock.setTimeout(apply, wait);
        return;
      }
      shown = false;
      hide();
    }
  };

  return {
    update(openWindows) {
      wanted = openWindows > 0;
      apply();
    },
  };
}
