// ショートカットの一覧の 1 行: 名前・効く場所のバッジ・キーのチップ（押すと、その場所にキーを覚える欄を開く）・＋（キーを足す）・既定に戻す。
// 変えられないキーは見るだけで、「変えられない」と添える
import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { defaultKeysOf, EVERYWHERE, sameCombo, setEntryKeys, type KeyCombo } from "@/foundation/ui/commands";
import { tipProps } from "@/foundation/ui/kit/HoverTip";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Tag } from "@/foundation/ui/kit/Tag";
import { cx } from "@/foundation/ui/lib/cx";
import { KeyCaptureField } from "./KeyCaptureField";
import { withChip, withoutChip } from "./keyCaptureModel";
import { chipsOf, type ShortcutRow as Row } from "./shortcutsModel";

/** キーを覚える欄を開く所・閉じたあとにピントを置く所（チップの番号。"add" は足すボタンか「なし」のチップ） */
type Spot = number | "add";

export function ShortcutRow({ row }: { row: Row }) {
  const { entry, chips } = row;
  return (
    <li className="shortcut-row">
      <span className="shortcut-row-name">
        <span className="shortcut-row-title">{entry.title}</span>
        <Tag look="outline" className={cx("shortcut-where", row.where === EVERYWHERE && "everywhere")}>
          {row.where}
        </Tag>
      </span>
      {row.changeable ? (
        <EditableKeys row={row} />
      ) : (
        <span className="shortcut-row-keys">
          {chips.map((chip) => (
            <span key={chip.label} className="tag shortcut-key" data-look="outline">
              {chip.label}
            </span>
          ))}
          <span className="muted small">変えられない</span>
        </span>
      )}
    </li>
  );
}

/** 変えられる行のキー（チップを押すと変える・＋で足す・欄の「外す」で外す・既定に戻す） */
function EditableKeys({ row }: { row: Row }) {
  const { entry, chips } = row;
  const [editing, setEditing] = useState<Spot | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const focusAfter = useRef<Spot | null>(null);
  // 欄を閉じて描き直したあとに、ピントを戻す（欄が消えるとピントがどこにもなくなり、続けてキーで操作できないため）
  useEffect(() => {
    const spot = focusAfter.current;
    if (spot === null || editing !== null) return;
    focusAfter.current = null;
    const target = ref.current?.querySelector<HTMLElement>(spot === "add" ? "[data-key-add]" : `[data-key-chip="${spot}"]`);
    (target ?? ref.current?.querySelector<HTMLElement>("[data-key-add]"))?.focus();
  });

  const close = (focus: Spot | null) => {
    focusAfter.current = focus;
    setEditing(null);
  };
  // 覚えたキーに変えて、そのキーのチップにピントを置く（同じキーが先のチップにあれば、そのチップ）
  const set = (index: number | null, keys: readonly KeyCombo[]) => {
    const next = withChip(chips, index, keys);
    setEntryKeys(entry, next);
    const at = chipsOf(entry, next).findIndex((chip) => chip.keys.some((combo) => keys.some((key) => sameCombo(key, combo))));
    close(at === -1 ? "add" : at);
  };
  const remove = (index: number) => {
    const next = withoutChip(chips, index);
    setEntryKeys(entry, next);
    close(next.length === 0 ? "add" : Math.min(index, chipsOf(entry, next).length - 1));
  };
  const reset = () => {
    setEntryKeys(entry, null);
    close(defaultKeysOf(entry).length > 0 ? 0 : "add");
  };
  const defaults = chipsOf(entry, defaultKeysOf(entry)).map((chip) => chip.label);
  const capture = (index: number | null) => (
    <KeyCaptureField
      key={index ?? "add"}
      entry={entry}
      onSet={(keys) => set(index, keys)}
      onRemove={index === null ? null : () => remove(index)}
      onClose={() => close(index ?? "add")}
      onLeave={() => close(null)}
    />
  );

  return (
    <span ref={ref} className={cx("shortcut-row-keys", row.changed && "changed")}>
      {chips.map((chip, i) =>
        editing === i ? (
          capture(i)
        ) : (
          <button
            key={i}
            type="button"
            className="tag shortcut-key"
            data-look="outline"
            data-key-chip={i}
            aria-label={`${entry.title}のキー ${chip.label} を変える`}
            {...tipProps("押して、新しいキーを押す")}
            onClick={() => setEditing(i)}
          >
            {chip.label}
          </button>
        ),
      )}
      {editing === "add" ? (
        capture(null)
      ) : chips.length === 0 ? (
        <button
          type="button"
          className="tag shortcut-key none"
          data-look="outline"
          data-key-add=""
          aria-label={`${entry.title}にキーを付ける`}
          {...tipProps("押して、付けるキーを押す")}
          onClick={() => setEditing("add")}
        >
          なし
        </button>
      ) : (
        <IconButton icon={Plus} size="xs" iconSize={12} label={`${entry.title}にキーを足す`} title="キーを足す" data-key-add="" onClick={() => setEditing("add")} />
      )}
      {row.changed && (
        <button type="button" className="link-button shortcut-reset" {...tipProps(defaults.length > 0 ? "既定のキーに戻す" : "既定に戻す（既定はキーなし）", defaults.join(" / ") || undefined)} onClick={reset}>
          既定に戻す
        </button>
      )}
    </span>
  );
}
