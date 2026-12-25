// userView が拡張点に出すもの（app/renderer/registry.ts が入れる）: 見ているものを知らせる殻の副作用と、チャットのタブ 5 つ
// （ほかのタブの種類の説明は持ち主が出す。チャットのタブの持ち主 chatPanel は userView を読むと機能の大きな循環に入るので、ここで出す）
import { appHosts } from "@/foundation/ui/shell/points";
import { knownChat } from "@/features/chat/ui";
import { newChatDraft } from "@/features/composer/ui";
import { userViewHosts } from "./appHosts";
import { describeTab, userViewTabs } from "./points";

// タブが覚えた名前は、チャットがまだ届いていない・店が中身を捨てたあとの予備
const tabDescribers = [
  describeTab("chat", (t) => ({ kind: "chat", chat_id: t.id, title: knownChat(t.id)?.title ?? t.title ?? "", project_id: t.projectId })),
  describeTab("new", (t) => ({ kind: "new_chat", project_id: newChatDraft(t.key)?.projectId ?? 0 })),
  describeTab("subagent", (t) => ({ kind: "subagent", title: t.title })),
  describeTab("child", (t) => ({ kind: "child_chat", chat_id: t.childId, title: knownChat(t.childId)?.title ?? t.title, project_id: t.projectId })),
  describeTab("newChild", (t) => ({ kind: "page", label: "新しい子チャット（送る前）", project_id: t.projectId })),
];

export const contributes = [...userViewHosts.map((h) => appHosts.item(h)), ...tabDescribers.map((d) => userViewTabs.item(d))];
