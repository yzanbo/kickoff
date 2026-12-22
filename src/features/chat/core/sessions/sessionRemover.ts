// 使われなくなった AI の会話を本当に消す（ゴミ箱の行・チャットの削除のどちらも、ここを通る）。
// 判定（sessionUse.ts・siblingSessions.ts）と、消す命令（ai の SessionDisposer。Claude は会話記録のファイルを消す）をつなぎ、消えたら覚えを外す
import fs from "node:fs/promises";
import type { ProviderId } from "@shared/settings/types";
import type { SessionKeptReason } from "@shared/trash/types";
import { errorMessage } from "@shared/foundation/errors";
import { tx } from "@/foundation/core/db/tx";
import { removalBudget, type AgentProvider, type RemovalBudget, type SessionDisposer, type SessionRemoveResult } from "@/features/ai/core";
import type { PurgeContext } from "@/features/trash/core/index";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import type { SessionsUsedElsewhere } from "./siblingSessions";

/** 消す会話（cwds は動かした作業フォルダの候補。Claude の会話記録の場所を探す） */
export interface SessionToRemove {
  id: string;
  provider: ProviderId;
  projectId: number | null;
  cwds: string[];
}

export interface SessionRemoverDeps {
  store: Pick<ChatStoreDeps, "db" | "sessionUse" | "sessionSources" | "agentSessions" | "cleanupHealth">;
  providers: Record<ProviderId, AgentProvider>;
  disposer: Pick<SessionDisposer, "canRemove" | "remove">;
  /** ほかの Kickoff（製品版と開発版）が使っている会話（省けば、ほかの Kickoff はない） */
  sessionsElsewhere?: SessionsUsedElsewhere;
  now(): number;
  log: { info(message: string): void; warn(message: string): void };
}

/** 1 件を試した結果（reason は消せずに残った理由。消えた・使われていたなら null） */
interface Attempt {
  gone: boolean;
  reason: SessionKeptReason | null;
}

/** まとめて消すものの読み方（id = 指す会話。なければ null / provider = 上限を付ける AI。付けないなら null） */
interface ItemReaders<T> {
  id(item: T): string | null;
  provider(item: T): ProviderId | null;
}

export type SessionRemover = ReturnType<typeof createSessionRemover>;

export function createSessionRemover(deps: SessionRemoverDeps) {
  const { store, disposer } = deps;
  const elsewhere = (ids: string[]) => deps.sessionsElsewhere?.(ids) ?? new Set<string>();
  const usedElsewhere = (ids: string[]): boolean => {
    const found = elsewhere(ids);
    return found === "unreadable" || found.size > 0;
  };

  // いま消しているまとまりの会話（count: 重なったまとまりに同じ会話があることもあるので、数で持つ / gone: もう消えた）
  const removing = new Map<string, { count: number; gone: boolean }>();
  const mark = (ids: Iterable<string>, by: 1 | -1): void => {
    for (const id of ids) {
      const { count, gone } = removing.get(id) ?? { count: 0, gone: false };
      if (count + by > 0) removing.set(id, { count: count + by, gone });
      else removing.delete(id);
    }
  };

  /**
   * 写し元の覚えでつながる会話（写した元・写した先・同じ元を写したもの）が、どこかで使われているか。
   * ゴミ箱の行で待っているものは、まだ「元に戻す」ができるので使われているとみなす。ただし、一緒に消しているものは数えない（互いを待って、どちらも消えなくなる）。
   * 覚えにだけある会話も、次の片付けでゴミ箱の行になって「元に戻す」ができるので数える。写し元は数えない（id の行が守っている間は行にならず、互いを待つ）
   */
  const relativesInUse = (id: string): boolean => {
    const sources = store.sessionSources.sourcesOf(id).map((s) => s.source_id);
    const relatives = [...new Set([...sources, ...store.sessionSources.copiesOf([id, ...sources])])].filter((other) => other !== id);
    if (relatives.length === 0) return false;
    const awaiting = [...store.sessionUse.awaiting(relatives)].some((other) => !removing.has(other));
    const remembered = relatives.some((other) => !sources.includes(other) && !removing.has(other) && store.agentSessions.has(other));
    return awaiting || remembered || store.sessionUse.held(relatives, { awaitingCopies: false }).size > 0 || usedElsewhere(relatives);
  };

  /**
   * 消えた会話の覚えを外す。写し元は、この会話が守っていただけかもしれないので、覚えに足して毎時の片付けに見させる
   * （ゴミ箱の行で待っているものは、その行が片付ける。同じまとまりでもう消えたものは足さない: 中身のない行がゴミ箱に出るため）
   */
  const settle = (id: string, projectId: number | null): void =>
    tx(store.db, () => {
      if (store.sessionUse.isHeld(id)) return;
      const own = removing.get(id);
      if (own) own.gone = true;
      const sources = store.sessionSources.sourcesOf(id).filter((s) => !removing.get(s.source_id)?.gone);
      const awaiting = store.sessionUse.awaiting(sources.map((s) => s.source_id));
      for (const s of sources) if (!awaiting.has(s.source_id)) store.agentSessions.remember({ session_id: s.source_id, provider: s.source_provider, project_id: projectId, cwd: s.source_cwd });
      store.sessionSources.forget(id);
      store.agentSessions.forget(id);
    });

  const removeFrom = async ({ id, provider, cwds }: SessionToRemove): Promise<SessionRemoveResult> => {
    if (disposer.canRemove(provider)) {
      return disposer.remove(provider, id, { stillUnused: () => !store.sessionUse.isHeld(id) && !usedElsewhere([id]), relativesInUse: () => relativesInUse(id) });
    }
    const discard = deps.providers[provider]?.sessions?.discard;
    if (!discard) return { kind: "kept", reason: "cleanup_off" };
    try {
      await discard([id], cwds, (file) => fs.rm(file, { recursive: true, force: true }));
      return { kind: "gone" };
    } catch (e) {
      deps.log.warn(`[session] ${provider} の会話 ${id} を消せませんでした: ${errorMessage(e)}`);
      return { kind: "kept", reason: "unknown_answer" };
    }
  };

  /** 1 件を消す（elsewhere = ほかの Kickoff が使っているので手を引く / in_use = 自分のチャットなどが使っている）。覚えに戻すかは呼ぶ側が決める */
  const remove = async (session: SessionToRemove): Promise<SessionRemoveResult | { kind: "elsewhere" }> => {
    const used = elsewhere([session.id]);
    store.cleanupHealth.note("sibling", used === "unreadable" ? "sibling_unreadable" : null, new Date(deps.now()).toISOString());
    if (used === "unreadable") return { kind: "kept", reason: "sibling_unreadable" };
    if (used.size > 0) return { kind: "elsewhere" };
    if (store.sessionUse.isHeld(session.id)) {
      // 写した会話もゴミ箱の行で待っているだけなら、そちらが消えてから消す
      return store.sessionUse.isHeld(session.id, { awaitingCopies: false }) ? { kind: "in_use" } : { kind: "kept", reason: "referenced" };
    }
    const result = await removeFrom(session);
    if (result.kind === "gone") {
      settle(session.id, session.projectId);
      deps.log.info(`[session] ${session.provider} の会話 ${session.id} を消しました`);
    }
    return result;
  };

  // 1 回の片付け（同じ PurgeContext）で、AI ごとに使った時間と失敗の数。チャットの削除とゴミ箱の行をまたいで数える
  const budgets = new WeakMap<PurgeContext, Map<ProviderId, RemovalBudget>>();
  const budgetOf = (ctx: PurgeContext, provider: ProviderId): RemovalBudget => {
    const own = budgets.get(ctx) ?? new Map<ProviderId, RemovalBudget>();
    budgets.set(ctx, own);
    const budget = own.get(provider) ?? removalBudget(deps.now);
    own.set(provider, budget);
    return budget;
  };

  const report = <T>(items: readonly T[], providerOf: (item: T) => ProviderId | null, results: ReadonlyMap<T, Attempt>, ms: number): void => {
    for (const provider of new Set(items.map(providerOf))) {
      if (!provider) continue;
      const own = items.filter((item) => providerOf(item) === provider);
      const reasons = own.flatMap((item) => results.get(item)?.reason ?? []);
      const counts = [...new Set(reasons)].map((reason) => `${reason} ${reasons.filter((r) => r === reason).length}`);
      const gone = own.filter((item) => results.get(item)?.gone).length;
      const skipped = own.filter((item) => !results.has(item)).length;
      deps.log.info(`[session] ${provider}: 消した ${gone}・残した ${reasons.length}${counts.length > 0 ? `（${counts.join("・")}）` : ""}・次に回した ${skipped}・${(ms / 1000).toFixed(1)} 秒`);
    }
  };

  /**
   * まとめて消す。1 件でも消えたら、AI の側で参照されていて残ったものを試し直す（Codex は、写した先が先に消えていないと断るため）。
   * of.provider が null のものには上限を付けない。attempt の null（失敗）は、呼ぶ側が覚える
   */
  const each = async <T>(items: readonly T[], of: ItemReaders<T>, attempt: (item: T) => Promise<Attempt | null>, ctx: PurgeContext): Promise<void> => {
    const marked = new Set(items.flatMap((item) => of.id(item) ?? []));
    mark(marked, 1);
    // 残ると決まった会話は、まとまりの終わりを待たずに外す（まだ「元に戻す」ができるので、サブエージェントを共に持つ会話を先に消させない）
    const release = (item: T): void => {
      const id = of.id(item);
      if (id !== null && marked.delete(id)) mark([id], -1);
    };
    try {
      await attemptAll(items, of.provider, attempt, release, ctx);
    } finally {
      mark(marked, -1);
    }
  };

  const attemptAll = async <T>(items: readonly T[], providerOf: ItemReaders<T>["provider"], attempt: (item: T) => Promise<Attempt | null>, release: (item: T) => void, ctx: PurgeContext): Promise<void> => {
    const started = deps.now();
    const results = new Map<T, Attempt>();
    let round = [...items];
    while (round.length > 0) {
      let progressed = false;
      for (const item of round) {
        const provider = providerOf(item);
        const budget = ctx.limited && provider ? budgetOf(ctx, provider) : null;
        const result = budget && !budget.open() ? null : await attempt(item);
        if (!result || (!result.gone && result.reason !== "referenced")) release(item);
        if (!result) continue;
        results.set(item, result);
        budget?.note(result.reason ? { kind: "kept", reason: result.reason } : { kind: "gone" });
        progressed ||= result.gone;
      }
      round = progressed ? round.filter((item) => results.get(item)?.reason === "referenced") : [];
    }
    report(items, providerOf, results, deps.now() - started);
  };

  return {
    remove,
    settle,
    each,
    /** いま消している途中の会話か（毎時の片付けが、消えかけの会話をゴミ箱の行に足さないように） */
    isRemoving: (sessionId: string): boolean => removing.has(sessionId),
  };
}
