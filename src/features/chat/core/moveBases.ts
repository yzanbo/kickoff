// 作業場所を移す予約の、元に選んだブランチの守り（消すと、移すときに作れず、続きの指示も送られない）。予約を持つのは turnEnd.ts、
// 見るのはブランチを消す所（ワークツリーの片付け・タスクの片付け・履歴・GitHub 側の削除）
import { movingFromNote } from "@shared/chat/chatLive";
import { chatName } from "@shared/chat/types";
import { baseRefName } from "@shared/foundation/worktreeBase";
import { Invalid } from "@/foundation/core/errors";
import { gitCommonDir } from "@/foundation/core/workplace/reads";
import type { ChatRunPort } from "./run/runner";
import type { ChatStoreDeps } from "./stores";

export interface MoveBases {
  /** refs（完全な名前）のどれかを元に移る予約をした、同じリポジトリのチャットの名前と、そのブランチ（なければ null） */
  reservedBy(repo: string, refs: readonly string[]): Promise<{ chat: string; ref: string } | null>;
  /** 予約があれば断る（消す直前に呼ぶ） */
  assertFree(repo: string, refs: readonly string[]): Promise<void>;
}

export function createMoveBases({ runner, store }: { runner: Pick<ChatRunPort, "reservedBases">; store: Pick<ChatStoreDeps, "chats" | "projects"> }): MoveBases {
  const reservedBy: MoveBases["reservedBy"] = async (repo, refs) => {
    const found = runner.reservedBases().filter(({ ref }) => refs.includes(ref));
    if (found.length === 0) return null;
    // ブランチの名前はリポジトリごとなので、ほかのリポジトリの同じ名前とは区別する（読めなければ同じものとして断る）
    const common = await gitCommonDir(repo);
    for (const { chatId, ref } of found) {
      const chat = store.chats.get(chatId);
      const project = chat && store.projects.get(chat.project_id);
      if (!chat || !project) continue;
      if ((await gitCommonDir(project.repo_path).catch(() => common)) === common) return { chat: chatName(chat, "ui"), ref };
    }
    return null;
  };
  return {
    reservedBy,
    assertFree: async (repo, refs) => {
      const held = await reservedBy(repo, refs);
      // Conflict にすると、片付けを頼んだ AI には「作業中のチャットがある」と伝わる
      if (held) throw new Invalid(movingFromNote(baseRefName(held.ref), held.chat));
    },
  };
}
