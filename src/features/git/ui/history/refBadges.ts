import { shownRemoteOf } from "@shared/foundation/tracking";
import type { GitRefs } from "@shared/git/types";
import { fullRefOf, refTargetOf, type RefTarget } from "./refTarget";

/** チップに添えるリモート（name = remote の名前・branch = リモートのブランチ "origin/main"。github = GitHub を指す remote。GitHub のマークを出す。そうでなければ雲のマーク） */
export interface BadgeRemote {
  name: string;
  branch: string;
  github: boolean;
}

/**
 * コミットの行のチップ 1 つ。手元のブランチは、同じコミットにある追いかけ先（なければ同じ名前）のリモートのブランチをまとめて
 * remotes に持つ（手元のチップの前に、リモートのマークだけのチップをくっつけて並べる）。まとめなかったリモートのブランチは、それだけで 1 つのチップ
 */
export interface RefBadge {
  target: RefTarget;
  /** 完全な名前（手元の origin/x とリモートの origin/x は、target.name が同じになる） */
  ref: string;
  /** 乗せたときの説明に出す名前（例: "HEAD -> main"・"tag: v1.0"） */
  title: string;
  /** いまのブランチ */
  head: boolean;
  remotes: BadgeRemote[];
}

/** リモートのブランチ "origin/main" の remote の名前 */
export const remoteNameIn = (name: string, known: GitRefs | undefined): string => shownRemoteOf(name, known?.remotes.map((r) => r.name) ?? []);

function remoteOf(branch: string, known: GitRefs | undefined): BadgeRemote {
  const name = remoteNameIn(branch, known);
  return { name, branch, github: known?.remotes.find((r) => r.name === name)?.github ?? false };
}

/** 1 つのコミットのブランチ・タグ（GitCommit の refs）を、表に出すチップにする（並びは git log のまま。まとめたリモートのチップは消す。純粋な関数） */
export function refBadgesOf(refs: string[], known: GitRefs | undefined): RefBadge[] {
  const badges = refs.flatMap((ref) => {
    const target = refTargetOf(ref);
    if (!target) return [];
    const head = ref.startsWith("HEAD -> ");
    const title = `${head ? "HEAD -> " : target.kind === "tag" ? "tag: " : ""}${target.name}`;
    return [{ target, ref: fullRefOf(target), title, head, remotes: [] as BadgeRemote[] }];
  });
  const merged = new Set<string>();
  for (const badge of badges) {
    if (badge.target.kind !== "branch") continue;
    const name = badge.target.name;
    const upstream = known?.branches.find((b) => b.name === name)?.upstream ?? null;
    for (const other of badges) {
      if (other.target.kind !== "remote" || merged.has(other.target.name)) continue;
      const remote = other.target.name;
      if (upstream ? remote === upstream : remote.slice(remoteNameIn(remote, known).length + 1) === name) {
        merged.add(remote);
        badge.remotes.push(remoteOf(remote, known));
      }
    }
  }
  return badges
    .filter((b) => !(b.target.kind === "remote" && merged.has(b.target.name)))
    .map((b) => (b.target.kind === "remote" ? { ...b, remotes: [remoteOf(b.target.name, known)] } : b));
}
