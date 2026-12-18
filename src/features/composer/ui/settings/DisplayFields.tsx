// 入力欄が設定の「表示」に出す欄
import { COMPOSER_COMPACT_ITEM_NAME, COMPOSER_SUMMARY_ITEM_NAME } from "@shared/composer/settingsNames";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { ChoiceField } from "@/foundation/ui/kit/ChoiceField";
import { storage } from "@/features/composer/ui/storage";

/** チャット欄の大きさ（標準 / コンパクト） */
export function ComposerCompactField() {
  const [compactComposer, setCompactComposer] = useSetting(storage.settings.compact);
  return (
    <ChoiceField<"normal" | "compact">
      label={COMPOSER_COMPACT_ITEM_NAME.label}
      groupLabel="チャット欄の大きさ"
      help="コンパクトにすると、チャット欄の文字・余白・下のボタンを小さくして、縦の幅を抑えます。"
      value={compactComposer ? "compact" : "normal"}
      onChange={(v) => setCompactComposer(v === "compact")}
      options={[
        { value: "normal", label: "標準" },
        { value: "compact", label: "コンパクト" },
      ]}
    />
  );
}

/** 入力欄の要約の入れ方（案を見てから / すぐ置き換える） */
export function ComposerSummaryField() {
  const [autoReplace, setAutoReplace] = useSetting(storage.settings.summaryAutoReplace);
  return (
    <ChoiceField<"confirm" | "replace">
      label={COMPOSER_SUMMARY_ITEM_NAME.label}
      groupLabel="入力欄の要約の入れ方"
      help="すぐ置き換えるにすると、要約の案を出さずに入力欄の文を置き換えます（⌘Z で戻せます）。ほかの欄に書いている間に届いたときは、案を出して待ちます。"
      value={autoReplace ? "replace" : "confirm"}
      onChange={(v) => setAutoReplace(v === "replace")}
      options={[
        { value: "confirm", label: "案を見てから置き換える" },
        { value: "replace", label: "すぐ置き換える" },
      ]}
    />
  );
}
