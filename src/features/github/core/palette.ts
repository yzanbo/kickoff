// ⌘K の PR・Issue（GitHub の画面と同じ連携先・アカウントで聞く。ルートは routes/palette.ts）: 最後に読んだもの（GitHub に聞かない）・打った言葉で探す・
// 番号で引く（最近開いたもの。コアを起動し直すと覚えたものが消えるので、なければ GitHub に聞き直す）
import type { GitHubKind } from "@shared/chat/types";
import { githubFindQuery } from "@shared/github/searchQuery";
import type { GitHubItem, GitHubItemPage, GitHubSeenItems } from "@shared/github/types";
import type { Project } from "@shared/projects/types";
import type { GitHubContext } from "./ghApi";
import { toItem } from "./normalize";
import { lookupQuery } from "./queries";
import { emptyWithoutRemote } from "./seen";
import { githubItemKey, type GitHubService } from "./service";

/** issue・PR を指すもの（番号で引く頼み） */
export interface GitHubItemRef {
  kind: GitHubKind;
  number: number;
}

/** 最後に読んだ issue・PR（GitHub に聞かない。読んだのが新しいものが先。連携先がなければ repo が null で空） */
export function seenItems(github: GitHubService, project: Project): Promise<GitHubSeenItems> {
  return github.within(project, async (ctx) => ({ repo: ctx.repo, items: github.seen.list(ctx.key) })).catch((e: unknown) => ({ repo: null, items: emptyWithoutRemote(e) }));
}

/**
 * 打った言葉で探す（開いている・閉じたものすべて。並びは GitHub の合い方の順。読んだものは最後に読んだものに足す）。
 * 番号だけ（12・#12）なら、その番号のその種類のものを先頭に足す（GitHub の検索は番号を当てるとは限らないため）
 */
export function findItems(github: GitHubService, project: Project, kind: GitHubKind, text: string, cursor: string | null): Promise<GitHubItemPage> {
  return github.within(project, async (ctx) => {
    const page = await github.search(ctx, githubFindQuery(ctx.repo, kind, text), cursor);
    const number = cursor === null ? Number(/^#?(\d{1,9})$/.exec(text.trim())?.[1] ?? NaN) : NaN;
    if (Number.isNaN(number) || page.items.some((i) => i.number === number)) return page;
    // 番号は issue と PR で重ならないので、もう一方の種類で覚えていれば聞かない
    const known = (k: GitHubKind) => github.seen.get(ctx.key, githubItemKey({ kind: k, number }));
    if (!known("issue") && !known("pr")) github.seen.add(ctx.key, await askByNumbers(ctx, [number]));
    const hit = known(kind);
    return hit ? { ...page, items: [hit, ...page.items] } : page;
  });
}

/** 番号の issue・PR を GitHub に聞く（まとめて聞き、どれかがない（消された）と全部が断られるので、そのときは 1 つずつ聞き直す。聞けなかったものは返さない） */
async function askByNumbers(ctx: GitHubContext, numbers: readonly number[]): Promise<GitHubItem[]> {
  const ask = async (ns: readonly number[]) => {
    const data = await ctx.api.graphql<{ repository: Record<string, unknown> | null }>(lookupQuery(ns), { owner: ctx.owner, name: ctx.name });
    return Object.values(data.repository ?? {})
      .map(toItem)
      .filter((i): i is GitHubItem => i !== null);
  };
  try {
    return await ask(numbers);
  } catch {
    if (numbers.length === 1) return [];
    return (await Promise.all(numbers.map((n) => ask([n]).catch(() => [])))).flat();
  }
}

/** 番号で引く（覚えたものから。なければ GitHub に聞いて覚える。聞けなければ覚えたものだけ。種類が違う番号は返さない。並びは refs の順） */
export function lookupItems(github: GitHubService, project: Project, refs: readonly GitHubItemRef[]): Promise<GitHubItem[]> {
  return github
    .within(project, async (ctx) => {
      const missing = [...new Set(refs.filter((r) => !github.seen.get(ctx.key, githubItemKey(r))).map((r) => r.number))];
      if (missing.length > 0) github.seen.add(ctx.key, await askByNumbers(ctx, missing));
      return refs.flatMap((r) => github.seen.get(ctx.key, githubItemKey(r)) ?? []);
    })
    .catch(emptyWithoutRemote);
}
