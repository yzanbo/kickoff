// ショートカットの一覧の 1 行: 名前・効く場所のバッジ・キーのチップ（押すと、その場所にキーを覚える欄を開く）・＋（キーを足す）・既定に戻す・
// 変えたあとの知らせ（付け替えて外したキー・その場所で先に動くキーなど。付け替え元の行にも出す）といつもの知らせ（エディタの中ではエディタの操作になるキー）。変えられないキーは見るだけで、「変えられない」と添える
import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  canLeaveKeys,
  commands,
  defaultKeysOf,
  judgeKeys,
  keyChipsOf,
  ownPrefixClashOf,
  sameCombo,
  setEntryKeys,
  setKeysOf,
  type KeyClash,
  type KeyCombo,
  type KeyOverrides,
  type KeyVerdict,
} from "@/foundation/ui/commands";
import { confirm } from "@/foundation/ui/kit/ask";
import { tipProps } from "@/foundation/ui/kit/HoverTip";
import { Highlight } from "@/foundation/ui/kit/Highlight";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { TagButton } from "@/foundation/ui/kit/Tag";
import { cx } from "@/foundation/ui/lib/cx";
import { IS_MAC } from "@/foundation/ui/lib/keys";
import type { TextMarks } from "@shared/settings/shortcutQuery";
import { KeyCaptureField } from "./KeyCaptureField";
import { reassignChanges, reassignNotices, withChip, withoutChip } from "./keyCaptureModel";
import { editorKeyNotesOf, type LoadedEditorKeys } from "./editorKeysModel";
import { runsInEditor } from "./EditorKeyGroups";
import { sourceNoticesOf } from "./reassignModel";
import type { RowFound, ShortcutRow as Row } from "./shortcutsModel";
import { KeyTags, KeyText, WhereBadge } from "./ShortcutTags";

/** キーを覚える欄を開く所・閉じたあとにピントを置く所（チップの番号。"add" は足すボタンか「なし」のチップ） */
type Spot = number | "add";

/** 閉じる・やめる・決めるの最後のキーを外させないときの説明 */
const KEEP_ONE = "閉じる・やめる・決めるのキーは 1 つ残します";

export function ShortcutRow({
  row,
  found,
  overrides,
  notice,
  onNotice,
  onShowRow,
  editorKeys,
}: {
  row: Row;
  /** 絞り込みで合った所（探していなければ null） */
  found: RowFound | null;
  overrides: KeyOverrides;
  notice: readonly string[] | null;
  /** 変えたあとの知らせを置き換える（id は行の操作 → その行の知らせ。付け替えたら付け替え元の行にも。空なら消す） */
  onNotice: (notices: Readonly<Record<string, readonly string[]>>) => void;
  /** 付け替え元の行へ送って光らせる */
  onShowRow: (id: string) => void;
  /** 読み込んだエディタの専用のキー（付けるキーと同じなら知らせる。読み込む前は null） */
  editorKeys: readonly LoadedEditorKeys[] | null;
}) {
  const { entry, chips } = row;
  // キーを覚える欄の理由と「付け替える」を出す所（行の下。中身がなければ場所を取らない）
  const [slot, setSlot] = useState<HTMLSpanElement | null>(null);
  return (
    <li className="shortcut-row" data-shortcut-row={entry.id}>
      <span className="shortcut-row-name">
        <span className="shortcut-row-title">
          <Highlight text={entry.title} marks={found?.title ?? []} />
        </span>
        <WhereBadge where={row.where} marks={found?.where} />
      </span>
      {row.changeable ? (
        <EditableKeys row={row} foundChips={found?.chips} overrides={overrides} messageSlot={slot} onNotice={onNotice} onShowRow={onShowRow} editorKeys={editorKeys} />
      ) : (
        <span className="shortcut-row-keys">
          <KeyTags chips={chips} found={found?.chips} />
          <span className="muted small">変えられない</span>
        </span>
      )}
      <span ref={setSlot} className="shortcut-row-slot" />
      {(notice || row.notes.length > 0) && (
        <span className="shortcut-row-note">
          {[...new Set([...row.notes, ...(notice ?? [])])].map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      )}
    </li>
  );
}

/** 変えられる行のキー（チップを押すと変える・＋で足す・欄の「外す」で外す・既定に戻す。付ける前に守り judgeKeys にかける） */
function EditableKeys({
  row,
  foundChips,
  overrides,
  messageSlot,
  onNotice,
  onShowRow,
  editorKeys,
}: {
  row: Extract<Row, { changeable: true }>;
  /** 絞り込みでキーが合ったチップの番号 → 合った部分（探していなければ undefined） */
  foundChips: ReadonlyMap<number, TextMarks> | undefined;
  overrides: KeyOverrides;
  messageSlot: HTMLElement | null;
  onNotice: (notices: Readonly<Record<string, readonly string[]>>) => void;
  onShowRow: (id: string) => void;
  editorKeys: readonly LoadedEditorKeys[] | null;
}) {
  const { entry, chips } = row;
  // この行の知らせと、付け替えたら付け替え元の行の知らせ（keys は付けたキー）
  const notify = (lines: readonly string[], keys: readonly KeyCombo[] = [], clashes: readonly KeyClash[] = []) =>
    onNotice({ ...sourceNoticesOf(entry, keys, clashes), [entry.id]: [...reassignNotices(clashes), ...lines] });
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
  // 付けたあとのキーの中で 1 つ目と 1 回押しが同じなら断る（judgeKeys は新しいキーだけを見るので、残るチップと合わせてここで見る）
  const judge = (index: number | null) => (keys: readonly KeyCombo[]): KeyVerdict => {
    const ownClash = ownPrefixClashOf(withChip(chips, index, keys), IS_MAC);
    if (ownClash) return { kind: "refuse", reason: ownClash };
    const verdict = judgeKeys(entry, keys, commands.items(), overrides);
    return verdict.kind === "refuse" ? verdict : { ...verdict, notes: [...verdict.notes, ...editorKeyNotesOf(entry, keys, editorKeys ?? [], commands.items(), overrides, runsInEditor)] };
  };
  // 覚えたキーに変えて（ぶつかったほかの操作からは外して）、そのキーのチップにピントを置く（同じキーが先のチップにあれば、そのチップ）。
  // 外す相手のキーは、付け替えるかを待つ間・聞いて待つ間に変わっても合うよう、いま保存している値から読む（reassignChanges の overrides を省く）
  const set = (index: number | null, keys: readonly KeyCombo[], clashes: readonly KeyClash[], notes: readonly string[]) => {
    const next = withChip(chips, index, keys);
    setKeysOf(reassignChanges(entry, next, clashes));
    notify(notes, keys, clashes);
    const at = keyChipsOf(entry, next).findIndex((chip) => chip.keys.some((combo) => keys.some((key) => sameCombo(key, combo))));
    close(at === -1 ? "add" : at);
  };
  const remove = (index: number) => {
    const next = withoutChip(chips, index);
    setEntryKeys(entry, next);
    notify([]);
    close(next.length === 0 ? "add" : Math.min(index, keyChipsOf(entry, next).length - 1));
  };
  // 既定に戻す: 既定のキーを同じ場所のほかの操作が使っていれば、付け替えるかを聞く（外すと閉じる・やめる・決めるのキーがなくなるなら戻さない）
  const reset = async () => {
    const verdict = judgeKeys(entry, defaultKeysOf(entry), commands.items(), overrides);
    if (verdict.kind === "refuse") {
      notify([`既定のキーに戻せません。${verdict.reason}`]);
      return;
    }
    const clashes = verdict.kind === "clash" ? verdict.clashes : [];
    if (clashes.length > 0) {
      const ok = await confirm({
        title: "既定のキーに戻しますか？",
        message: `${clashes.map((clash) => clash.message).join("\n")}\n戻すと、そのキーをほかの操作から外します。`,
        confirmLabel: "付け替えて戻す",
      });
      if (!ok) return;
    }
    setKeysOf(reassignChanges(entry, null, clashes));
    notify(verdict.notes, defaultKeysOf(entry), clashes);
    close(defaultKeysOf(entry).length > 0 ? 0 : "add");
  };
  const defaults = keyChipsOf(entry, defaultKeysOf(entry)).map((chip) => chip.label);
  const capture = (index: number | null) => (
    <KeyCaptureField
      key={index ?? "add"}
      entry={entry}
      judge={judge(index)}
      onSet={(keys, clashes, notes) => set(index, keys, clashes, notes)}
      onRemove={index === null ? null : () => remove(index)}
      removeBlocked={index !== null && !canLeaveKeys(entry, withoutChip(chips, index)) ? KEEP_ONE : null}
      messageSlot={messageSlot}
      onClose={() => close(index ?? "add")}
      onLeave={() => close(null)}
      onShowRow={onShowRow}
    />
  );

  return (
    <span ref={ref} className={cx("shortcut-row-keys", row.changed && "changed")}>
      {chips.map((chip, i) =>
        editing === i ? (
          capture(i)
        ) : (
          <TagButton
            key={i}
            look="outline"
            className="shortcut-key"
            data-key-chip={i}
            aria-label={`${entry.title}のキー ${chip.label} を変える`}
            {...tipProps("押して、新しいキーを押す")}
            onClick={() => setEditing(i)}
          >
            <KeyText label={chip.label} marks={foundChips?.get(i) ?? []} />
          </TagButton>
        ),
      )}
      {editing === "add" ? (
        capture(null)
      ) : chips.length === 0 ? (
        <TagButton
          look="outline"
          className="shortcut-key none"
          data-key-add=""
          aria-label={`${entry.title}にキーを付ける`}
          {...tipProps("押して、付けるキーを押す")}
          onClick={() => setEditing("add")}
        >
          なし
        </TagButton>
      ) : (
        <IconButton icon={Plus} size="xs" iconSize={12} label={`${entry.title}にキーを足す`} title="キーを足す" data-key-add="" onClick={() => setEditing("add")} />
      )}
      {row.changed && (
        <button type="button" className="link-button shortcut-reset" {...tipProps(defaults.length > 0 ? "既定のキーに戻す" : "既定に戻す（既定はキーなし）", defaults.join(" / ") || undefined)} onClick={() => void reset()}>
          既定に戻す
        </button>
      )}
    </span>
  );
}
