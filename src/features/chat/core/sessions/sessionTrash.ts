// Kickoff が作った AI の会話のうち、どのチャットからも使われなくなったものを、毎時の片付けで Kickoff のゴミ箱（3 日）へ入れる（チャットの削除・巻き戻しなどの漏れを拾う）。
// Claude は会話記録のファイルをゴミ箱へ移し、正式な消し方のある AI は、会話を元の場所に置いたまま行だけを入れる。
// 前からある会話記録（覚えていないもの）は、ターミナルで直接使ったものと見分けられないので触らない（利用者が選ぶ一覧 orphanSessions.ts から片付ける）
import type { ProviderId } from "@shared/settings/types";
import type { SessionTrashCause, SessionTrashDetails } from "@shared/trash/types";
import { errorMessage } from "@shared/foundation/errors";
import { tx } from "@/foundation/core/db/tx";
import type { AgentSessionRow } from "@/features/chat/core/db/agentSessions";
import type { SessionTrash } from "@/features/chat/core/sessionSwitch";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import type { TrashApi } from "@/features/trash/core/index";
import { removalBudget, type AgentProvider, type RemovalBudget, type SessionDisposer } from "@/features/ai/core";
import type { SessionRemover } from "./sessionRemover";
import type { SessionsUsedElsewhere } from "./siblingSessions";

/** 覚えてからこれだけたったものだけを見る（作ったばかりで、まだチャット・記録に書いていないものを片付けないように） */
export const SESSION_SWEEP_GRACE_MS = 60 * 60 * 1000;
/** 戻した会話が AI の側にまだあるかの確かめは、1 件につき 1 日 1 回 */
const RESTORED_CHECK_MS = 24 * 60 * 60 * 1000;
/** 1 回の片付けで確かめる、戻した会話の数 */
const RESTORED_CHECK_LIMIT = 20;

/** どの会話でもない ID */
const NO_SESSION = "-";

export interface SessionSweepDeps {
  store: Pick<ChatStoreDeps, "db" | "sessionUse" | "agentSessions" | "sessionSources" | "restoredSessions" | "cleanupHealth">;
  providers: Record<ProviderId, AgentProvider>;
  disposer: Pick<SessionDisposer, "canRemove" | "labels" | "exists">;
  remover: Pick<SessionRemover, "settle" | "isRemoving">;
  trashBin: Pick<TrashApi, "putPath" | "addRecord">;
  /** ほかの Kickoff（製品版と開発版）が使っているセッション（それは片付けず、覚えからだけ外す） */
  sessionsElsewhere: SessionsUsedElsewhere;
  now(): number;
  warn(message: string): void;
}

/** 会話記録と同じ名前のフォルダ（Claude Code がサブエージェントの記録などを置く。記録と一緒にゴミ箱へ入れる） */
export const sessionCompanion = (file: string): string => file.replace(/\.jsonl$/, "");

/** ゴミ箱の一覧に出す名前（最初の発言か題名があれば添える） */
export function sessionLabel(title: string | null | undefined): string {
  if (!title) return "会話記録";
  const line = title.split("\n")[0];
  return `会話記録「${line.length > 40 ? `${line.slice(0, 40)}…` : line}」`;
}

/** 会話記録の行の覚え書き */
export const sessionRowDetails = (session: { session_id: string; provider: ProviderId; cwd: string | null }, cause: SessionTrashCause): SessionTrashDetails => ({
  session_id: session.session_id,
  provider: session.provider,
  ...(session.cwd ? { cwd: session.cwd } : {}),
  cause,
});

/** 新しい会話に乗り換えたチャットの、古い会話記録のファイルをゴミ箱へ入れる（ほかの Kickoff が使っているか、使っているかが分からなければ残す） */
export function switchedSessionTrash(deps: { store: Pick<ChatStoreDeps, "projects">; trashBin: Pick<TrashApi, "putPath">; sessionsElsewhere?: SessionsUsedElsewhere }): SessionTrash {
  return async (sessionId, file, { chat, label }) => {
    const elsewhere = deps.sessionsElsewhere?.([sessionId]);
    if (elsewhere === "unreadable" || (elsewhere && elsewhere.size > 0)) return;
    const cwd = chat.worktree_path ?? deps.store.projects.get(chat.project_id)?.repo_path ?? null;
    await deps.trashBin.putPath(file, { projectId: chat.project_id, label, kind: "session", companions: [sessionCompanion(file)], details: sessionRowDetails({ session_id: sessionId, provider: chat.provider, cwd }, "switched") });
  };
}

/** 使われなくなった会話をゴミ箱へ入れて忘れる。入れた数を返す（1 件の失敗では止めない） */
export async function sweepUnusedSessions(deps: SessionSweepDeps): Promise<number> {
  const { store } = deps;
  const candidates = store.agentSessions.olderThan(new Date(deps.now() - SESSION_SWEEP_GRACE_MS).toISOString());
  const used = store.sessionUse.held(candidates.map((row) => row.session_id));
  const unused = candidates.filter((row) => !used.has(row.session_id));
  // 候補がなければ相手の DB を読まない。読めないと覚えている間だけは、読めるようになったかを、どの会話でもない ID で確かめる
  if (unused.length === 0 && !store.cleanupHealth.get("sibling")) return 0;
  const elsewhere = deps.sessionsElsewhere(unused.length > 0 ? unused.map((row) => row.session_id) : [NO_SESSION]);
  store.cleanupHealth.note("sibling", elsewhere === "unreadable" ? "sibling_unreadable" : null, new Date(deps.now()).toISOString());
  // 使っているかが分からないあいだは、覚えを残して次に回す
  if (elsewhere === "unreadable") return 0;
  // もうゴミ箱の行で待っているものは、その行が片付ける（2 行目を足さない）
  const awaiting = store.sessionUse.awaiting(unused.map((row) => row.session_id));
  let trashed = 0;
  const inPlace = new Map<ProviderId, AgentSessionRow[]>();
  for (const row of unused) {
    if (deps.remover.isRemoving(row.session_id)) continue;
    if (elsewhere.has(row.session_id) || awaiting.has(row.session_id)) store.agentSessions.forget(row.session_id);
    else if (deps.disposer.canRemove(row.provider)) inPlace.set(row.provider, [...(inPlace.get(row.provider) ?? []), row]);
    else if (await trashFile(deps, row)) trashed++;
  }
  for (const [provider, rows] of inPlace) trashed += await addRows(deps, provider, rows);
  return trashed;
}

/** 会話記録のファイルをゴミ箱へ移して忘れる（ファイルがもうなければ、忘れるだけ） */
async function trashFile(deps: SessionSweepDeps, row: AgentSessionRow): Promise<boolean> {
  const sessionInfo = deps.providers[row.provider]?.sessions?.info;
  if (!sessionInfo) return false;
  try {
    const info = await sessionInfo(row.session_id, [row.cwd]);
    if (!info) {
      deps.remover.settle(row.session_id, row.project_id);
      return false;
    }
    await deps.trashBin.putPath(info.file, { projectId: row.project_id, kind: "session", label: sessionLabel(info.firstPrompt), companions: [sessionCompanion(info.file)], details: sessionRowDetails(row, "unused") });
    deps.store.agentSessions.forget(row.session_id);
    return true;
  } catch (e) {
    deps.warn(`[session] ${row.provider} の会話 ${row.session_id} をゴミ箱へ入れられませんでした: ${errorMessage(e)}`);
    return false;
  }
}

/** 会話を元の場所に置いたまま、ゴミ箱の行だけを入れる。行を足すのと忘れるのは 1 つの取引（覚えが残ると、戻したあとでまた片付ける） */
async function addRows(deps: SessionSweepDeps, provider: ProviderId, rows: AgentSessionRow[]): Promise<number> {
  const { store } = deps;
  const titles = await deps.disposer.labels(provider, rows.map((row) => row.session_id));
  return tx(store.db, () => {
    // 名前を聞いている間に使われたもの・消し始めたものは、次に回す
    const used = store.sessionUse.held(rows.map((row) => row.session_id));
    const waiting = rows.filter((row) => !used.has(row.session_id) && !deps.remover.isRemoving(row.session_id) && store.agentSessions.has(row.session_id));
    for (const row of waiting) {
      deps.trashBin.addRecord({ project_id: row.project_id, kind: "session", label: sessionLabel(titles.get(row.session_id)), details: { ...sessionRowDetails(row, "unused"), in_place: true } });
      store.agentSessions.forget(row.session_id);
    }
    return waiting.length;
  });
}

/** 余った覚えの片付け: AI の側で消えた「戻した会話」の覚えと、もう片付いた会話の写し元の覚えを消す */
export async function sweepSessionRecords(deps: SessionSweepDeps): Promise<void> {
  const { store } = deps;
  const now = deps.now();
  const budgets = new Map<ProviderId, RemovalBudget>();
  for (const { session_id: id, provider } of store.restoredSessions.toCheck(new Date(now - RESTORED_CHECK_MS).toISOString(), RESTORED_CHECK_LIMIT)) {
    // CLI が答えないときに、後ろのゴミ箱の片付けを待たせない（聞かなかったものは、次の片付けで聞く）
    const budget = budgets.get(provider) ?? removalBudget(deps.now);
    budgets.set(provider, budget);
    if (!budget.open()) continue;
    // 調べられない・分からないものは、まだあるものとして守る
    const exists = await deps.disposer.exists(provider, id);
    budget.note(exists === null ? { kind: "kept", reason: "timeout" } : { kind: "gone" });
    if (exists !== false) store.restoredSessions.checked(id, new Date(now).toISOString());
    else {
      store.restoredSessions.forget(id);
      deps.remover.settle(id, null);
    }
  }
  const copies = store.sessionSources.olderThan(new Date(now - SESSION_SWEEP_GRACE_MS).toISOString());
  const owned = new Set([...store.sessionUse.held(copies), ...store.sessionUse.awaiting(copies)]);
  for (const id of copies) if (!owned.has(id) && !store.agentSessions.has(id)) deps.remover.settle(id, null);
}
