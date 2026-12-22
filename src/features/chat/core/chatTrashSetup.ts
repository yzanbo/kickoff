// チャットのゴミ箱設定（消したチャット・プロジェクトの片付け手順とタイトル・プロジェクト引きの登録。index.ts から抽出）
import path from "node:path";
import { chatTitlesOf } from "./db/chatTitles";
import { FileSnapshots } from "./snapshots/fileSnapshots";
import { chatTrashKinds, type ChatPurgeDeps } from "./sessions/chatTrash";
import { projectTrashKind, type ProjectPurgeStep } from "./sessions/projectTrash";
import { sweepUnusedSessions } from "./sessions/sessionTrash";
import type { SessionsUsedElsewhere } from "./sessions/siblingSessions";
import type { AgentProvider } from "@/features/ai/core/index";
import type { ProviderId } from "@shared/settings/types";
import type { ChatStoreDeps } from "./stores";
import type { TrashApi } from "@/features/trash/core/index";

/** チャットとプロジェクトのゴミ箱・定期掃除・完全に消したときの後始末フックを組む */
export function setupChatTrash(input: {
  trash: TrashApi;
  store: ChatStoreDeps;
  providers: Record<ProviderId, AgentProvider>;
  attachments: ChatPurgeDeps["attachments"];
  clock: ChatPurgeDeps["clock"];
  remembered: ChatPurgeDeps["remembered"];
  sessionsElsewhere?: SessionsUsedElsewhere;
  fileSnapshots: FileSnapshots | null;
  titlesOf: ReturnType<typeof chatTitlesOf>;
}): { onChatsPurged: (fn: (ids: number[]) => void | Promise<void>) => void; addProjectPurgeStep: (step: ProjectPurgeStep) => void } {
  const { trash: trashBin, store, providers, attachments, clock, remembered, sessionsElsewhere, fileSnapshots, titlesOf } = input;
  // Kickoff が作ったセッションのうち、どのチャットからも使われなくなったものの会話記録を、ゴミ箱の片付けのたびにゴミ箱へ（ほかの Kickoff を調べられないときは片付けない）
  if (sessionsElsewhere) trashBin.addSweepStep(() => sweepUnusedSessions({ store, providers, trashBin, sessionsElsewhere }));
  // 控えに戻すと、乗り換える前の会話記録をまた使うことがある。控えのあとにゴミ箱へ入れていたら、元の場所を教えて戻させる（記録と同じ名前のフォルダも）
  trashBin.repairSources.useOrphanHomes((name) => {
    const id = name.replace(/\.jsonl$/, "");
    const session = store.agentSessions.get(id);
    const file = session && store.events.sessionInUse(id) ? providers[session.provider].sessions?.fileOf?.(id, session.cwd) : undefined;
    return file ? path.join(path.dirname(file), name) : null;
  });
  const purged: ((chatIds: number[]) => void | Promise<void>)[] = [];
  const purgeDeps: ChatPurgeDeps = {
    store,
    providers,
    attachments,
    clock,
    remembered,
    sessionsElsewhere,
    // 1 つが失敗してもほかの後片付けは続ける
    onPurged: async (ids) => {
      for (const fn of purged) await Promise.resolve().then(() => fn(ids)).catch(() => {});
    },
  };
  if (fileSnapshots) purged.push(() => fileSnapshots.sweep());
  const projectPurgeSteps: ProjectPurgeStep[] = [];
  for (const def of [...chatTrashKinds(trashBin, purgeDeps), projectTrashKind(trashBin, purgeDeps, projectPurgeSteps)]) trashBin.registerKind(def);
  trashBin.useChats({ titlesOf, projectOf: (chatId) => store.chats.get(chatId)?.project_id ?? null, nestedCount: (itemId) => store.chats.trashedBelow(itemId).length });
  return {
    onChatsPurged: (fn) => void purged.push(fn),
    addProjectPurgeStep: (step) => void projectPurgeSteps.push(step),
  };
}
