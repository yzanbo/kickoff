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

/** チップの中のキーの文字（チップは中身を grid で中央に置くので、印で分かれた文字が別々の行に分かれないよう 1 つに包む） */
export function KeyText({ label, marks }: { label: string; marks: TextMarks }) {
  return (
    <span>
      <Highlight text={label} marks={marks} />
    </span>
  );
}

/** 押せないキーのチップ（変えられないキーの行・読み込む前の確かめ。found は絞り込みでキーが合ったチップの番号 → 合った部分） */
export function KeyTags({ chips, found }: { chips: readonly KeyChip[]; found?: ReadonlyMap<number, TextMarks> }) {
  return chips.map((chip, i) => (
    <Tag key={chip.label} look="outline" className="shortcut-key">
      <KeyText label={chip.label} marks={found?.get(i) ?? []} />
    </Tag>
  ));
}
