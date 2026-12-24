// chatPanel のテストの補助: テストごとにパネルの店を作って入れる（終わったら前の店に戻す）。種類は中身を描かないチャット・新しいチャット・子チャット
import { onTestFinished } from "vitest";
import { Square } from "lucide-react";
import { discardNewChatDraft } from "@/features/composer/ui";
import { createPanelStore, defineTabKind, installPanelStore, type PanelTab } from "@/features/panel/ui";

/** 中身を描かない種類（チャットはそのチャットを消したら閉じる。新しいチャットは、タブを閉じた・替えたら下書きも消える） */
const KINDS = [
  defineTabKind<Extract<PanelTab, { kind: "chat" }>>({ id: "chat", icon: Square, label: () => "chat", projectOf: (t) => t.projectId, ownerChatId: (t) => t.id, Page: () => null }),
  defineTabKind<Extract<PanelTab, { kind: "new" }>>({ id: "new", icon: Square, label: () => "new", projectOf: () => undefined, dispose: (t) => discardNewChatDraft(t.key), Page: () => null }),
  defineTabKind<Extract<PanelTab, { kind: "child" }>>({ id: "child", icon: Square, label: () => "child", projectOf: (t) => t.projectId, Page: () => null }),
];

/** テストの店を作って入れる（surfaces は確かめる欄の決まり。省けば既定のまま） */
export function useChatPanelTestStore(surfaces: Parameters<typeof createPanelStore>[0]["surfaces"] = []): ReturnType<typeof createPanelStore> {
  const store = createPanelStore({ kinds: KINDS, surfaces });
  const before = installPanelStore(store);
  onTestFinished(() => void installPanelStore(before));
  return store;
}
