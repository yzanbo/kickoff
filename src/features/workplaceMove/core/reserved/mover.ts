// 予約した作業場所を用意して移る（chat の登録先 ReservedMover の実装）。作る・持っていく・戻すは run.ts・cleanup.ts、移すのは move.ts をそのまま使う
import { errorMessage } from "@shared/foundation/errors";
import type { ReservationFix } from "@shared/chat/reservation";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { ReservedMoveError, workdirOf, type ReservedMover, type ReservedStop } from "@/features/chat/core/index";
import type { WorkplaceMover, WorkplaceMoveSteps } from "@/features/workplaceMove/core/move";
import { existingPlace, type WorkplaceUserMoveDeps } from "@/features/workplaceMove/core/userMove";
import { NotFound } from "@/foundation/core/errors";
import { cleanupWork } from "./cleanup";
import { planReservedMove } from "./plan";
import { makeSteps } from "./run";
import { readWork } from "./work";

export interface ReservedMoverDeps extends WorkplaceUserMoveDeps {
  mover: Pick<WorkplaceMover, "move" | "placeNewChat">;
  /** いまの予約の元（待つ間に、元のブランチの名前が変わることがある） */
  baseOf(chatId: number): ReturnType<Parameters<typeof makeSteps>[1]["base"]> | undefined;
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
      /** 失敗したら［やり直す］で直せる所 */
      let fix: ReservationFix | null = null;
      let steps: WorkplaceMoveSteps = {};
      try {
        if (to.kind === "new" && to.branch !== null && to.path !== null) {
          let ready = false;
          const making = makeSteps(
            deps,
            { chat, project, branch: to.branch, folder: to.path, base: () => deps.baseOf(chat.id) ?? to.base, onlyNew: to.base?.kind !== "checkout", fromDir: workdirOf(chat, project), carry: move.carry },
            {
              signal,
              leave: () => signal.reason === ("shutdown" satisfies ReservedStop),
              save: (work) => {
                ready = work?.ready ?? ready;
                save({ stage: work?.ready ? "made" : "making", work: work && { ...work } });
              },
            },
          );
          const before = () =>
            making.before().catch((e: unknown) => {
              fix = ready ? "carry" : "name";
              throw e;
            });
          steps = { ...making, before };
        } else {
          fix = "target";
          await existingPlace(deps, project, to.path);
          fix = null;
        }
        // 殻がもう作業中として数えているので、作業中かは見ない
        const all: WorkplaceMoveSteps = { ...steps, check: false, confirm: lock, along: writeMoved, committed: movedCommitted };
        if (move.new_chat) await deps.mover.placeNewChat(chat.id, to.path, all);
        else await deps.mover.move(chat.id, { worktreePath: to.path, reason: "user" }, all);
      } catch (e) {
        throw fix === null ? e : new ReservedMoveError(errorMessage(e), fix);
      }
    },

    async cleanup(chat, move) {
      const work = readWork(move.work);
      return work === null ? { note: null, done: true } : cleanupWork(deps, projectOf(chat), work, chat.id);
    },
  };
}
