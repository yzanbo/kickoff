// ショートカットの一覧の検索欄: 名前・キーの文（⌘K・cmd+k）で探す。欄の右の「すべて｜名前｜キー」で探す対象を選ぶ（覚えない。開くたびに「すべて」）。
// 右端の「押したキーで探す」をオンにすると、欄で押したキーの表示がそのまま入り、探す対象を「キー」にする（オフに戻しても「キー」のまま）
// （そのあいだ、欄で押したキーはどこでも効くキー・アプリのメニューのキーとしては走らせない。Enter・Esc を単独で押すとオフに戻す）。
// 2 回押すキーも、キーを覚える欄と同じく受ける（⌘・⌥・⌃ と一緒のキーのあと 1 秒だけ続きを待つ）
import { Keyboard } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { keyCaptureProps, keyLabel } from "@/foundation/ui/commands";
import { tipProps } from "@/foundation/ui/kit/HoverTip";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { cx } from "@/foundation/ui/lib/cx";
import { SHORTCUT_SEARCH_TARGET_LABELS, SHORTCUT_SEARCH_TARGETS, type ShortcutSearchTarget } from "@shared/settings/shortcutQuery";
import { KeyWaitHint } from "./KeyWaitHint";
import { useKeyCapture } from "./useKeyCapture";
import { SHORTCUT_SEARCH_ITEM_NAME } from "@shared/settings/settingsNames";

const TARGET_OPTIONS = SHORTCUT_SEARCH_TARGETS.map((value) => ({ value, label: SHORTCUT_SEARCH_TARGET_LABELS[value] }));
/** 探す対象ごとの欄の薄い文（右に「押したキーで探す」と切り替えが並び欄が狭いので短く。書き方の例は合うものがないときの案内に出す） */
const PLACEHOLDERS: Record<ShortcutSearchTarget, string> = {
  all: "名前・キーで探す",
  name: "名前・効く場所で探す",
  key: "キー（cmd+k など）で探す",
};

export function ShortcutSearch({
  value,
  onChange,
  target,
  onTargetChange,
}: {
  value: string;
  onChange: (value: string) => void;
  target: ShortcutSearchTarget;
  onTargetChange: (target: ShortcutSearchTarget) => void;
}) {
  const [byKey, setByKey] = useState(false);
  // 押している修飾キー（held）は、押したキーで探すときに、続くキーを待つ間だけ欄の薄い文に出す。Enter・Esc はオフに戻すだけ（検索語は残す）
  const { held, setHeld, waiting, onKeyDown, onKeyUp } = useKeyCapture(null, { set: (keys) => onChange(keyLabel(keys.at(0) ?? "")), close: () => setByKey(false) });
  const ref = useRef<HTMLDivElement>(null);

  const stopByKey = () => {
    setByKey(false);
    setHeld("");
  };
  // 欄（SearchField）より先に捕捉の段階で受ける: 欄は検索語を消すキー（Esc）を先に使うので、探している間に Esc を押すと文を消すだけになり、
  // 消すキーを変えた人はそのキーで探せなくなる
  const onKeyDownCapture = (e: KeyboardEvent<HTMLDivElement>) => {
    if (byKey && e.target instanceof HTMLInputElement) onKeyDown(e);
  };
  // オンにしたら、押したキーを使う操作だけが出るよう「キー」で探す（押した K で「Docker」の k まで出さない）
  const toggle = () => {
    if (byKey) stopByKey();
    else {
      setByKey(true);
      onTargetChange("key");
    }
    ref.current?.querySelector("input")?.focus();
  };
  // 「キー」のほかを選んだら押したキーで探すのもやめる（名前で探すのに、押したキーの表示を入れても合わないため）
  const pickTarget = (next: ShortcutSearchTarget) => {
    if (next !== "key" && byKey) stopByKey();
    onTargetChange(next);
  };

  return (
    <>
      <div
        ref={ref}
        className={cx("shortcut-search", byKey && "by-key")}
        {...(byKey ? keyCaptureProps : {})}
        onKeyDownCapture={onKeyDownCapture}
        onKeyUp={(e) => byKey && onKeyUp(e)}
      >
        <SearchField
          className="shortcut-search-field"
          value={waiting ? `${keyLabel(waiting)} …` : value}
          onChange={onChange}
          label={SHORTCUT_SEARCH_ITEM_NAME.label}
          placeholder={byKey ? (held ? `${held}…` : "探すキーを押す") : PLACEHOLDERS[target]}
        >
          {/* アイコンだけでは何のボタンか・いまオンかが分かりにくいので、文字を添え、オンの間はアクセントの色にする（欄の枠も） */}
          <button
            type="button"
            className={cx("shortcut-search-by-key", byKey && "on")}
            aria-pressed={byKey}
            {...tipProps(byKey ? "押したキーで探しています（Enter・Esc でやめる）" : "押したキーで探す（⌘K なども、押したキーがそのまま入る）")}
            onClick={toggle}
          >
            <Keyboard size={13} aria-hidden />
            押したキーで探す
          </button>
        </SearchField>
        {waiting && <KeyWaitHint first={waiting} className="floating" />}
      </div>
      <Segmented className="shortcut-search-target" label="探す対象" value={target} options={TARGET_OPTIONS} onChange={pickTarget} />
    </>
  );
}
