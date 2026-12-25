// 片付けの手順: 片付け中にする → 印を付ける → 失うものを調べ直す → 状態を移すか再開を取り消す → 消す → チャットをアーカイブか削除する → 全部済んだら状態を移す・知らせを消す → 印を外す。
// 使い方（完了にする・取消にする・AI が移したあとの知らせ）の違いは CLOSING_RULES。画面を閉じても最後まで進め、できなかったことは結果に残す
import { movingFromNote } from "@shared/chat/chatLive";
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import { chatName } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import { CLOSING_NOT_SHOWN, closingWaitNote, closingKey, hasClosingContent, isLastingFailure, type BranchPick, type ClosingBody, type ClosingPlan, type ClosingResult, type EndedWait, type RemoteBranchPick, type WorktreePick, worktreeNameOf } from "@shared/tasks/closing";
import { doneEntryBlockReason } from "@shared/tasks/flow";
import { closingResultsOf } from "@shared/tasks/history";
import { countOrZero, type WorktreeLoss } from "@shared/worktrees/loss";
import type { RemoteDeleteRequest } from "@shared/worktrees/remoteBranch";
import type { ChatRunner, ChatStoreDeps, WorkplaceHold } from "@/features/chat/core/index";
import { Conflict } from "@/foundation/core/errors";
import type { TaskChats } from "@/features/tasks/core/chats";
import type { TaskRow } from "@/features/tasks/core/db/tasks";
import type { TaskEdits } from "@/features/tasks/core/edits";
import type { ReservedRequests } from "@/features/tasks/core/reservedRequests";
import type { TaskService } from "@/features/tasks/core/service";
import { branchReshowReason, CHAT_CLEANUP_RESULTS, CLOSING_RULES, NO_CLOSING_MARK, remoteReshowReason, showsMarkedNotice, worktreeReshowReason } from "./closingModel";
import { leftoverKey } from "./leftoversModel";
import type { ClosingPlans } from "./plan";
import { branchTarget, type AlsoDeleting, type TaskWorktreesSource } from "./source";

export interface ClosingRunDeps {
  service: TaskService;
  chats: Pick<TaskChats, "chatsOf" | "cleanUpChats">;
  chatStore: Pick<ChatStoreDeps["chats"], "get">;
  edits: Pick<TaskEdits, "setState" | "closeDone">;
  runner: Pick<ChatRunner, "isBusy" | "holdWorkplace" | "dropWaiting">;
  /** 作業場所を移してから始める予約（片付ける前に、このタスクのものを取りやめる） */
  reserved: Pick<ReservedRequests, "cancelOf" | "preparing">;
  plans: ClosingPlans;
  worktrees(): TaskWorktreesSource | null;
}

/** 片付けた答え（1 件の画面の中身はルートが足す） */
export type ClosingDone = { kind: "finished"; kept_chats: string[]; ended_waits: EndedWait[] } | { kind: "changed"; plan: ClosingPlan; reason: string } | { kind: "partial"; result: ClosingResult };

/** 消すと選んだもの（worktree = いまの一覧の行。もうなければ null） */
type Target = { kind: "worktree"; pick: WorktreePick; worktree: GitWorktree | null } | { kind: "branch"; pick: BranchPick } | { kind: "remote_branch"; pick: RemoteBranchPick };

/** 調べ直して、消してよいと決まったもの（tip = 調べ直したときの先。消す直前に動いていれば消さない・users = そこを使っていたチャット。消したあとは本体へ移るので、先に覚える） */
type Removable = { kind: "worktree"; pick: WorktreePick; worktree: GitWorktree; loss: WorktreeLoss; users: number[] } | { kind: "branch"; pick: BranchPick; tip: string | null } | Extract<Target, { kind: "remote_branch" }>;

/** 消す順番（フォルダのない記録が残っていると、git はそのブランチを消すのを断るので、ブランチはそのあと） */
const removalOrder = (r: Target): number => {
  if (r.kind === "worktree") return r.pick.folder === "present" ? 0 : 1;
  return r.kind === "branch" ? 2 : 3;
};

/** まとめて除いて数えるもの（一緒に消すブランチと、見せたときに除いていたもの。どちらかが違うと、変わっていないのに数が食い違う） */
const alsoOf = (targets: readonly Target[], body: ClosingBody): AlsoDeleting => ({
  branches: targets.flatMap((t) => {
    if (t.kind === "remote_branch") return [];
    if (t.kind === "branch") return [t.pick.branch];
    return t.pick.delete_branch && t.worktree?.branch ? [t.worktree.branch] : [];
  }),
  ...body.counted,
});

/** 手元のブランチと一緒に消す、GitHub 側の同じ名前のブランチ（名前が違う頼みは受けない） */
const remoteWith = (branch: string | null, request: RemoteDeleteRequest | null): RemoteDeleteRequest | null => (request !== null && request.target.branch === branch ? request : null);

/** アプリを終えるところなので、消さずに残した理由 */
const STOPPED = "アプリを終えるので、消さずに残しました";

export function createClosingRun(d: ClosingRunDeps) {
  const s = d.service;

  /** 見せたときから変わったので、何も変えずに出し直す（消すと選んだときと同じものを除いて数え直す） */
  const reshow = async (project: Project, t: TaskRow, also: AlsoDeleting, reason: string): Promise<ClosingDone> => ({ kind: "changed", plan: await d.plans.planOf(project, t, also), reason });

  /** 消すと選んだものを調べ直す（1 つでも変わっていれば、出し直す理由）。計画と同じ選び方をもう一度通すので、ほかのタスクが使い始めたものは消さない */
  const recheck = async (project: Project, t: TaskRow, source: TaskWorktreesSource | null, list: GitWorktree[], targets: readonly Target[], also: AlsoDeleting, usersOf: (w: GitWorktree) => number[]): Promise<Removable[] | string> => {
    if (targets.length === 0) return [];
    const remains = new Set(source ? (await d.plans.leftoversOf(project, t, source, list)).map(leftoverKey) : []);
    const out: Removable[] = [];
    for (const target of targets) {
      // 見せたあとで、消すブランチを元に移る予約ができた
      const losing = target.kind === "branch" || (target.kind === "worktree" && target.pick.delete_branch) ? target.pick.branch : null;
      const mover = losing === null ? null : await source?.movingFrom(project, losing);
      if (losing !== null && mover) return movingFromNote(losing, mover);
      if (target.kind === "remote_branch") {
        const reason = remoteReshowReason(target.pick, remains.has(closingKey({ kind: target.kind, ...target.pick.request.target })));
        if (reason !== null) return reason;
        out.push(target);
        continue;
      }
      if (target.kind === "branch") {
        const { pick } = target;
        const loss = source && remains.has(closingKey(pick)) ? await source.lossOf(project, branchTarget(pick.branch), also) : null;
        const reason = branchReshowReason(pick, loss);
        if (reason !== null || loss === null) return reason ?? "";
        out.push({ kind: "branch", pick, tip: loss.tip });
        continue;
      }
      const { pick, worktree } = target;
      const now = source && worktree && !worktree.main ? { worktree, ...(await source.folderOf(project, worktree)), loss: await source.lossOf(project, worktree, also), remains: remains.has(closingKey(pick)) } : null;
      const reason = worktreeReshowReason(pick, now);
      if (reason !== null || now === null) return reason ?? "";
      out.push({ kind: "worktree", pick, worktree: now.worktree, loss: now.loss, users: usersOf(now.worktree) });
    }
    return out;
  };

  /** ワークツリーを消す（本体へ移したチャットの会話を引き継げなければ、それも result に書く） */
  const removeWorktree = async (project: Project, source: TaskWorktreesSource, r: Extract<Removable, { kind: "worktree" }>, name: string, hold: WorkplaceHold, windowId: string | null, result: ClosingResult): Promise<void> => {
    const deleteBranch = r.pick.delete_branch && r.worktree.branch !== null;
    const remote = deleteBranch ? remoteWith(r.worktree.branch, r.pick.delete_remote) : null;
    let removed = false;
    try {
      const { failedMoves, branchDeleted, remoteStarted, warning } = await source.remove(project, r.worktree, {
        force: countOrZero(r.loss.changes) > 0,
        folder: r.pick.folder,
        seen: { branch: r.worktree.branch, tip: r.loss.tip },
        deleteBranch,
        remote,
        downVolumes: r.pick.down_volumes,
        dropDbConnections: r.pick.drop_db_connections,
        closeTerminals: r.pick.close_terminals,
        windowId,
        hold,
      });
      removed = true;
      result.removed.push({ kind: "worktree", name, branch_deleted: branchDeleted });
      if (remote && remoteStarted) result.remotes_started.push(remote.target.branch);
      if (warning !== null) result.failures.push({ kind: "trash_copy", name, reason: warning });
      for (const m of failedMoves) {
        const chat = d.chatStore.get(m.chatId);
        result.failures.push({ kind: "move_chat", name: chat ? chatName(chat, "ui") : `チャット ${m.chatId}`, reason: m.reason });
      }
    } finally {
      // 本体へ移ったチャットの待っている再開をやめる（残すと、消したワークツリーの作業を、あとから本体で始めてしまう）。ブランチだけ消せなかったときも、
      // チャットは本体へ移っている。移っていなければ（消せなかった）、ほかのタスクの再開を失わないように残す
      for (const id of r.users) if ((removed || d.chatStore.get(id)?.worktree_path === null) && d.runner.dropWaiting(id, hold)) result.dropped += 1;
    }
  };

  /** 1 つ消し、できたこととできなかったことを result に書く（1 つ失敗しても、残りは続ける） */
  const removeOne = async (project: Project, source: TaskWorktreesSource, r: Removable, hold: WorkplaceHold, windowId: string | null, result: ClosingResult): Promise<void> => {
    const name = r.kind === "worktree" ? worktreeNameOf(r.worktree) : r.kind === "branch" ? r.pick.branch : r.pick.request.target.branch;
    if (s.closing.stopping()) return void result.failures.push({ kind: r.kind, name, reason: STOPPED });
    let kind = r.kind;
    try {
      if (r.kind === "worktree") return await removeWorktree(project, source, r, name, hold, windowId, result);
      if (r.kind === "branch") {
        const { warning } = await source.removeBranch(project, name, { seenTip: r.tip, windowId });
        result.removed.push({ kind: "branch", name, branch_deleted: true });
        if (warning !== null) result.failures.push({ kind: "trash_copy", name, reason: warning });
      }
      const remote = r.kind === "branch" ? remoteWith(name, r.pick.delete_remote) : r.pick.request;
      if (remote === null) return;
      // ここからの失敗は、手元のブランチでなく GitHub 側のもの
      kind = "remote_branch";
      if (s.closing.stopping()) throw new Error(STOPPED);
      await source.removeRemote(project, remote, windowId);
      result.remotes_started.push(name);
    } catch (err) {
      result.failures.push({ kind, name, reason: errorMessage(err) });
    }
  };

  /** 片付け中にしたあとの手順（result に書き足していく。印は hold に入れて返し、外すのは呼ぶ側） */
  const steps = async (project: Project, number: number, body: ClosingBody, result: ClosingResult, keep: (hold: WorkplaceHold) => void): Promise<ClosingDone> => {
    const rule = CLOSING_RULES[body.to ?? "stay"];
    // このタスクの予約を先に取りやめる（印を付けたあとでは、取りやめた片付けを始められない）。始める前の空のチャットはゴミ箱へ入り、タスクは頼む前の状態へ戻るので、
    // つないだチャットと状態はこのあと読み直す。ほかの予約（見出しのチップなど）のあるチャットには触らず、しまえなかった理由に出す
    const before = s.require(project, number);
    if (rule.waitsForWorking && d.chats.chatsOf(project, before).some(({ id }) => d.runner.isBusy(id) && !d.reserved.preparing(id))) throw new Conflict(closingWaitNote(body.to));
    const cancelled = await d.reserved.cancelOf(before.id);
    const again = (task: TaskRow, also: AlsoDeleting, reason: string) => reshow(project, task, also, cancelled ? `${reason}（作業場所を移す予約は、もう取り消しました）` : reason);
    const source = d.worktrees();
    const list = body.picks.length > 0 && source ? await source.list(project) : [];
    const targets = body.picks
      .map((pick): Target => {
        if (pick.kind === "worktree") return { kind: pick.kind, pick, worktree: list.find((w) => w.path === pick.path) ?? null };
        return pick.kind === "branch" ? { kind: pick.kind, pick } : { kind: pick.kind, pick };
      })
      .sort((a, b) => removalOrder(a) - removalOrder(b));
    const also = alsoOf(targets, body);
    // ここから印を付けるまでは待ちを挟まない（挟むと、集めたあとに来たチャットに印が付かない）
    const t = s.require(project, number);
    const blocked = body.to === "done" ? doneEntryBlockReason({ by: "closing", from: t.state }) : null;
    if (blocked !== null) throw new Conflict(blocked);
    const linked = d.chats.chatsOf(project, t).map((c) => c.id);
    if (rule.waitsForWorking && linked.some((id) => d.runner.isBusy(id))) throw new Conflict(closingWaitNote(body.to));
    const usersOf = (w: GitWorktree): number[] => source?.usersOf(w, list).map((c) => c.id) ?? [];
    const roots = targets.flatMap((target) => (target.kind === "worktree" && target.worktree && !target.worktree.main ? [target.worktree] : []));
    let hold: WorkplaceHold;
    try {
      hold = d.runner.holdWorkplace({ roots: roots.map((w) => w.root), chatIds: [...new Set([...roots.flatMap(usersOf), ...(rule.holdsChats ? linked : [])])] });
    } catch (err) {
      if (!(err instanceof Conflict) || !rule.reshowsWhenOccupied) throw err;
      return again(t, also, err.message);
    }
    keep(hold);
    const checked = await recheck(project, t, source, list, targets, also, usersOf);
    if (typeof checked === "string") return again(t, also, checked);

    if (body.to !== null && rule.movesFirst) await d.edits.setState(project, number, body.to, "user", { via: "menu", reason: body.cancel_reason, closing: true });
    if (rule.holdsChats) for (const id of linked) if (d.runner.dropWaiting(id, hold)) result.dropped += 1;
    if (source) for (const r of checked) await removeOne(project, source, r, hold, body.window_id, result);
    if (body.chat_action !== "keep" && result.failures.length === 0) {
      const { count, failure } = CHAT_CLEANUP_RESULTS[body.chat_action];
      const { cleaned, kept, refused } = d.chats.cleanUpChats(project, s.require(project, number), body.chat_action, hold);
      result[count] = cleaned;
      result.kept_chats = kept;
      result.failures.push(...refused.map((r) => ({ kind: failure, ...r })));
    }
    if (result.failures.length > 0 || (rule.waitsForWorking && result.kept_chats.length > 0)) return { kind: "partial", result };
    let endedWaits: EndedWait[] = [];
    // 先に移すのは取消だけなので（CLOSING_RULES の movesFirst）、ここで移すのは完了だけ
    if (body.to === "done") {
      try {
        endedWaits = await d.edits.closeDone(project, number);
      } catch (err) {
        result.failures.push({ kind: "state", name: TASK_STATE_LABELS[body.to], reason: errorMessage(err) });
        return { kind: "partial", result };
      }
    }
    if (body.to === null) s.tasks.update(t.id, NO_CLOSING_MARK);
    return { kind: "finished", kept_chats: result.kept_chats, ended_waits: endedWaits };
  };

  /** いまの回の前の片付けに、残り（消せなかったもの・残したチャット）があったか。やり直しても変わらない注意と、このあと移せた状態は数えない */
  const hadLeft = (taskId: number, to: "done" | "cancelled"): boolean => {
    const last = closingResultsOf(s.records.events.list(taskId), to).at(-1);
    return last !== undefined && (last.kept_chats.length > 0 || last.failures.some((f) => f.kind !== "state" && !isLastingFailure(f)));
  };

  /**
   * 結果をタスクの記録に残す。中身がなければ残さないが、前の片付けに残りがあれば、終えたこと（finished）を空の結果で残す
   * （残さないと、手で片付けたか残すと決めたあとも「消せませんでした」が最後の結果として出続ける）。
   * 書けなくても投げない（片付けは済んでいて、投げると終わりの処理が飛び、タスクがずっと片付け中になる）
   */
  const record = (t: TaskRow, to: ClosingBody["to"], result: ClosingResult, finished: boolean): void => {
    const closedTo = to ?? (t.state === "cancelled" ? "cancelled" : "done");
    try {
      if (!hasClosingContent(result) && !(finished && hadLeft(t.id, closedTo))) return;
      s.records.events.add(t.id, "user", { kind: "closing", to: closedTo, result });
    } catch (err) {
      s.log.warn("片付けの結果をタスクの記録に残せませんでした", err);
    }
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
      const now = s.tasks.byId(t.id) ?? t;
      // end の知らせで画面が取り直すので、その前に書く
      record(now, body.to, result, kept === null);
      s.closing.end(now, kept);
    }
  };
}
