// チャットのゴミ箱設定（消したチャット・プロジェクトの片付け手順とタイトル・プロジェクト引きの登録。index.ts から抽出）
import { chatTitlesOf } from "./db/chatTitles";
import { FileSnapshots } from "./snapshots/fileSnapshots";
import { chatTrashKinds, type ChatPurgeDeps } from "./sessions/chatTrash";
import { projectTrashKind, type ProjectPurgeStep } from "./sessions/projectTrash";
import { createSessionRemover, type SessionRemoverDeps } from "./sessions/sessionRemover";
import { sweepSessionRecords, sweepUnusedSessions, type SessionSweepDeps } from "./sessions/sessionTrash";
import { sessionTrashKind } from "./sessions/sessionTrashKind";
import type { SessionsUsedElsewhere } from "./sessions/siblingSessions";
import type { AgentProvider, SessionDisposer } from "@/features/ai/core/index";
import type { ProviderId } from "@shared/settings/types";
import type { ChatStoreDeps } from "./stores";
import type { TrashApi } from "@/features/trash/core/index";

/** チャットとプロジェクトのゴミ箱・定期掃除・完全に消したときの後始末フックを組む */
export function setupChatTrash(input: {
  trash: TrashApi;
  store: ChatStoreDeps;
  providers: Record<ProviderId, AgentProvider>;
  disposer: SessionDisposer;
  now(): number;
  log: SessionRemoverDeps["log"];
  attachments: ChatPurgeDeps["attachments"];
  remembered: ChatPurgeDeps["remembered"];
  sessionsElsewhere?: SessionsUsedElsewhere;
  fileSnapshots: FileSnapshots | null;
  titlesOf: ReturnType<typeof chatTitlesOf>;
}): { onChatsPurged: (fn: (ids: number[]) => void | Promise<void>) => void; addProjectPurgeStep: (step: ProjectPurgeStep) => void } {
  const { trash: trashBin, store, providers, disposer, now, log, attachments, remembered, sessionsElsewhere, fileSnapshots, titlesOf } = input;
  const remover = createSessionRemover({ store, providers, disposer, sessionsElsewhere, now, log });
  // ゴミ箱の片付けのたびに: 消し残した一時の会話を消す → どのチャットからも使われなくなった会話をゴミ箱へ → 余った覚えを消す（ほかの Kickoff を調べられない組み立てでは、会話を片付けない）
  trashBin.addSweepStep(() => disposer.sweep());
  if (sessionsElsewhere) {
    const sweep: SessionSweepDeps = { store, providers, disposer, remover, trashBin, sessionsElsewhere, now, warn: (message) => log.warn(message) };
    trashBin.addSweepStep(() => sweepUnusedSessions(sweep));
    trashBin.addSweepStep(() => sweepSessionRecords(sweep));
  }
  const purged: ((chatIds: number[]) => void | Promise<void>)[] = [];
  const purgeDeps: ChatPurgeDeps = {
    store,
    remover,
    attachments,
    remembered,
    // 1 つが失敗してもほかの後片付けは続ける
    onPurged: async (ids) => {
      for (const fn of purged) await Promise.resolve().then(() => fn(ids)).catch(() => {});
    },
  };
  if (fileSnapshots) purged.push(() => fileSnapshots.sweep());
  const projectPurgeSteps: ProjectPurgeStep[] = [];
  for (const def of [sessionTrashKind({ store, remover, now }), ...chatTrashKinds(purgeDeps), projectTrashKind(trashBin, purgeDeps, projectPurgeSteps)]) trashBin.registerKind(def);
  trashBin.useChats({ titlesOf, projectOf: (chatId) => store.chats.get(chatId)?.project_id ?? null });
  return {
    onChatsPurged: (fn) => void purged.push(fn),
    addProjectPurgeStep: (step) => void projectPurgeSteps.push(step),
  };
}
