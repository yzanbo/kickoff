// ショートカットの一覧の行と、読み込む前の確かめで同じ見た目にする、効く場所のバッジと押せないキーのチップ
import { EVERYWHERE, type KeyChip } from "@/foundation/ui/commands";
import { Highlight } from "@/foundation/ui/kit/Highlight";
import { Tag } from "@/foundation/ui/kit/Tag";
import { cx } from "@/foundation/ui/lib/cx";
import type { TextMarks } from "@shared/settings/shortcutQuery";

/** 効く場所のバッジ（「どこでも」は色を変える。marks は絞り込みで見つかった所） */
export function WhereBadge({ where, marks = [] }: { where: string; marks?: TextMarks }) {
  return (
    <Tag look="outline" className={cx("shortcut-where", where === EVERYWHERE && "everywhere")}>
      <Highlight text={where} marks={marks} />
    </Tag>
  );
}

/** キーのチップの文字（絞り込みでキーが合ったチップは、ほかの検索の見つかった文字と同じ印で包む） */
export function KeyLabel({ label, found }: { label: string; found: boolean }) {
  return found ? <mark>{label}</mark> : label;
}

/** 押せないキーのチップ（変えられないキーの行・読み込む前の確かめ。found は絞り込みでキーが合ったチップの番号） */
export function KeyTags({ chips, found }: { chips: readonly KeyChip[]; found?: ReadonlySet<number> }) {
  return chips.map((chip, i) => (
    <Tag key={chip.label} look="outline" className="shortcut-key">
      <KeyLabel label={chip.label} found={found?.has(i) ?? false} />
    </Tag>
  ));
}
