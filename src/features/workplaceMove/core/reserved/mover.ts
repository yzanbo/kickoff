// 予約した作業場所を用意して移る（chat の登録先 ReservedMover の実装）。作る・持っていく・戻すは run.ts・cleanup.ts、移すのは move.ts をそのまま使う
import fs from "node:fs";
import { errorMessage } from "@shared/foundation/errors";
import type { CarrySkipped } from "@shared/chat/chatEvent";
import type { MoveReservation, ReservationFix } from "@shared/chat/reservation";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { ReservedMoveError, workdirOf, type ChatRunPort, type ChatStoreDeps, type ReservedMover, type ReservedStop } from "@/features/chat/core/index";
import type { WorkplaceMover, WorkplaceMoveSteps } from "@/features/workplaceMove/core/move";
import { baseAtMove } from "@/features/workplaceMove/core/moveBase";
import type { WorkplaceMoveInput } from "@/features/workplaceMove/core/moveChats";
import { busyChatsIn, terminalLabel } from "@/features/workplaceMove/core/target";
import { existingPlace, runningTerminals, type WorkplaceUserMoveDeps } from "@/features/workplaceMove/core/userMove";
import { NotFound } from "@/foundation/core/errors";
import { cleanupForRetry, cleanupWork, leaveWork } from "./cleanup";
import { planReservedMove } from "./plan";
import { makeSteps } from "./run";
import { readWork } from "./work";

export interface ReservedMoverDeps extends WorkplaceUserMoveDeps {
  store: Pick<ChatStoreDeps, "chats" | "projects" | "events">;
  mover: Pick<WorkplaceMover, "move" | "placeNewChat">;
  runner: Pick<ChatRunPort, "isBusy" | "isUnplaced">;
  /** いまの予約の元（待つ間に、元のブランチの名前が変わることがある） */
  baseOf(chatId: number): ReturnType<Parameters<typeof makeSteps>[1]["base"]> | undefined;
}

/** 変更を持っていく予約なのに、持っていかない理由（持っていくなら null）。待つ間に場所が変わっていたら、いまの場所の変更は、選んだときに見ていたものではない */
function carrySkip(chat: Chat, move: MoveReservation, fromDir: string): CarrySkipped | null {
  if (!move.carry) return null;
  if (chat.worktree_path !== move.from) return "moved";
  return fs.existsSync(fromDir) ? null : "missing";
}

export function createReservedMover(deps: ReservedMoverDeps): ReservedMover {
  const projectOf = (chat: Chat): Project => {
    const project = deps.store.projects.get(chat.project_id);
    if (!project) throw new NotFound("プロジェクトが見つかりません");
    return project;
  };

  return {
    plan: (project, chat, body, retry) => planReservedMove(deps, project, chat, body, retry),

    async run(chat, move, { signal, save, lock, writeMoved, movedCommitted }) {
      const project = projectOf(chat);
      const { to } = move;
      const fromDir = workdirOf(chat, project);
      /** 失敗したら［やり直す］で直せる所 */
      let fix: ReservationFix | null = null;
      let steps: WorkplaceMoveSteps = {};
      const input: WorkplaceMoveInput = { worktreePath: to.path, reason: "user" };
      try {
        if (to.kind === "new" && to.branch !== null && to.path !== null) {
          let ready = false;
          /** 作りかけの情報を行に残している（あとでもう一度片付ける） */
          let held = false;
          const skipped = carrySkip(chat, move, fromDir);
          if (skipped !== null) input.carrySkipped = skipped;
          const { base, gone } = await baseAtMove(project.repo_path, to.base, to.base_sha);
          if (gone !== null) input.baseGone = gone;
          const making = makeSteps(
            deps,
            {
              chat,
              project,
              branch: to.branch,
              folder: to.path,
              base: () => (gone === null ? (deps.baseOf(chat.id) ?? to.base) : base),
              onlyNew: to.base?.kind !== "checkout",
              fromDir,
              carry: move.carry && skipped === null,
            },
            {
              signal,
              leave: () => signal.reason === ("shutdown" satisfies ReservedStop),
              save: (work) => {
                ready = work?.ready ?? ready;
                held = work !== null;
                save({ stage: work?.ready ? "made" : "making", work: work && { ...work } });
              },
            },
          );
          const before = () =>
            making.before().catch((e: unknown) => {
              fix = ready ? "carry" : "name";
              throw e;
            });
          // 残したまま終えたものは、会話に残す（いまあるチャットは move が残す。行の理由は、やり直すか、やめると消える）
          const undo = async () => {
            const note = await making.undo();
            if (move.new_chat && note !== null && !held) deps.store.events.add(chat.id, { type: "notice", message: note, leftover: true });
            return note;
          };
          steps = { ...making, before, undo };
        } else {
          fix = "target";
          await existingPlace(deps, project, to.path);
          fix = null;
        }
        // 殻がもう作業中として数えているので、作業中かは見ない
        const all: WorkplaceMoveSteps = { ...steps, check: false, confirm: lock, along: writeMoved, committed: movedCommitted };
        if (move.new_chat) await deps.mover.placeNewChat(chat.id, to.path, all);
        else {
          const running = runningTerminals(deps, fromDir, project.id).map(terminalLabel);
          const busy = busyChatsIn(deps.store, deps.runner, project.id, chat.id, to.kind === "new" ? undefined : to.path);
          await deps.mover.move(chat.id, { ...input, running, busy }, all);
        }
      } catch (e) {
        throw fix === null ? e : new ReservedMoveError(errorMessage(e), fix);
      }
    },

    async cleanup(chat, move, retry = false) {
      const work = readWork(move.work);
      if (work === null) return { note: null, done: true };
      return retry ? cleanupForRetry(deps, projectOf(chat), work, move.to.branch, chat.id) : cleanupWork(deps, projectOf(chat), work, chat.id);
    },

    async leave(chat, move) {
      const work = readWork(move.work);
      return `作りかけを片付けずに、予約を外しました${work === null ? "" : `。${await leaveWork(projectOf(chat).repo_path, work)}`}`;
    },
  };
}
