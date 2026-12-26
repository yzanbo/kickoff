// チャットのゴミ箱設定（消したチャット・プロジェクトの片付け手順とタイトル・プロジェクト引きの登録。index.ts から抽出）
import path from "node:path";
import { chatTitlesOf } from "./db/chatTitles";
import { FileSnapshots } from "./snapshots/fileSnapshots";
import { chatTrashKinds, type ChatPurgeDeps, type ChatTrashKindDeps } from "./sessions/chatTrash";
import { projectTrashKind, type ProjectPurgeStep } from "./sessions/projectTrash";
import { createSessionRemover, type SessionRemoverDeps } from "./sessions/sessionRemover";
import { sweepSessionRecords, sweepUnusedSessions, type SessionSweepDeps } from "./sessions/sessionTrash";
import { sessionTrashKind } from "./sessions/sessionTrashKind";
import type { SessionsUsedElsewhere } from "./sessions/siblingSessions";
import type { AgentProvider, SessionDisposer } from "@/features/ai/core/index";
import type { ProviderId } from "@shared/settings/types";
import type { ChatStoreDeps } from "./stores";
import { heldCleanup } from "./storage/heldCleanup";
import { trashedRecordBytes } from "./storage/recordSizes";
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
  clock: ChatPurgeDeps["clock"];
  remembered: ChatPurgeDeps["remembered"];
  sessionsElsewhere?: SessionsUsedElsewhere;
  fileSnapshots: FileSnapshots | null;
  titlesOf: ReturnType<typeof chatTitlesOf>;
  runner: ChatTrashKindDeps["runner"];
}): { onChatsPurged: (fn: (ids: number[]) => void | Promise<void>) => void; addProjectPurgeStep: (step: ProjectPurgeStep) => void; holdSnapshotSweep: () => () => Promise<void> } {
  const { trash: trashBin, store, providers, disposer, now, log, attachments, clock, remembered, sessionsElsewhere, fileSnapshots, titlesOf, runner } = input;
  const remover = createSessionRemover({ store, providers, disposer, sessionsElsewhere, now, log });
  // ゴミ箱の片付けのたびに: 消し残した一時の会話を消す → どのチャットからも使われなくなった会話をゴミ箱へ → 余った覚えを消す（ほかの Kickoff を調べられない組み立てでは、会話を片付けない）
  trashBin.addSweepStep(() => disposer.sweep());
  if (sessionsElsewhere) {
    const sweep: SessionSweepDeps = { store, providers, disposer, remover, trashBin, sessionsElsewhere, now, warn: (message) => log.warn(message) };
    trashBin.addSweepStep(() => sweepUnusedSessions(sweep));
    trashBin.addSweepStep(() => sweepSessionRecords(sweep));
  }
  // 控えに戻すと、乗り換える前の会話記録をまた使うことがある。控えのあとにゴミ箱へ入れていたら、元の場所を教えて戻させる（記録と同じ名前のフォルダも）
  trashBin.repairSources.useOrphanHomes((name) => {
    const id = name.replace(/\.jsonl$/, "");
    const session = store.agentSessions.get(id);
    const file = session && store.sessionUse.isHeld(id) ? providers[session.provider].sessions?.fileOf?.(id, session.cwd) : undefined;
    return file ? path.join(path.dirname(file), name) : null;
  });
  const purged: ((chatIds: number[]) => void | Promise<void>)[] = [];
  const purgeDeps: ChatTrashKindDeps = {
    store,
    runner,
    remover,
    attachments,
    clock,
    remembered,
    // 1 つが失敗してもほかの後片付けは続ける
    onPurged: async (ids) => {
      for (const fn of purged) await Promise.resolve().then(() => fn(ids)).catch(() => {});
    },
  };
  const snapshotSweep = heldCleanup(async () => fileSnapshots?.sweep());
  purged.push(snapshotSweep.run);
  const projectPurgeSteps: ProjectPurgeStep[] = [];
  for (const def of [sessionTrashKind({ store, remover, now }), ...chatTrashKinds(trashBin, purgeDeps), projectTrashKind(trashBin, purgeDeps, projectPurgeSteps)]) trashBin.registerKind(def);
  trashBin.useChats({ titlesOf, projectOf: (chatId) => store.chats.get(chatId)?.project_id ?? null, nestedItems: (itemId) => store.chats.trashedBelow(itemId).map((c) => c.trashed_with), recordBytes: (m) => trashedRecordBytes(store.chats, m), holdCleanup: snapshotSweep.hold });
  return {
    onChatsPurged: (fn) => void purged.push(fn),
    addProjectPurgeStep: (step) => void projectPurgeSteps.push(step),
    holdSnapshotSweep: snapshotSweep.hold,
  };
}
