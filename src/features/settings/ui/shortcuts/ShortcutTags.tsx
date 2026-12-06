// ショートカットの一覧の行と、読み込む前の確かめで同じ見た目にする、効く場所のバッジと押せないキーのチップ
import { EVERYWHERE, type KeyChip } from "@/foundation/ui/commands";
import { Tag } from "@/foundation/ui/kit/Tag";
import { cx } from "@/foundation/ui/lib/cx";

/** 効く場所のバッジ（「どこでも」は色を変える） */
export function WhereBadge({ where }: { where: string }) {
  return (
    <Tag look="outline" className={cx("shortcut-where", where === EVERYWHERE && "everywhere")}>
      {where}
    </Tag>
  );
}

/** 押せないキーのチップ（変えられないキーの行・読み込む前の確かめ） */
export function KeyTags({ chips }: { chips: readonly KeyChip[] }) {
  return chips.map((chip) => (
    <Tag key={chip.label} look="outline" className="shortcut-key">
      {chip.label}
    </Tag>
  ));
}
