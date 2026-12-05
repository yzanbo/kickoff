import "./FindField.css";
import { CaseSensitive, Regex, WholeWord } from "lucide-react";
import type { KeyboardEvent } from "react";
import { matchKeyOf, useCommandKeys } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import type { KeyInput } from "@/foundation/ui/lib/keys";
import { FIND_OPTION_LABELS, FIND_OPTION_NAMES, type FindOptionName, type FindOptions } from "@/foundation/ui/lib/textFind";
import { IconButton } from "./IconButton";
import { findKeys } from "./keys";

const ICONS = { caseSensitive: CaseSensitive, wholeWord: WholeWord, regex: Regex } as const;

/**
 * 検索の欄の探し方の切り替え（VS Code と同じ「Aa」「ab」「.*」。入れているときは .find-option.on）。
 * チャットの中の検索・ページの検索の欄（FindBar）・ノートのエディタの検索で同じ見た目にする。値は hooks/useFindOptions
 */
export function FindOptionButtons({ options, onToggle, size = 15 }: { options: FindOptions; onToggle: (name: FindOptionName) => void; size?: number }) {
  return (
    <>
      {FIND_OPTION_NAMES.map((name) => (
        <FindOptionButton key={name} name={name} on={options[name]} size={size} onToggle={onToggle} />
      ))}
    </>
  );
}

/** 探し方 1 つの切り替え（説明に、その探し方の切り替えのキー findKeys の宣言を添える） */
function FindOptionButton({ name, on, size, onToggle }: { name: FindOptionName; on: boolean; size: number; onToggle: (name: FindOptionName) => void }) {
  const keys = useCommandKeys(findKeys[name]) ?? undefined;
  return (
    <IconButton
      type="button"
      icon={ICONS[name]}
      label={FIND_OPTION_LABELS[name]}
      keys={keys}
      iconSize={size}
      className={cx("find-option", on && "on")}
      aria-pressed={on}
      // 押しても入力欄のピントを外さない（打ちながら切り替える）
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onToggle(name)}
    />
  );
}

/** 検索の欄で押したキーが探し方の切り替えのキー（findKeys。⌥⌘C / ⌥⌘W / ⌥⌘R）なら、その探し方（日本語入力の変換中のキーは null） */
export function findOptionOfKey(e: KeyInput): FindOptionName | null {
  return FIND_OPTION_NAMES.find((name) => matchKeyOf(e, findKeys[name])) ?? null;
}

/** 検索の欄の入力で探し方の切り替えのキーを押したら、その探し方を切り替える（受け取ったら true） */
export function handleFindOptionKey(e: KeyboardEvent, onToggle: (name: FindOptionName) => void): boolean {
  const name = findOptionOfKey(e);
  if (!name) return false;
  e.preventDefault();
  onToggle(name);
  return true;
}
