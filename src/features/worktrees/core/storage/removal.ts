// 使用容量の画面から、ワークツリーを消す手順。フォルダごとゴミ箱へ移すところは画面の「消す」と同じ WorktreeRemover で、完全に消すなら続けてゴミ箱から消す
import fs from "node:fs/promises";
import type { ChatRunner, ChatStoreDeps } from "@/features/chat/core/index";
import { isCarriedDir } from "@/features/worktrees/core/create";
import { isWorktreeEnvFile } from "@/features/worktrees/core/env/files";
import type { WorktreeRemover } from "@/features/worktrees/core/remove";
import type { FinishResult } from "@/features/worktrees/core/removeTypes";
import type { StorageRemoveOutcome, StorageSource } from "@/features/storage/core/index";
import { purgeForStorage, type TrashApi } from "@/features/trash/core/index";
import type { ProjectStore } from "@/features/projects/core/index";
import { touchedByOthers } from "@/foundation/core/workplace/cutOff";
import { blockOf, type BlockDeps } from "./blocks";
import { readMark } from "./facts";
import { worktreePlaces, type WorktreePlace } from "./places";

/** 確かめに出す「コンテナとデータも消す」 */
export const DOCKER_OPTION = "docker";

export interface WorktreeStorageRemovalDeps extends BlockDeps {
  remover: Pick<WorktreeRemover, "users" | "removing" | "remove">;
  projects: Pick<ProjectStore, "list" | "trashed">;
  chats: Pick<ChatStoreDeps["chats"], "get">;
  runner: Pick<ChatRunner, "holdWorkplace" | "dropWaiting">;
  trashBin: Pick<TrashApi, "items" | "purgeNow">;
}

type Remove = Required<Pick<StorageSource, "remove">>["remove"];

const kept = (reason: string): StorageRemoveOutcome => ({ kind: "kept", reason });

/** 画面の「消す」では出せない、消えたあとにできなかったことの文 */
const troublesOf = ({ warning, failedMoves }: FinishResult): string[] => [...(warning === null ? [] : [warning]), ...(failedMoves.length > 0 ? [`本体に戻したチャットのうち ${failedMoves.length} 件は、会話を引き継げませんでした`] : [])];

const withNote = (outcome: StorageRemoveOutcome, notes: readonly string[]): StorageRemoveOutcome => {
  if (outcome.kind === "gone" || notes.length === 0) return outcome;
  if (outcome.kind === "kept") return kept([outcome.reason, ...notes].join("。"));
  return { ...outcome, note: [...notes, ...(outcome.note ? [outcome.note] : [])].join("。") };
};

export function worktreeRemoval(deps: WorktreeStorageRemovalDeps): Remove {
  const { remover, runner, trashBin } = deps;
  return async (id, how, { seen, options, onTrashed, onPurging }) => {
    const all = await worktreePlaces(deps.projects);
    const place = all.find((p) => p.worktree.root === id);
    if (!place) return { kind: "gone" };
    const block = await blockOf(deps, place, all);
    if (block) return kept(block.reason);
    const mark = readMark(seen);
    if (!mark) return kept("失うものを確かめられなかったので残しました");
    const { worktree, list, leftover, projects } = place;
    // 使っているチャットを集めてから印を付けるまでは、待ちを挟まない（挟むと、集めたあとに来たチャットに印が付かない）
    const users = remover.users.chatsIn(worktree, list).map((c) => c.id);
    const hold = runner.holdWorkplace({ roots: [worktree.root], chatIds: users });
    const onlyHere = mark.onlyHere !== 0;
    let result: FinishResult;
    try {
      if (leftover) {
        if (await changedSince(place)) return kept(`消しかけのあとで変わったファイルがあるので残しました: ${worktree.root}`);
        await fs.rm(worktree.root, { recursive: true, force: true });
      }
      result = await remover.remove(projects[0], worktree.path, {
        force: true,
        folder: leftover ? "missing" : "present",
        seen: { branch: mark.branch, tip: mark.tip },
        seenChanges: mark.changes,
        deleteBranch: false,
        downVolumes: options.includes(DOCKER_OPTION),
        dropDbConnections: false,
        remote: null,
        closeTerminals: true,
        pullMain: false,
        byChatId: null,
        windowId: null,
        skipCopy: how === "purge" && !onlyHere,
        quiet: true,
        hold,
      });
    } finally {
      // 本体へ移ったチャットの、待っている再開をやめる（残すと、消したワークツリーの作業を本体で始めてしまう）。印を外す前にしないと、外したときに動き出す
      for (const chatId of users) if (deps.chats.get(chatId)?.worktree_path === null) runner.dropWaiting(chatId, hold);
      hold.release();
    }
    const { trashId, folderInTrash } = result.outcome;
    const notes = troublesOf(result);
    if (!folderInTrash || trashId === null) return withNote({ kind: "purged" }, [...(trashId === null ? [] : ["どこにもないコミットは、ゴミ箱に入れました"]), ...notes]);
    onTrashed();
    if (how === "trash") return withNote({ kind: "trashed" }, notes);
    if (onlyHere) return withNote({ kind: "trashed" }, ["どこにもないコミットがあるので、ゴミ箱に入れました", ...notes]);
    return withNote(await purgeForStorage(trashBin, trashId, onPurging), notes);
  };
}

/** 消しかけで止まったあとに、ほかの誰か（利用者・ほかのアプリ）の手が入ったか */
const changedSince = ({ worktree, projects }: WorktreePlace): Promise<boolean> =>
  touchedByOthers(projects[0].repo_path, worktree.root, { sha: worktree.head || null, cut: "removing", own: (file) => isCarriedDir(file) || isWorktreeEnvFile(file) });
