// 片付けの手順: 片付け中にする → 印を付ける → 失うものを調べ直す → 状態を移すか再開を取り消す → 消す → しまう → 全部済んだら状態を移す・知らせを消す → 印を外す。
// 使い方（完了にする・取消にする・AI が移したあとの知らせ）の違いは CLOSING_RULES。画面を閉じても最後まで進め、できなかったことは結果に残す
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import { chatName } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import { CLOSING_NOT_SHOWN, closingWaitNote, type ClosingBody, type ClosingPick, type ClosingPlan, type ClosingResult, worktreeNameOf } from "@shared/tasks/closing";
import { doneEntryBlockReason } from "@shared/tasks/flow";
import { countOrZero, type WorktreeLoss } from "@shared/worktrees/loss";
import type { ChatRunner, ChatStoreDeps, WorkplaceHold } from "@/features/chat/core/index";
import { Conflict } from "@/foundation/core/errors";
import type { TaskChats } from "@/features/tasks/core/chats";
import type { TaskRow } from "@/features/tasks/core/db/tasks";
import type { TaskEdits } from "@/features/tasks/core/edits";
import type { TaskService } from "@/features/tasks/core/service";
import { CLOSING_RULES, NO_CLOSING_MARK, reshowReasonOf, showsMarkedNotice } from "./closingModel";
import type { ClosingPlans, TaskWorktreesSource } from "./plan";

export interface ClosingRunDeps {
  service: TaskService;
  chats: Pick<TaskChats, "chatsOf" | "archiveChats">;
  chatStore: Pick<ChatStoreDeps["chats"], "get">;
  edits: Pick<TaskEdits, "setState">;
  runner: Pick<ChatRunner, "isBusy" | "holdWorkplace" | "dropWaiting">;
  plans: ClosingPlans;
  worktrees(): TaskWorktreesSource | null;
}

/** 片付けた答え（1 件の画面の中身はルートが足す） */
export type ClosingDone = { kind: "finished"; kept_chats: string[] } | { kind: "changed"; plan: ClosingPlan; reason: string } | { kind: "partial"; result: ClosingResult };

/** 消すと選んだワークツリー（worktree = いまの一覧の行。もうなければ null） */
interface Target {
  pick: ClosingPick;
  worktree: GitWorktree | null;
}

/** 調べ直して、消してよいと決まったもの */
interface Removable {
  pick: ClosingPick;
  worktree: GitWorktree;
  loss: WorktreeLoss;
  /** そこを使っていたチャット（消したあとは本体へ移るので、先に覚える） */
  users: number[];
}

/** アプリを終えるところなので、消さずに残した理由 */
const STOPPED = "アプリを終えるので、消さずに残しました";

export function createClosingRun(d: ClosingRunDeps) {
  const s = d.service;

  /** 見せたときから変わったので、何も変えずに出し直す（消すと選んだブランチは、まとめて除いて数え直す） */
  const reshow = async (project: Project, t: TaskRow, targets: readonly Target[], reason: string): Promise<ClosingDone> => {
    const also = targets.flatMap(({ pick, worktree }) => (pick.delete_branch && worktree?.branch ? [worktree.branch] : []));
    return { kind: "changed", plan: await d.plans.planOf(project, t, also), reason };
  };

  /** 消すと選んだものを調べ直す（1 つでも変わっていれば、出し直す理由） */
  const recheck = async (project: Project, source: TaskWorktreesSource | null, targets: readonly Target[], usersOf: (w: GitWorktree) => number[]): Promise<Removable[] | string> => {
    const branches = targets.flatMap(({ pick, worktree }) => (pick.delete_branch && worktree?.branch ? [worktree.branch] : []));
    const out: Removable[] = [];
    for (const { pick, worktree } of targets) {
      const now = source && worktree && !worktree.main ? { worktree, loss: await source.lossOf(project, worktree, { branches, remotes: [] }) } : null;
      const reason = reshowReasonOf(pick, now);
      if (reason !== null || now === null) return reason ?? "";
      out.push({ pick, ...now, users: usersOf(now.worktree) });
    }
    return out;
  };

  /** ワークツリーを 1 つ消し、できたこととできなかったことを result に書く（1 つ失敗しても、残りは続ける） */
  const removeOne = async (project: Project, source: TaskWorktreesSource, r: Removable, hold: WorkplaceHold, windowId: string | null, result: ClosingResult): Promise<void> => {
    const name = worktreeNameOf(r.worktree);
    if (s.closing.stopping()) return void result.failures.push({ kind: "worktree", name, reason: STOPPED });
    const deleteBranch = r.pick.delete_branch && r.worktree.branch !== null;
    try {
      const { failedMoves } = await source.remove(project, r.worktree, {
        force: countOrZero(r.loss.changes) > 0,
        deleteBranch,
        downVolumes: r.pick.down_volumes,
        dropDbConnections: r.pick.drop_db_connections,
        closeTerminals: r.pick.close_terminals,
        windowId,
        hold,
      });
      result.removed.push({ name, branch_deleted: deleteBranch });
      for (const m of failedMoves) {
        const chat = d.chatStore.get(m.chatId);
        result.failures.push({ kind: "move_chat", name: chat ? chatName(chat, "ui") : `チャット ${m.chatId}`, reason: m.reason });
      }
    } catch (err) {
      return void result.failures.push({ kind: "worktree", name, reason: errorMessage(err) });
    }
    // 本体へ移ったチャットの待っている再開をやめる（残すと、消したワークツリーの作業を、あとから本体で始めてしまう）。消せてから = 消せなければ、ほかのタスクの再開を失わない
    for (const id of r.users) if (d.runner.dropWaiting(id, hold)) result.dropped += 1;
  };

  /** 片付け中にしたあとの手順（result に書き足していく。印は hold に入れて返し、外すのは呼ぶ側） */
  const steps = async (project: Project, number: number, body: ClosingBody, result: ClosingResult, keep: (hold: WorkplaceHold) => void): Promise<ClosingDone> => {
    const rule = CLOSING_RULES[body.to ?? "stay"];
    const source = d.worktrees();
    const list = body.picks.length > 0 && source ? await source.list(project) : [];
    const targets: Target[] = body.picks.map((pick) => ({ pick, worktree: list.find((w) => w.path === pick.path) ?? null }));
    // ここから印を付けるまでは待ちを挟まない（挟むと、集めたあとに来たチャットに印が付かない）
    const t = s.require(project, number);
    const linked = d.chats.chatsOf(project, t).map((c) => c.id);
    if (rule.waitsForWorking && linked.some((id) => d.runner.isBusy(id))) throw new Conflict(closingWaitNote(body.to));
    const usersOf = (w: GitWorktree): number[] => source?.usersOf(w, list).map((c) => c.id) ?? [];
    const roots = targets.flatMap(({ worktree }) => (worktree && !worktree.main ? [worktree] : []));
    let hold: WorkplaceHold;
    try {
      hold = d.runner.holdWorkplace({ roots: roots.map((w) => w.root), chatIds: [...new Set([...roots.flatMap(usersOf), ...(rule.holdsChats ? linked : [])])] });
    } catch (err) {
      if (!(err instanceof Conflict) || !rule.reshowsWhenOccupied) throw err;
      return reshow(project, t, targets, err.message);
    }
    keep(hold);
    const checked = await recheck(project, source, targets, usersOf);
    if (typeof checked === "string") return reshow(project, t, targets, checked);

    if (body.to !== null && rule.movesFirst) await d.edits.setState(project, number, body.to, "user", { via: "menu", reason: body.cancel_reason, closing: true });
    if (rule.holdsChats) for (const id of linked) if (d.runner.dropWaiting(id, hold)) result.dropped += 1;
    if (source) for (const r of checked) await removeOne(project, source, r, hold, body.window_id, result);
    if (body.archive_chats && result.failures.length === 0) {
      const archived = d.chats.archiveChats(project, s.require(project, number), hold);
      result.archived = archived.archived;
      result.kept_chats = archived.kept;
      result.failures.push(...archived.refused.map((r) => ({ kind: "archive" as const, ...r })));
    }
    if (result.failures.length > 0 || (rule.waitsForWorking && result.kept_chats.length > 0)) return { kind: "partial", result };
    if (body.to !== null && !rule.movesFirst) {
      try {
        await d.edits.setState(project, number, body.to, "user", { via: "menu", closing: true });
      } catch (err) {
        result.failures.push({ kind: "state", name: TASK_STATE_LABELS[body.to], reason: errorMessage(err) });
        return { kind: "partial", result };
      }
    }
    if (body.to === null) s.tasks.update(t.id, NO_CLOSING_MARK);
    return { kind: "finished", kept_chats: result.kept_chats };
  };

  return async (project: Project, number: number, body: ClosingBody): Promise<ClosingDone> => {
    const t = s.require(project, number);
    if (body.to === null && !showsMarkedNotice(t)) throw new Conflict(CLOSING_NOT_SHOWN);
    // 消したあとで完了へ移すのを断られないように、始める前に見る（始めたあとは、ほかから状態を移せない）
    const blocked = body.to === "done" ? doneEntryBlockReason({ by: "closing", from: t.state }) : null;
    if (blocked !== null) throw new Conflict(blocked);
    const result = s.closing.begin(t);
    let hold: WorkplaceHold | null = null;
    let kept: ClosingResult | null | undefined;
    try {
      const done = await steps(project, number, body, result, (h) => (hold = h));
      kept = done.kind === "partial" ? result : done.kind === "finished" ? null : undefined;
      return done;
    } finally {
      (hold as WorkplaceHold | null)?.release();
      s.closing.end(s.tasks.byId(t.id) ?? t, kept);
    }
  };
}
