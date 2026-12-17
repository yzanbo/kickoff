// タスクの GitHub 紐づけの状態（GitHub に聞いた PR・Issue の要約）を覚え、聞き方と待ち方を決める（聞くのは github の lookupItems。組み立てがつなぐ）。
// - 覚えはメモリだけ（GitHub の中身は DB に持たない）。キーはアカウント・ホスト・リポジトリ（小文字）・番号（見えるかはアカウントで変わる）
// - 同じ紐づけを聞いている間は、新しく聞かずにその答えを待つ（重なった問い合わせは 1 回）
// - 待つのは waitMs まで（送るたびは 2 秒・read_task と詳細画面は 10 秒）。間に合わなければ最後に確認したものを返し、答えは裏で覚える
// - GitHub につながらなかった（failed の unreachable）アカウント・ホストは、5 分は待たない（最後に確認したものを返す）。その間も裏で聞き直すのは 1 分に 1 回までで、
//   答えがあれば待つ形に戻す。答えのあった失敗（使用量の上限・5xx など）と、最後に答えがあったより前に聞き始めた問い合わせの失敗では、待たない側に入れない
// - AI が「#45」とだけ渡した紐づけは、連携先のリポジトリで番号を引いて PR か Issue かを決める（resolveNumber。AI の gh が見るリポジトリは連携先とずれうるため）
import type { GitHubItemLookup, GitHubItemSummary, GitHubNumberRef } from "@shared/github/types";
import type { Project } from "@shared/projects/types";
import type { TaskGitHubLink, TaskGitHubLinkState } from "@shared/tasks/githubLinks";
import type { Clock } from "@/foundation/core/clock";
import { ttlCache } from "@/foundation/core/system/ttlCache";

/** 送るたびに添えるタスクの文脈が待つ間 */
export const GITHUB_WAIT_SEND_MS = 2_000;
/** read_task と詳細画面が待つ間 */
export const GITHUB_WAIT_READ_MS = 10_000;
/** つながらなかったアカウント・ホストを待たない間 */
const OFFLINE_MS = 5 * 60_000;
/** 待たない間に、裏で聞き直す間隔 */
const OFFLINE_RETRY_MS = 60_000;
/** 最後に確認したものを覚えておく間と数（コアを起動し直すと消える） */
const KEEP_MS = 24 * 60 * 60_000;
const KEEP_MAX = 1_000;

/** GitHub は答えたが、ない（このアカウントでは見られないものも同じ） */
export const TASK_GITHUB_MISSING = "GitHub で見つからないか、このアカウントでは見られません";
/** 待つ間に GitHub の答えがなかった */
export const TASK_GITHUB_PENDING = "GitHub の答えがまだありません";
/** GitHub の機能をつないでいない（タスクだけを作ったテスト） */
const NO_SOURCE = "GitHub に聞けません";

/** GitHub に聞く関数（github の GitHubApi。組み立てが両方を作ったときだけつなぐ） */
export interface TaskGitHubSource {
  lookupItems(project: Project, refs: readonly GitHubNumberRef[]): Promise<GitHubItemLookup[]>;
  linkedRepo(project: Project): Promise<{ host: string; repo: string } | null>;
}

/** 覚えた紐づけ 1 件（answer = 最後に取れた答え（ない・見られないなら item は null）。failure = そのあと聞けなかった理由。聞けたら消す） */
interface Kept {
  answer?: { item: GitHubItemSummary | null; at: number };
  failure?: string;
}

export interface TaskGitHubStatesApi {
  /** 紐づけの状態（waitMs まで待つ。並びは links の順。失敗は投げない） */
  read(project: Project, links: readonly TaskGitHubLink[], waitMs: number): Promise<TaskGitHubLinkState[]>;
  /** プロジェクトの連携先（GitHub をつないでいなければ null） */
  linkedRepo(project: Project): Promise<{ host: string; repo: string } | null>;
  /**
   * 連携先のリポジトリの番号の PR・Issue（waitMs まで待つ。答えは覚える）。連携先がない・ない・見られない・聞けない・間に合わないときは、
   * URL で渡し直すよう添えた理由の文で投げる
   */
  resolveNumber(project: Project, number: number, waitMs: number): Promise<GitHubItemSummary>;
  /** GitHub に聞く関数をつなぐ */
  provide(source: TaskGitHubSource): void;
}

/** 聞くもの 1 件（紐づけか、番号だけで渡された連携先の番号） */
type NumberRef = Pick<TaskGitHubLink, "host" | "repo" | "number">;

const hostKeyOf = (account: string | null, host: string) => `${account ?? ""}\n${host.toLowerCase()}`;
const keyOf = (account: string | null, ref: NumberRef) => `${hostKeyOf(account, ref.host)}\n${ref.repo.toLowerCase()}\n${ref.number}`;

export function createTaskGitHubStates(clock: Clock): TaskGitHubStatesApi {
  let source: TaskGitHubSource | null = null;
  const kept = ttlCache<string, Kept>({ ms: KEEP_MS, max: KEEP_MAX, clock });
  /** 聞いている途中（キーごと。同じ頼みの答えを待つ） */
  const inflight = new Map<string, Promise<void>>();
  /** つながらなかったアカウント・ホスト（since = 最後につながらなかった時刻・triedAt = 最後に聞いた時刻） */
  const offline = new Map<string, { since: number; triedAt: number }>();
  /** GitHub が最後に答えた時刻（アカウント・ホストごと。答えのあった失敗も含む。遅れて届いた古い「つながらない」で、新しい答えを打ち消さないため） */
  const reachedAt = new Map<string, number>();

  const isOffline = (hostKey: string, now: number) => {
    const o = offline.get(hostKey);
    return !!o && now - o.since < OFFLINE_MS;
  };
  const mayAsk = (hostKey: string, now: number) => {
    const o = offline.get(hostKey);
    return !o || now - o.since >= OFFLINE_MS || now - o.triedAt >= OFFLINE_RETRY_MS;
  };

  /**
   * 答えを覚える（askedAt = 聞き始めた時刻）。GitHub につながらなかった（unreachable）アカウント・ホストは待たない側へ入れ、答えがあれば（答えのあった失敗も）戻す。
   * 聞き始めたのが最後に答えがあったより前なら入れない（時間切れまで止まっていた古い問い合わせの失敗が、そのあとの答えを打ち消さないため）
   */
  const remember = (account: string | null, links: readonly NumberRef[], results: readonly GitHubItemLookup[], askedAt: number) => {
    const now = clock.now();
    const unreachable = new Set<string>();
    const reached = new Set<string>();
    links.forEach((link, i) => {
      const result = results[i];
      if (!result) return;
      const key = keyOf(account, link);
      const hostKey = hostKeyOf(account, link.host);
      if (result.status === "failed") {
        kept.set(key, { ...kept.get(key), failure: result.reason });
        (result.unreachable ? unreachable : reached).add(hostKey);
        return;
      }
      kept.set(key, { answer: { item: result.status === "found" ? result.item : null, at: now } });
      reached.add(hostKey);
    });
    for (const hostKey of reached) {
      reachedAt.set(hostKey, now);
      offline.delete(hostKey);
    }
    for (const hostKey of unreachable) {
      if (!reached.has(hostKey) && askedAt >= (reachedAt.get(hostKey) ?? -Infinity)) offline.set(hostKey, { since: now, triedAt: now });
    }
  };

  /** links を 1 回で聞き、終わるまでキーごとに聞いている途中にする */
  const ask = (from: TaskGitHubSource, project: Project, account: string | null, links: readonly NumberRef[]) => {
    const keys = links.map((l) => keyOf(account, l));
    const refs = links.map(({ host, repo, number }) => ({ host, repo, number }));
    const askedAt = clock.now();
    // async の中で呼ぶので、聞く関数そのものの失敗も外に出さない（lookupItems は失敗を投げない決まり）
    const asking = (async () => remember(account, links, await from.lookupItems(project, refs), askedAt))()
      .catch(() => {})
      .finally(() => {
        for (const key of keys) if (inflight.get(key) === asking) inflight.delete(key);
      });
    for (const key of keys) inflight.set(key, asking);
  };

  /** 待つ（ms まで。待つものは失敗しない） */
  const waitAtMost = (all: Promise<unknown>, ms: number) =>
    new Promise<void>((resolve) => {
      const timer = clock.setTimeout(resolve, ms);
      void all.finally(() => {
        clock.clearTimeout(timer);
        resolve();
      });
    });

  /**
   * いちばん新しいのが聞けなかったことなら、最後に確認したものと理由（failure は答えより新しいときだけ残る。時刻で比べない）。
   * since 以降の答えがあれば、いまの状態。なければ最後に確認したもの
   */
  const stateOf = (link: TaskGitHubLink, account: string | null, since: number): TaskGitHubLinkState => {
    const { answer, failure } = kept.get(keyOf(account, link)) ?? {};
    const item = answer?.item ?? null;
    if (failure) return { id: link.id, item, problem: failure };
    if (answer && answer.at >= since) return { id: link.id, item, problem: item ? null : TASK_GITHUB_MISSING };
    return { id: link.id, item, problem: answer && !item ? TASK_GITHUB_MISSING : TASK_GITHUB_PENDING };
  };

  return {
    async read(project, links, waitMs) {
      if (links.length === 0) return [];
      const from = source;
      if (!from) return links.map((l) => ({ id: l.id, item: null, problem: NO_SOURCE }));
      const account = project.github_account ?? null;
      const since = clock.now();
      // 聞くもの: 聞いている途中でないもの（同じ番号を PR と Issue で 2 つ紐づけても 1 回）。待たない間のアカウント・ホストは 1 分に 1 回まで
      const toAsk = new Map<string, TaskGitHubLink>();
      for (const link of links) {
        const key = keyOf(account, link);
        if (!inflight.has(key) && mayAsk(hostKeyOf(account, link.host), since)) toAsk.set(key, link);
      }
      for (const link of toAsk.values()) {
        const o = offline.get(hostKeyOf(account, link.host));
        if (o) o.triedAt = since;
      }
      if (toAsk.size > 0) ask(from, project, account, [...toAsk.values()]);
      // 待つもの: 待たない間でないアカウント・ホストの、聞いている途中のもの
      const waits = links.flatMap((l) => (isOffline(hostKeyOf(account, l.host), since) ? [] : [inflight.get(keyOf(account, l))].filter((p) => p !== undefined)));
      if (waits.length > 0) await waitAtMost(Promise.all(waits), waitMs);
      return links.map((l) => stateOf(l, account, since));
    },
    linkedRepo: (project) => (source ? source.linkedRepo(project).catch(() => null) : Promise.resolve(null)),
    async resolveNumber(project, number, waitMs) {
      const from = source;
      const retry = "PR・Issue の URL を渡してください";
      if (!from) throw new Error(`${NO_SOURCE}。${retry}`);
      const linked = await from.linkedRepo(project).catch(() => null);
      if (!linked) throw new Error(`このプロジェクトには GitHub の連携先がないので、番号だけでは紐づけられません。${retry}`);
      const ref = { host: linked.host, repo: linked.repo, number };
      const what = `連携先 ${linked.repo} の #${number}`;
      const account = project.github_account ?? null;
      const key = keyOf(account, ref);
      const since = clock.now();
      // 頼まれて引くので、待たない間のホストでも聞く（聞いている途中なら、その答えを待つ）
      if (!inflight.has(key)) ask(from, project, account, [ref]);
      const asking = inflight.get(key);
      if (asking) await waitAtMost(asking, waitMs);
      const { answer, failure } = kept.get(key) ?? {};
      if (answer && answer.at >= since) {
        if (answer.item) return answer.item;
        throw new Error(`${what} は GitHub で見つからないか、このアカウントでは見られません（ほかのリポジトリなら URL で渡してください）`);
      }
      if (!inflight.has(key) && failure) throw new Error(`${what} を GitHub に聞けませんでした（${failure}）。${retry}`);
      throw new Error(`${what} について、GitHub の答えが ${waitMs / 1000} 秒ありませんでした。${retry}`);
    },
    provide(next) {
      source = next;
    },
  };
}
