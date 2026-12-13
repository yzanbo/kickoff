// ⌘K の「定型文」のピル（名前の仲間）の行: いま見ているチャットのプロジェクトで使う定型文。選ぶとそのチャットの入力欄に入れる（送らない）。登録の宣言は ./paletteSources.ts
import { MessageSquareQuote } from "lucide-react";
import { useState } from "react";
import { chatLabelParts } from "@shared/chat/chatLabel";
import { snippetLabel } from "@shared/snippets/snippets";
import { commandContext } from "@/foundation/ui/commands";
import { shownChatOf } from "@/features/chat/ui";
import { caretInserter } from "@/features/composer/ui";
import { EMPTY_ROWS, type PaletteItem, type PaletteRows } from "@/features/palette/ui";
import { useProjectSnippets } from "./store";

/**
 * 定型文の行（名前の後ろに入れる先のチャットの名前。定型文の列と同じ並び・同じ使う範囲）。選ぶと、そのチャットの入力欄のキャレットの位置に入れる（定型文の列のピルと同じ）。
 * 開く場所ではないので「最近開いたもの」には載せない。チャットを見ていない（ボード・新しいチャットなど）ときは出さない
 */
export function useSnippetItems(enabled: boolean): PaletteRows {
  // 入れる先のチャットと入力欄のキャレットは ⌘K を開いたとき（ピントを取る前に描く 1 回目）に決める
  // （操作の行と同じ。開いたあとはピントが ⌘K にあり、見ているチャットを決め直せず、閉じるとキャレットが動くため）
  const [target] = useState(() => {
    const chat = shownChatOf(commandContext());
    return chat ? { chat, insert: caretInserter(chat.id) } : null;
  });
  const snippets = useProjectSnippets(target?.chat.project_id ?? null);
  if (!enabled || !target) return EMPTY_ROWS;
  const { chat, insert } = target;
  const to = chatLabelParts(chat, "ui").name;
  const items = snippets.map((s): PaletteItem => {
    const name = snippetLabel(s);
    return {
      key: `snippet-${s.id}`,
      label: `${name}（${to}）`,
      text: name,
      hint: "定型文",
      icon: <MessageSquareQuote size={15} />,
      keys: null,
      pickLabel: "入れる",
      run: () => insert(s.text),
    };
  });
  return { items };
}
