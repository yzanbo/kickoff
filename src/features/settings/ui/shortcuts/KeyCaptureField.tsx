// キーを覚える欄（ショートカットの一覧の行の中に、押したチップの場所で開く）: 押したキーを覚えてすぐ閉じる。
// Enter・Esc・Tab・⇧Tab を単独で押したときはふつうの欄と同じ動きで、その 4 つを付けるときは「特別なキー」のメニューから選ぶ。
// この欄で押したキーは、どこでも効くキー（⌘K など）・ダイアログの Esc・アプリのメニューのキーとしては走らせない（keyCaptureProps と consumeKey）
import { ChevronDown, X } from "lucide-react";
import { useId, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { keyCaptureProps, keyLabel, modifiersLabel, type KeyCombo, type KeyEntry } from "@/foundation/ui/commands";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { consumeKey, isModifierKey } from "@/foundation/ui/lib/keys";
import { captureStep, SPECIAL_KEYS } from "./keyCaptureModel";

/** 覚えなかったときの知らせ */
const NOTES = {
  needDigit: "数字のキー（1〜9）と一緒に押してください",
  unknown: "このキーは使えません。ほかのキーを押してください",
} as const;

export function KeyCaptureField({
  entry,
  onSet,
  onRemove,
  onClose,
  onLeave,
}: {
  entry: KeyEntry;
  /** 覚えたキー（1〜9 をまとめて持つ項目は 9 つ） */
  onSet: (keys: readonly KeyCombo[]) => void;
  /** いまのチップを外す（キーを足すときは null で、外すボタンを出さない） */
  onRemove: (() => void) | null;
  /** 何も変えずに閉じる（Enter・Esc。ピントは開いたチップへ戻す） */
  onClose: () => void;
  /** ピントが欄の外へ出た（Tab・ほかを押した。ピントはそのまま） */
  onLeave: () => void;
}) {
  // 押している修飾キー（「⇧⌘」。続くキーを待つ間だけ欄に出す）
  const [held, setHeld] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const noteId = useId();
  const menu = useContextMenu();
  const wrapRef = useRef<HTMLSpanElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const digits = "digits" in entry && entry.digits === true;

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = captureStep(e, entry);
    // Tab・⇧Tab はふつうの欄と同じく、ピントを次・前へ（欄の外へ出たら閉じる）
    if (step.kind === "pass") return;
    consumeKey(e, { immediate: true });
    if (step.kind === "close") onClose();
    else if (step.kind === "set") onSet(step.keys);
    else if (step.kind === "hold") {
      setHeld(step.held);
      setNote(null);
    } else {
      setHeld("");
      setNote(NOTES[step.kind]);
    }
  };

  // 欄の中（特別なキー・外すのボタン）と、開いた「特別なキー」のメニューへ移ったときは閉じない
  const onBlur = (e: FocusEvent<HTMLSpanElement>) => {
    if (menu.isOpen || e.currentTarget.contains(e.relatedTarget)) return;
    onLeave();
  };

  // メニューを閉じたら: Esc で閉じた（ピントがどこにもない）なら欄へ戻して続けてキーを押せるように、ほかを押して閉じたなら欄も閉じる
  // （閉じたあとのピントは、メニューが消えてから決まるので次の描画で見る）
  const closeMenu = () => {
    menu.close();
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active === null || active === document.body) inputRef.current?.focus();
      else if (!wrapRef.current?.contains(active)) onLeave();
    });
  };

  return (
    <span ref={wrapRef} className="shortcut-capture" {...keyCaptureProps} onBlur={onBlur}>
      <input
        ref={inputRef}
        type="text"
        className="shortcut-capture-input"
        readOnly
        autoFocus
        value={held ? `${held}…` : ""}
        placeholder={digits ? "修飾キーと数字を押す" : "キーを押す"}
        aria-label={`${entry.title}の新しいキー`}
        aria-describedby={note ? noteId : undefined}
        onKeyDown={onKeyDown}
        // 修飾キーを離したら、押したままのものだけを出す
        onKeyUp={(e) => isModifierKey(e) && setHeld(modifiersLabel(e))}
      />
      {/* 1〜9 をまとめて持つ項目は数字と一緒に押すので、単独のキーは選ばせない */}
      {!digits && (
        <button type="button" className="btn shortcut-capture-special" data-size="sm" aria-haspopup="menu" aria-expanded={menu.isOpen} onClick={(e) => menu.toggle(e)}>
          特別なキー
          <ChevronDown size={12} aria-hidden />
        </button>
      )}
      {onRemove && <IconButton icon={X} size="xs" iconSize={12} label="このキーを外す" onClick={onRemove} />}
      {note && (
        <span id={noteId} role="status" className="muted small">
          {note}
        </span>
      )}
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="特別なキー" ignore=".shortcut-capture-special" onClose={closeMenu}>
          {SPECIAL_KEYS.map((combo) => (
            <MenuItem key={combo} onSelect={() => onSet([combo])}>
              {keyLabel(combo)}
            </MenuItem>
          ))}
        </PopupMenu>
      )}
    </span>
  );
}
