// 2 つ続けるキーの続きを待つ間の案内と、減っていく線（キーを覚える欄・押したキーで探す欄。線は待つ時間と同じ長さで減る）
import "./KeyWaitHint.css";
import { keyLabel, type KeyCombo } from "@/foundation/ui/commands";
import { SECOND_KEY_WAIT_MS } from "./sequenceCaptureModel";

export function KeyWaitHint({ first, className }: { first: KeyCombo; className?: string }) {
  return (
    <span role="status" className={className ? `shortcut-wait ${className}` : "shortcut-wait"}>
      <span>続けて押すと 2 つ続けるキー（Enter で {keyLabel(first)} に決める）</span>
      <span className="shortcut-wait-bar" style={{ animationDuration: `${SECOND_KEY_WAIT_MS}ms` }} aria-hidden />
    </span>
  );
}
