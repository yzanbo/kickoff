// 作業場所を移す予約の、元に選んだブランチの守り（消すと、移すときに作れず、続きの指示も送られない）。予約を持つのは turnEnd.ts、
// 見るのはブランチを消す所（ワークツリーの片付け・タスクの片付け・履歴・GitHub 側の削除）
import { movingFromNote } from "@shared/chat/chatLive";
import { chatName } from "@shared/chat/types";
import { baseRefName, localRef, sameBranch } from "@shared/foundation/worktreeBase";
import { Invalid } from "@/foundation/core/errors";
import { gitCommonDir } from "@/foundation/core/workplace/reads";
import type { ChatRunPort } from "./run/runner";
import type { ChatStoreDeps } from "./stores";

export interface MoveBases {
  /** refs（完全な名前）のどれかを元に移る予約をした、同じリポジトリのチャットの名前と、そのブランチ（なければ null） */
  reservedBy(repo: string, refs: readonly string[]): Promise<{ chat: string; ref: string } | null>;
  /** 予約があれば断る（消す直前に呼ぶ） */
  assertFree(repo: string, refs: readonly string[]): Promise<void>;
  /** 手元のブランチの名前が変わったら、それを元にした予約を新しい名前にする */
  renamed(repo: string, from: string, to: string): Promise<void>;
}

export function createMoveBases({ runner, store }: { runner: Pick<ChatRunPort, "reservedBases" | "renameReservedBase">; store: Pick<ChatStoreDeps, "chats" | "projects"> }): MoveBases {
  const holders = async (repo: string, refs: readonly string[]) => {
    const found = runner.reservedBases().filter(({ ref }) => refs.some((other) => sameBranch(other, ref)));
    if (found.length === 0) return [];
    // ブランチの名前はリポジトリごとなので、ほかのリポジトリの同じ名前とは区別する（読めなければ同じものとして断る）
    const common = await gitCommonDir(repo);
    const held: { chatId: number; chat: string; ref: string }[] = [];
    for (const { chatId, ref } of found) {
      const chat = store.chats.get(chatId);
      const project = chat && store.projects.get(chat.project_id);
      if (!chat || !project) continue;
      if ((await gitCommonDir(project.repo_path).catch(() => common)) === common) held.push({ chatId, chat: chatName(chat, "ui"), ref });
    }
    return held;
  };
  const reservedBy: MoveBases["reservedBy"] = async (repo, refs) => {
    const [held] = await holders(repo, refs);
    return held ? { chat: held.chat, ref: held.ref } : null;
  };
  return {
    reservedBy,
    assertFree: async (repo, refs) => {
      const held = await reservedBy(repo, refs);
      // Conflict にすると、片付けを頼んだ AI には「作業中のチャットがある」と伝わる
      if (held) throw new Invalid(movingFromNote(baseRefName(held.ref), held.chat));
    },
    renamed: async (repo, from, to) => {
      for (const { chatId, ref } of await holders(repo, [localRef(from)])) runner.renameReservedBase(chatId, ref, localRef(to));
    },
  };
}
