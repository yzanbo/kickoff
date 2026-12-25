// 作業場所を移す予約の、元に選んだブランチと移す先の守り（消すと、移すときに作れず、続きの指示も送られない）。予約を持つのは turnEnd.ts（AI）と送信待ちの行（利用者。reservations.ts）、
// 見るのはブランチを消す所（ワークツリーの片付け・タスクの片付け・履歴・GitHub 側の削除）
import { movingFromNote } from "@shared/chat/chatLive";
import { chatName } from "@shared/chat/types";
import { baseRefName, localRef, sameBranch } from "@shared/foundation/worktreeBase";
import { Invalid } from "@/foundation/core/errors";
import { holderFinder } from "@/foundation/core/system/paths";
import { branchMatcher, gitCommonDir } from "@/foundation/core/workplace/reads";
import type { ChatRunPort } from "./run/runnerTypes";
import type { ChatStoreDeps } from "./stores";

export interface MoveBases {
  /** refs（完全な名前）のどれかを元に移る予約をした、同じリポジトリのチャットの名前と、そのブランチ（なければ null。except のチャットの予約は数えない） */
  reservedBy(repo: string, refs: readonly string[], except?: number): Promise<{ chat: string; ref: string } | null>;
  /** 予約があれば断る（消す直前に呼ぶ） */
  assertFree(repo: string, refs: readonly string[]): Promise<void>;
  /** 作業場所 root（とその中）へ移る予約をしたチャットの名前（なければ null。except のチャットの予約は数えない） */
  movingTo(root: string, except?: number): string | null;
  /** 同じ本体のフォルダのプロジェクトで、予約がこれから作るブランチの名前 */
  plannedNames(repo: string): string[];
  /** 手元のブランチの名前が変わったら、それを元にした予約を新しい名前にする */
  renamed(repo: string, from: string, to: string): Promise<void>;
}

export function createMoveBases({ runner, store }: { runner: Pick<ChatRunPort, "reservedBases" | "renameReservedBase" | "plannedFolders">; store: Pick<ChatStoreDeps, "chats" | "projects"> }): MoveBases {
  /** unreadable = 予約したチャットのリポジトリを読めないとき（外れたディスクなど）に、同じリポジトリとみなすか */
  const holders = async (repo: string, refs: readonly string[], { unreadable }: { unreadable: boolean }) => {
    const like = runner.reservedBases().filter(({ ref }) => refs.some((other) => sameBranch(other, ref)));
    if (like.length === 0) return [];
    // ブランチの名前はリポジトリごとなので、ほかのリポジトリの同じ名前とは区別する
    const [common, same] = await Promise.all([gitCommonDir(repo), branchMatcher(repo)]);
    const found = like.filter(({ ref }) => refs.some((other) => same(other, ref)));
    const held: { chatId: number; chat: string; ref: string }[] = [];
    for (const { chatId, ref } of found) {
      const chat = store.chats.get(chatId);
      const project = chat && store.projects.get(chat.project_id);
      if (!chat || !project) continue;
      if ((await gitCommonDir(project.repo_path).catch(() => (unreadable ? common : null))) === common) held.push({ chatId, chat: chatName(chat, "ui"), ref });
    }
    return held;
  };
  const reservedBy: MoveBases["reservedBy"] = async (repo, refs, except) => {
    // 分からなければ、消すのは断る
    const held = (await holders(repo, refs, { unreadable: true })).find(({ chatId }) => chatId !== except);
    return held ? { chat: held.chat, ref: held.ref } : null;
  };
  return {
    reservedBy,
    assertFree: async (repo, refs) => {
      const held = await reservedBy(repo, refs);
      // Conflict にすると、片付けを頼んだ AI には「作業中のチャットがある」と伝わる
      if (held) throw new Invalid(movingFromNote(baseRefName(held.ref), held.chat));
    },
    movingTo: (root, except) => {
      const inside = holderFinder([root]);
      const held = runner.plannedFolders().find(({ chatId, folder }) => chatId !== except && inside(folder) !== null);
      const chat = held && store.chats.get(held.chatId);
      return chat ? chatName(chat, "ui") : null;
    },
    plannedNames: (repo) =>
      runner.plannedFolders().flatMap(({ chatId, newBranch }) => {
        const chat = store.chats.get(chatId);
        return newBranch !== null && chat && store.projects.get(chat.project_id)?.repo_path === repo ? [newBranch] : [];
      }),
    renamed: async (repo, from, to) => {
      // 分からなければ、ほかのリポジトリの予約かもしれないので書き換えない
      for (const { chatId, ref } of await holders(repo, [localRef(from)], { unreadable: false })) runner.renameReservedBase(chatId, ref, localRef(to));
    },
  };
}
