import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { matchKeyOf } from "@/foundation/ui/commands";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { type ChatOptionsState } from "@/features/ai/ui";
import { permissionChoices } from "@shared/ai/models";
import type { SettingValue } from "@/foundation/ui/storage";
import type { storage } from "./storage";
import { composerKeys } from "./keys";
import type { SubmitHow } from "./messageFieldModel";

/** 作業中に送るときの扱い（コアの送るルートの when と同じ名前。now = 伝える（止めずに、いまのやり取りに足す）/ later = ためておく（終わったら送る）） */
export type SendWhen = SettingValue<typeof storage.settings.queueMode>;

/**
 * 作業中の送り方をキーで決める: 「あとで」のキー（composer.sendLater）= ためておく、「いま」のキー（composer.sendNow）= 伝える
 * （送るキー・送信ボタンなら、チャット欄の切り替えのとおり。切り替えの値は変えない）
 */
export const sendModeOf = (how: SubmitHow): SendWhen | undefined => (how === "plain" ? undefined : how);

/** 1 回目の中断のキーのあと、もう一度押すと中断する、と待つ時間 */
const STOP_CONFIRM_MS = 2000;

/**
 * チャット欄のよく使う操作のキー（keys.ts の composerKeys）:
 * - 中断（composer.stop。既定 Esc）を 2 回（作業中）: 中断する。1 回目は「もう一度押すと中断」と出すだけ（Esc はパネルを閉じるのにも使うので、
 *   うっかり止めないように）。作業中でなければ、パネルを閉じるキーに任せる
 * - 権限モードの切り替え（composer.cyclePermission。既定 ⇧Tab。入力欄で）: そのモデルで選べるものを順に
 * ほかの部品が先に扱ったキー（候補の一覧・録音など）は見ない。日本語入力の変換中のキーは matchKeyOf が合わせない
 */
export function useComposerKeys({ busy, onStop, options }: { busy?: boolean; onStop?: () => void; options?: ChatOptionsState }) {
  const [stopArmed, setStopArmed] = useState(false);
  const timer = useRef<number>(undefined);
  const disarm = () => {
    window.clearTimeout(timer.current);
    setStopArmed(false);
  };
  // 作業が終わったら、中断の待ちは消す
  useEffect(() => {
    if (!busy) disarm();
  }, [busy]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  /** 扱ったら true */
  function onKeyDown(e: KeyboardEvent<HTMLElement>): boolean {
    if (e.defaultPrevented) return false;
    if (matchKeyOf(e, composerKeys.cyclePermission) && options && e.target instanceof HTMLTextAreaElement) {
      e.preventDefault();
      const choices = permissionChoices(options.current);
      options.setPermission(choices[(choices.indexOf(options.permission) + 1) % choices.length]);
      return true;
    }
    if (matchKeyOf(e, composerKeys.stop) && busy && onStop) {
      // パネルを閉じるキーに渡さない
      consumeKey(e);
      if (stopArmed) {
        disarm();
        onStop();
      } else {
        setStopArmed(true);
        timer.current = window.setTimeout(() => setStopArmed(false), STOP_CONFIRM_MS);
      }
      return true;
    }
    return false;
  }

  return { stopArmed, onKeyDown };
}

/**
 * ⌘L: チャット欄にピントを移す。ピントのある・表示中のパネルのチャット欄を優先し、なければ画面に見えている最初のチャット欄。
 * 移せたら true
 */
export function focusChatComposer(): boolean {
  // 見えていて押せる欄（閉じたノートのチャットの欄は、描いたまま inert で置いているので選ばない）
  const visible = (el: HTMLTextAreaElement) => el.offsetParent !== null && !el.closest("[inert]");
  const inPage = document.activeElement?.closest(".panel-tab-page")?.querySelector<HTMLTextAreaElement>(".composer-field");
  const focusedPane = document.querySelector<HTMLTextAreaElement>(".panel-tab-page.pane-focused:not([hidden]) .composer-field");
  const target = [inPage, focusedPane, ...document.querySelectorAll<HTMLTextAreaElement>(".composer-field")].find(
    (el): el is HTMLTextAreaElement => Boolean(el) && visible(el!),
  );
  if (!target) return false;
  target.focus();
  // 移せなかったら、キーを奪わない（押した所の部品がそのキーを使えるように）
  if (document.activeElement !== target) return false;
  target.setSelectionRange(target.value.length, target.value.length);
  return true;
}
