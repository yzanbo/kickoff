// 1 件の画面の頼むボタンのうち、新しいチャットで始める分。作業場所がもう決まっているなら、作ってつないだあとに状態を移してすぐ始め、
// 新しいワークツリーなら、用意を待たずに予約する（いまあるチャットの予約（start.ts の reserveAfterMove）と同じ印を付け、取りやめたら頼む前へ戻す）
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import { reviewingSideOf } from "@shared/tasks/reviews";
import { isFixButton, recordsImplWorkplace, startButtonOf } from "@shared/tasks/startButtons";
import type { NewTaskChatBody, NewTaskChatResult } from "@shared/tasks/types";
import { implWorkplaceUnavailableMessage, matchesImplWorkplace, workplaceOfChat } from "@shared/tasks/workplace";
import { Conflict } from "@/foundation/core/errors";
import { requireWorktree } from "@/foundation/core/workplace/worktrees";
import type { TaskRow } from "./db/tasks";
import { requestMetaOf, taskRequestMeta } from "./requestMark";
import type { TaskStartDeps } from "./start";
import { cannotAskWith, type StartedMove } from "./startMoves";

export type TaskNewChatDeps = Pick<TaskStartDeps, "log" | "service" | "chats" | "edits" | "startChat" | "implWorkplace">;

export function createTaskNewChat(d: TaskNewChatDeps) {
  /**
   * 実装後レビューを新しいチャットで頼む前に、頼んだ作業場所が実装した作業場所かを確かめる（409）。
   * 送る直前の照らし合わせは信頼の確かめで待つ道でしか通らないので、信頼の有無にかかわらずチャットを作る前にここで断る。
   * このプロジェクトのワークツリーでない指定は、chat の newChat と同じ requireWorktree で先に断る（400 のまま）。本体のパスは本体として比べる（existingWorktree と同じ）
   */
  const requireReviewWorkplace = async (project: Project, task: TaskRow, body: NewTaskChatBody): Promise<void> => {
    if (body.new_worktree_branch !== undefined) throw new Conflict("レビューは実装した作業場所で始めます（新しいワークツリーでは始められません）");
    const found = await requireWorktree(project.repo_path, body.worktree_path);
    const impl = await d.implWorkplace(project, task);
    if (impl.kind === "unavailable") throw new Conflict(implWorkplaceUnavailableMessage(impl.reason));
    if (!matchesImplWorkplace({ worktree_path: found && !found.main ? found.path : null }, impl)) {
      throw new Conflict("実装した作業場所と異なるため、レビューを始められません");
    }
  };

  /**
   * 作業場所の決まった新しいチャットをつないだあと（最初の作業の前）に、押したボタンで移し、実装の作業場所を記録し、作業を頼まれたチャットにして
   * request（その依頼の番号）をいまの番号にし、レビューの回を始める。状態は読み直す（チャットを作っている間に変わって、そのボタンがもうなければ何もしない。
   * 送信待ちに入れた依頼は、いまの番号にならないので送る直前に外れる）。直すボタンはチャットを始める前に移してあるので、作業場所と作業を頼まれたチャットだけを決める
   * （作るまで分からないため。知らせは始めたあとにまとめて出す）。
   * 回は送信待ちに入らずに AI が始めるときだけここで始める（送信待ちに入ったら、送るときに依頼の印の onStart で始める）
   */
  const afterLink = async (project: Project, number: number, kind: TaskPromptKind, moved: boolean, queued: boolean, made: Chat, request: number): Promise<void> => {
    const workplace = workplaceOfChat(made);
    const implWorkplace = recordsImplWorkplace(kind) ? workplace : null;
    if (moved) {
      if (implWorkplace) await d.edits.recordImplWorkplace(project, number, implWorkplace, { silent: true });
      await d.edits.setWorker(project, number, made.id, request, { silent: true });
      return;
    }
    const current = d.service.require(project, number);
    const button = startButtonOf(current.state, kind);
    if (button === null) return;
    if (button.moveTo !== null) await d.edits.setState(project, number, button.moveTo, "user", { via: "start", chatId: made.id, request, ...(implWorkplace ? { implWorkplace } : {}) });
    else {
      if (implWorkplace) await d.edits.recordImplWorkplace(project, number, implWorkplace, { silent: true });
      await d.edits.setWorker(project, number, made.id, request);
    }
    const side = reviewingSideOf(button.moveTo ?? current.state);
    if (side !== null && !queued) await d.edits.reviews.begin(project, number, side, side === "impl" ? workplace : null);
  };

  /**
   * 新しいチャットで頼む（kind = 押したボタンの頼み方。いまの状態にそのボタンがなければ断る）。つなぐのは作ったあと・最初の作業の前（beforeRun）にし、
   * 最初の作業の文脈からタスクの中身が入るようにする。ボタンの移す先へは、送信待ちに入れたときも移す。直すボタンは先に移してから（直す範囲の ☑ が 0 件なら断る）
   * チャットを始め、始められなければ戻す。ほかのボタンは、作ったあと（afterLink）に移す。
   * 新しいワークツリーなら、どのボタンも、チャットを作ってから予約を置く前（beforeReserved）に移す（頼んだチャットの ID を、取りやめたら戻す印に入れるため）
   */
  return async (project: Project, number: number, body: NewTaskChatBody): Promise<NewTaskChatResult> => {
    const task = d.service.require(project, number);
    if (startButtonOf(task.state, body.kind) === null) throw new Conflict(cannotAskWith(task.state, body.kind));
    // ロック中の［続ける］は、チャットを作る前に断る
    d.edits.checkAsk(project, number);
    if (body.kind === "review") await requireReviewWorkplace(project, task, body);
    // 直すボタンは移すときに、ほかのボタンは作る前に依頼の番号を出す（いまの番号にするのは、つないだあと）。印の状態は、ボタンで移したあとの状態
    const fixStart = isFixButton(task.state, body.kind) ? d.edits.startMove(project, number, body.kind, "user", { chatId: null }) : null;
    const request = fixStart?.request ?? d.edits.reserveRequest(project, number);
    const state = fixStart?.row.state ?? startButtonOf(task.state, body.kind)?.moveTo ?? task.state;
    const gate = taskRequestMeta({ project_id: project.id, task_id: task.id, task_number: number, request_number: request, state, records_workplace: recordsImplWorkplace(body.kind), reserved: null });
    const moving: Promise<unknown>[] = [];
    const reserved: { move: StartedMove | null } = { move: null };
    let chat;
    try {
      chat = await d.startChat(project, {
        prompt: body.text,
        ...(body.new_worktree_branch !== undefined ? { newWorktree: { branch: body.new_worktree_branch, base: body.new_worktree_base ?? null } } : {}),
        worktreePath: body.worktree_path,
        ...(body.provider !== undefined ? { provider: body.provider } : {}),
        ...(body.options !== undefined ? { options: body.options } : {}),
        gate,
        beforeRun: (made, meta) => {
          d.chats.link(project, number, made.id, "user", false);
          moving.push(afterLink(project, number, body.kind, fixStart !== null, meta.queued, made, request));
        },
        beforeReserved: (made) => {
          d.chats.link(project, number, made.id, "user", false);
          // 先に移した直すボタンは、いったん戻してから移し直す（戻すものを、頼む前の状態にそろえる）
          if (fixStart) d.edits.undoStartMove(project, number, fixStart.undo);
          reserved.move = d.edits.startMove(project, number, body.kind, "user", { chatId: made.id, reserved: true });
          return requestMetaOf(project, body.kind, reserved.move, body.draft ?? null);
        },
      });
    } catch (err) {
      const started = reserved.move ?? fixStart;
      if (started) await d.edits.rollbackStartMove(project, number, started.undo).catch(() => undefined);
      throw err;
    }
    // 移せなくてもチャットはもう動いているので、断らずに残す（1 件の画面は移す前の状態のまま）
    await Promise.all(moving.map((p) => p.catch((err: unknown) => d.log.warn("頼んだタスクの状態を移せませんでした", err))));
    d.service.startDrafts.clear(task.id, body.kind);
    if (reserved.move) await d.edits.finishStartMove(project, d.service.require(project, number), null);
    else if (fixStart) await d.edits.finishStartMove(project, d.service.require(project, number), fixStart.cancel);
    return { chat, detail: await d.service.detail(project, number) };
  };
}
