// ショートカットの一覧の検索欄: 名前・キーの文（⌘K・cmd+k）で探す。右端の「押したキーで探す」をオンにすると、欄で押したキーの表示がそのまま入る
// （そのあいだ、欄で押したキーはどこでも効くキー・アプリのメニューのキーとしては走らせない。Enter・Esc を単独で押すとオフに戻す）
import { Keyboard } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { keyCaptureProps, keyLabel } from "@/foundation/ui/commands";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { useKeyCapture } from "./useKeyCapture";

export function ShortcutSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [byKey, setByKey] = useState(false);
  // 押している修飾キー（held）は、押したキーで探すときに、続くキーを待つ間だけ欄の薄い文に出す。Enter・Esc はオフに戻すだけ（検索語は残す）
  const { held, setHeld, onKeyDown, onKeyUp } = useKeyCapture(null, { set: (keys) => onChange(keyLabel(keys.at(0) ?? "")), close: () => setByKey(false) });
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
  const toggle = () => {
    if (byKey) stopByKey();
    else setByKey(true);
    ref.current?.querySelector("input")?.focus();
  };

  return (
    <div
      ref={ref}
      className="shortcut-search"
      {...(byKey ? keyCaptureProps : {})}
      onKeyDownCapture={onKeyDownCapture}
      onKeyUp={(e) => byKey && onKeyUp(e)}
    >
      <SearchField
        className="shortcut-search-field"
        value={value}
        onChange={onChange}
        label="ショートカットを探す"
        placeholder={byKey ? (held ? `${held}…` : "探すキーを押す") : "名前・キーで探す（⌘K・cmd+k など）"}
      >
        <IconButton
          icon={Keyboard}
          size="xs"
          iconSize={13}
          label="押したキーで探す"
          title={byKey ? "押したキーで探す（Enter・Esc でやめる）" : "押したキーで探す"}
          active={byKey}
          aria-pressed={byKey}
          onClick={toggle}
        />
      </SearchField>
    </div>
  );
}
