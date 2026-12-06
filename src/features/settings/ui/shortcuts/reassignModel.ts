// 付け替え元（ぶつかって、付け替えるとキーを外す相手の操作）の見せ方: 付け替えるかを待つ間の説明と、付け替えたあとに相手の行にも出す知らせ。
// 部品は ReassignSource（待つ間）・ShortcutRow（付け替えたあと）
import { currentKeysOf, keyChipsText, sameCombo, whereOf, type KeyClash, type KeyCombo, type KeyEntry, type KeyOverrides } from "@/foundation/ui/commands";
import { IS_MAC } from "@/foundation/ui/lib/keys";
import { categoryLabelOf } from "./layout";

/** 付け替え元の説明（path は「まとまり › 名前」・where は効く場所・keys はいまのキー・after は付け替えたあとの相手のキー） */
export interface ReassignSourceInfo {
  id: string;
  path: string;
  where: string;
  keys: string;
  after: string;
}

/** 付け替えるかを待つ間に出す、付け替え元の説明（overrides を省けば、いま保存している値を読む） */
export function reassignSourceOf(clash: KeyClash, overrides?: KeyOverrides, mac = IS_MAC): ReassignSourceInfo {
  const { entry, keys: drop } = clash;
  const keys = currentKeysOf(entry, overrides);
  const rest = keys.filter((combo) => !drop.some((d) => sameCombo(d, combo)));
  const category = categoryLabelOf(entry.id);
  return {
    id: entry.id,
    path: category === null ? entry.title : `${category} › ${entry.title}`,
    where: whereOf(entry),
    keys: keys.length > 0 ? keyChipsText(entry, keys, mac) : "なし",
    after: rest.length > 0 ? `付け替えると ${keyChipsText(entry, rest, mac)} が残ります` : "付け替えると、この操作のキーはなくなります",
  };
}

/** 付け替えたあとに付け替え元の行に出す知らせ（id → 行の知らせ。entry に keys を付けて、clashes から外した） */
export function sourceNoticesOf(entry: KeyEntry, keys: readonly KeyCombo[], clashes: readonly KeyClash[], mac = IS_MAC): Record<string, string[]> {
  return Object.fromEntries(
    clashes.map((clash) => [clash.entry.id, [`${keyChipsText(clash.entry, clash.keys, mac)} は「${entry.title}」の ${keyChipsText(entry, keys, mac)} に付け替えたので外しました`]]),
  );
}
