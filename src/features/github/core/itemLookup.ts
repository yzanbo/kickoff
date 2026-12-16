// ほかの機能（タスクの GitHub 紐づけ）が、リポジトリと番号で PR・Issue の要約を GitHub に聞く（連携先でないリポジトリも。プロジェクトで選んだアカウントで）。
// ホストごとに 1 回の頼みにまとめ（queries.ts の itemSummaryQuery）、ない・見られないものは一部だけの答え（GitHubPartialAnswer）の null で 1 件ずつ分ける
// （1 件がないだけで全部を失敗にしない）。失敗は投げない（聞けなければ、そのホストの分を failed と理由にし、つながらなかったかを unreachable で分ける）。
// 中身は覚えない（覚えと待ち方は使う側）
import { normalizeGitHubHost } from "@shared/foundation/codeHost";
import { errorMessage } from "@shared/foundation/errors";
import type { GitHubItemLookup, GitHubNumberRef } from "@shared/github/types";
import { runAsGitHubAccount } from "./account";
import { GitHubPartialAnswer, GitHubUnreachable, type GitHubApi } from "./ghApi";
import { toItemSummary } from "./normalize";
import { itemSummaryQuery } from "./queries";

/** GitHub に聞く関数（repo は失敗の文に使う連携先。いくつものリポジトリをまとめて聞くので null） */
type ApiOf = (repo: string | null, host: string) => GitHubApi;

/** 1 回の頼みに入れるリポジトリ（「持ち主/名前」は大文字・小文字を区別しないので、小文字の key で重ねない） */
interface RepoPart {
  key: string;
  owner: string;
  name: string;
  numbers: number[];
}

/** 同じホストの refs を、リポジトリごとにまとめる（並びは refs の順。番号はリポジトリの中で重ねない。純粋な関数） */
function repoParts(refs: readonly GitHubNumberRef[]): RepoPart[] {
  const parts: RepoPart[] = [];
  for (const ref of refs) {
    const key = ref.repo.toLowerCase();
    let part = parts.find((p) => p.key === key);
    if (!part) {
      const [owner = "", name = ""] = ref.repo.split("/");
      part = { key, owner, name, numbers: [] };
      parts.push(part);
    }
    if (!part.numbers.includes(ref.number)) part.numbers.push(ref.number);
  }
  return parts;
}

/** 1 つのホストの分を 1 回で聞く（並びは refs の順。一部だけの答えのほかの失敗は投げる = このホストの全部が聞けなかった） */
async function lookupOnHost(api: GitHubApi, refs: readonly GitHubNumberRef[]): Promise<GitHubItemLookup[]> {
  const parts = repoParts(refs);
  const vars = Object.fromEntries(parts.flatMap((p, i) => [[`owner${i}`, p.owner], [`name${i}`, p.name]]));
  const data = await api.graphql<Record<string, unknown>>(itemSummaryQuery(parts.map((p) => p.numbers)), vars).catch((e: unknown) => {
    if (e instanceof GitHubPartialAnswer) return e.data;
    throw e;
  });
  return refs.map((ref): GitHubItemLookup => {
    const repo = data[`r${parts.findIndex((p) => p.key === ref.repo.toLowerCase())}`] as Record<string, unknown> | null | undefined;
    const item = toItemSummary(repo?.[`n${ref.number}`]);
    return item ? { status: "found", item } : { status: "missing" };
  });
}

/** リポジトリと番号で PR・Issue の要約を聞く（account はプロジェクトで選んだアカウント。null なら gh で有効なもの。並びは refs の順。失敗は投げない） */
export async function lookupGitHubItems(account: string | null, refs: readonly GitHubNumberRef[], apiOf: ApiOf): Promise<GitHubItemLookup[]> {
  const hosts = new Map<string, { ref: GitHubNumberRef; at: number }[]>();
  refs.forEach((ref, at) => {
    const host = normalizeGitHubHost(ref.host);
    hosts.set(host, [...(hosts.get(host) ?? []), { ref, at }]);
  });
  const results: GitHubItemLookup[] = refs.map(() => ({ status: "missing" }));
  await runAsGitHubAccount(account, () =>
    Promise.all(
      [...hosts].map(async ([host, entries]) => {
        const hostRefs = entries.map((e) => e.ref);
        // async の中で呼ぶので、関数を作るところの失敗も failed になる
        const ask = async () => lookupOnHost(apiOf(null, host), hostRefs);
        const answers = await ask().catch((e: unknown) =>
          hostRefs.map((): GitHubItemLookup => ({ status: "failed", reason: errorMessage(e), unreachable: e instanceof GitHubUnreachable })),
        );
        for (const [j, { at }] of entries.entries()) results[at] = answers[j] ?? { status: "missing" };
      }),
    ),
  );
  return results;
}
