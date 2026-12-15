// ノートの本文やツールパネルのノートのチャットから、選んだ文（添付付き）で新しいチャットを開く（共通のノートで見ているプロジェクトがあれば聞く）
import type { NewChatSeed } from "@/features/chat/ui";
import { openSeededChat } from "@/features/chatPanel/ui";
import { viewedUserProject } from "@/features/notes/ui/commonNotes";
import { isCommonProjectId } from "@/features/projects/ui";
import { choose } from "@/foundation/ui/kit/ask";
import { noteChatStartChoices, noteChatStartOf } from "./noteChatStartModel";

/** ノートのプロジェクト・または共通で見ているプロジェクトに応じて新しいチャットのタブを開く（共通でプロジェクトを見ていれば聞く。開いたら true・キャンセルしたら false） */
export async function startNoteNewChat(noteProjectId: number, seed: Pick<NewChatSeed, "text"> & Partial<Omit<NewChatSeed, "text">>): Promise<boolean> {
  const openIn = (chatProject: number) =>
    openSeededChat(chatProject, { kind: "main" }, {
      text: seed.text,
      ...(seed.attachments ? { attachments: seed.attachments } : {}),
      ...(seed.github ? { link: seed.github } : {}),
    });
  const start = noteChatStartOf({ noteProjectId, commonNote: isCommonProjectId(noteProjectId), viewing: viewedUserProject() });
  if (start.kind === "open") {
    openIn(start.projectId);
    return true;
  }
  const picked = await choose({
    title: "新しいチャットをどこで始めますか",
    message: "この内容を入れた新しいチャットを開きます。送る前に、入力欄の上の作成先で選び直すこともできます。",
    choices: noteChatStartChoices(start.viewing.name),
  });
  if (!picked) return false;
  openIn(picked.value === "viewing" ? start.viewing.id : start.common);
  return true;
}
