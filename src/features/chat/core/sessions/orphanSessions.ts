// どのチャットも使っていない会話記録の一覧と片付け。
// Kickoff が覚えていない会話記録は、ターミナルで直接使った Claude Code の記録と見分けられないので自動では消さず、
// 日付・大きさ・最初の発言の一覧を出して、利用者が選んだものだけを Kickoff のゴミ箱（3 日）へ入れる
import type { ProviderId } from "@shared/settings/types";
import type { OrphanSession } from "@shared/trash/types";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import type { SessionsUsedElsewhere } from "./siblingSessions";
import type { TrashApi } from "@/features/trash/core/index";
import { sessionCompanion, sessionLabel, sessionRowDetails } from "./sessionTrash";
import { realPathLoose } from "@/foundation/core/system/paths";
import type { AgentProvider, SessionFileInfo } from "@/features/ai/core";

export interface OrphanSessionDeps {
  /** Kickoff の 1 回だけの問い合わせを動かす一時フォルダ（実体のパス。その作業フォルダの記録に kickoff_ask の印を付ける） */
  askDir?: string | null;
  store: Pick<ChatStoreDeps, "sessionUse" | "agentSessions" | "restoredSessions" | "db" | "trash">;
  providers: Record<ProviderId, AgentProvider>;
  trashBin: Pick<TrashApi, "putPath">;
  sessionsElsewhere: SessionsUsedElsewhere;
  /** 作業フォルダを含むプロジェクト（なければ null） */
  projectOfPath: (cwd: string) => number | null;
}

/** どのチャットも使っていない会話記録のファイル（Kickoff が覚えたもの = 片付けが拾うものと、ほかの Kickoff が使うものは除く） */
async function orphanFiles(deps: OrphanSessionDeps): Promise<(SessionFileInfo & { provider: ProviderId })[]> {
  const files: (SessionFileInfo & { provider: ProviderId })[] = [];
  const seen = new Set<string>();
  for (const [providerId, provider] of Object.entries(deps.providers) as [ProviderId, AgentProvider][]) {
    for (const info of (await provider.sessions?.list?.()) ?? []) {
      // 同じファイルを 2 回数えない（いくつものプロバイダーが同じ場所を読むとき）
      if (seen.has(info.file) || deps.store.agentSessions.has(info.sessionId)) continue;
      seen.add(info.file);
      files.push({ ...info, provider: providerId });
    }
  }
  const used = deps.store.sessionUse.held(files.map((f) => f.sessionId), { restored: false });
  const unused = files.filter((f) => !used.has(f.sessionId));
  const elsewhere = deps.sessionsElsewhere(unused.map((f) => f.sessionId));
  // 使っているかが分からないものは、選べる一覧に出さない
  return elsewhere === "unreadable" ? [] : unused.filter((f) => !elsewhere.has(f.sessionId));
}

/** 一覧（新しい順） */
export async function listOrphanSessions(deps: OrphanSessionDeps): Promise<OrphanSession[]> {
  return (await orphanFiles(deps)).map((f) => ({
    session_id: f.sessionId,
    provider: f.provider,
    size: f.size,
    modified_at: f.modifiedAt,
    cwd: f.cwd,
    first_prompt: f.firstPrompt,
    project_id: f.cwd ? deps.projectOfPath(f.cwd) : null,
    kickoff_ask: Boolean(deps.askDir && f.cwd && realPathLoose(f.cwd) === deps.askDir),
  }));
}

/** 選んだものをゴミ箱へ入れる（調べ直して、まだどのチャットも使っていないものだけ）。入れた数を返す */
export async function trashOrphanSessions(deps: OrphanSessionDeps, sessionIds: string[]): Promise<number> {
  const wanted = new Set(sessionIds);
  let trashed = 0;
  for (const f of await orphanFiles(deps)) {
    if (!wanted.has(f.sessionId)) continue;
    await deps.trashBin.putPath(f.file, { projectId: f.cwd ? deps.projectOfPath(f.cwd) : null, kind: "session", label: sessionLabel(f.firstPrompt), companions: [sessionCompanion(f.file)], details: sessionRowDetails({ session_id: f.sessionId, provider: f.provider, cwd: f.cwd }, "picked") });
    // 一度戻した会話を、利用者がまた片付けた
    deps.store.restoredSessions.forget(f.sessionId);
    trashed++;
  }
  return trashed;
}
