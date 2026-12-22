// AI の会話を消す（利用者の会話は、chat が「どのチャットも使っていない」と決めてから頼む。Kickoff が裏で開いた一時の会話は、ここだけで消す）。
// 途中で落ちても見失わないよう、消す前に session_disposals に控え、消えたら外す
import type { ProviderId } from "@shared/settings/types";
import { errorMessage } from "@shared/foundation/errors";
import { withTimeout, type Timers } from "@shared/foundation/time";
import type { SessionDisposal, SessionDisposalStore } from "./db/sessionDisposals";
import { kept, removalBudget, SESSION_COMMAND_TIMEOUT_MS, type RemovalBudget, type SessionRemovalGuards, type SessionRemoveResult, type TemporarySessions } from "./providers/sessionRemoval";
import type { AgentProvider } from "./providers/types";

/** 控えてからこれだけたったものだけを消し直す（用事の途中の一時の会話を消さないように） */
const DISPOSAL_GRACE_MS = 60 * 60 * 1000;
/** 名前を待つ長さ。各 AI の時間切れ（SESSION_COMMAND_TIMEOUT_MS）が先に働き、途中まで読めた分を返せるように、少し長くする */
const LABELS_WAIT_MS = SESSION_COMMAND_TIMEOUT_MS + 5_000;
/** だれも使わない会話（一時の会話）の確かめ */
const UNGUARDED: SessionRemovalGuards = { stillUnused: () => true, relativesInUse: () => false };

export interface SessionDisposerDeps {
  providers: Record<ProviderId, AgentProvider>;
  store: SessionDisposalStore;
  now(): number;
  warn(message: string): void;
  /** 待ちの上限に使う時計（省けば本物） */
  timers?: Pick<Timers, "timer">;
}

export class SessionDisposer {
  constructor(private readonly deps: SessionDisposerDeps) {}

  /** その AI の会話を、正式な方法で消せるか */
  canRemove(provider: ProviderId): boolean {
    return this.deps.providers[provider]?.sessionRemoval !== undefined;
  }

  /** ゴミ箱の行に出す名前の元（読めなければ入れない）。CLI が答えなくても、毎時の片付けを止めない */
  async labels(provider: ProviderId, sessionIds: readonly string[]): Promise<Map<string, string>> {
    const asked = this.deps.providers[provider]?.sessionRemoval?.labels?.(sessionIds);
    if (!asked) return new Map();
    return withTimeout(asked, LABELS_WAIT_MS, `${provider} が会話の名前を時間内に返しませんでした`, this.deps.timers).catch((e: unknown) => {
      this.deps.warn(`[session] ${provider} の会話の名前を読めませんでした: ${errorMessage(e)}`);
      return new Map<string, string>();
    });
  }

  /** 会話が AI の側にまだあるか（確かめられなければ null） */
  async exists(provider: ProviderId, sessionId: string): Promise<boolean | null> {
    const agent = this.deps.providers[provider];
    return (await (agent?.sessionExists?.(sessionId, []) ?? agent?.sessionRemoval?.exists?.(sessionId))?.catch(() => null)) ?? null;
  }

  /** before より前に控えた一時の会話・残り物のうち、試しても消せていないものの数（AI ごと） */
  stuck(before: string): { provider: ProviderId; count: number }[] {
    return this.deps.store.stuck(before);
  }

  /**
   * 1 つの会話を消す（投げない）。消えたら、下の会話の残り物も消す。残り物が残れば控えに残り、次の sweep が消し直す。
   * 消えたか決められなければ、控えも残す（本体だけが消えていると、下の会話の ID は二度と読めない。本体が残っていれば、sweep が控えを外す）
   */
  async remove(provider: ProviderId, sessionId: string, guards: SessionRemovalGuards): Promise<SessionRemoveResult> {
    const removal = this.deps.providers[provider]?.sessionRemoval;
    if (!removal) return kept("cleanup_off");
    const { store } = this.deps;
    const result = await removal
      .remove(sessionId, { ...guards, saveLeftovers: (ids) => store.addLeftovers(provider, sessionId, ids, this.stamp()) })
      .catch((e: unknown): SessionRemoveResult => {
        this.deps.warn(`[session] ${provider} の会話 ${sessionId} を消せませんでした: ${errorMessage(e)}`);
        return kept("unknown_answer");
      });
    if (result.kind === "in_use") store.forgetLeftoversOf(provider, sessionId);
    if (result.kind === "gone") for (const leftover of store.leftoversOf(provider, sessionId)) await this.dispose(leftover);
    return result;
  }

  /** 一時の会話を開いた（用事が終わったら finishTemporary。その前に落ちても、次の sweep が消す） */
  beginTemporary(provider: ProviderId, sessionId: string): void {
    this.deps.store.addTemporary(provider, sessionId, this.stamp());
  }

  /** 一時の会話の用事が終わった（CLI のプロセスが終わってから呼ぶ） */
  async finishTemporary(provider: ProviderId, sessionId: string): Promise<void> {
    await this.dispose({ provider, session_id: sessionId, parent_id: null });
  }

  /**
   * その AI に渡す、一時の会話の控え。消す方法のない AI では何もしない（控えが消えずにたまるため）。
   * 控えの失敗（DB に書けないなど）で、名前の案やログインの確かめを止めない
   */
  temporaryOf(provider: ProviderId): TemporarySessions {
    const failed = (sessionId: string) => (e: unknown) => this.deps.warn(`[session] ${provider} の一時の会話 ${sessionId} を片付けられませんでした: ${errorMessage(e)}`);
    return {
      begin: (sessionId) => {
        if (!this.canRemove(provider)) return;
        try {
          this.beginTemporary(provider, sessionId);
        } catch (e) {
          failed(sessionId)(e);
        }
      },
      finish: (sessionId) => {
        if (this.canRemove(provider)) void this.finishTemporary(provider, sessionId).catch(failed(sessionId));
      },
    };
  }

  /** 控えに残ったものを消し直す（AI ごとに時間と失敗の数の上限を付ける） */
  async sweep(): Promise<void> {
    const budgets = new Map<ProviderId, RemovalBudget>();
    for (const row of this.deps.store.waiting(new Date(this.deps.now() - DISPOSAL_GRACE_MS).toISOString())) {
      const budget = budgets.get(row.provider) ?? removalBudget(this.deps.now);
      budgets.set(row.provider, budget);
      if (budget.open()) budget.note(await this.dispose(row));
    }
  }

  private async dispose({ provider, session_id: id, parent_id: parentId }: SessionDisposal): Promise<SessionRemoveResult> {
    const result = parentId === null ? await this.remove(provider, id, UNGUARDED) : await this.removeLeftover(provider, id, parentId);
    // 残り物の親の会話がまだあるなら（消す途中で落ちた）、控えを外す。親をもう一度消すときに控え直す
    if (result.kind !== "kept") this.deps.store.forget(provider, id);
    else this.deps.store.tried(provider, id, this.stamp());
    return result;
  }

  private async removeLeftover(provider: ProviderId, id: string, parentId: string): Promise<SessionRemoveResult> {
    const removal = this.deps.providers[provider]?.sessionRemoval;
    return (await removal?.removeLeftover?.(id, parentId).catch(() => null)) ?? kept("unknown_answer");
  }

  private stamp(): string {
    return new Date(this.deps.now()).toISOString();
  }
}
