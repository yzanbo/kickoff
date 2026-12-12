// ⌘K のコミットの節: 履歴と同じ範囲のコミットを、題・本文・番号で探す。照合は ⌘K と同じ nameMatcher
// （git log --grep では、ひらがなとカタカナ・全角と半角の揺れと、飛び飛びの打ち方を当てられないため）
import type { GitCommitHit, GitCommitSearch } from "@shared/git/types";
import { nameMatcher } from "@shared/foundation/search/nameMatch";
import { git } from "@/foundation/core/workplace/git";
import { gitPrefix, hasRef } from "@/foundation/core/workplace/reads";
import { timed } from "@/foundation/core/system/stallWatch";
import { assertCommitHash, logRevisions } from "./history";

/** 探すコミットの数（新しい順。これより古いものは探さず truncated にする） */
const SCAN_MAX = 20_000;
/** 返すコミットの数（合い方のよい順。⌘K の「すべて表示」でもここまで） */
const HITS_MAX = 1000;
/** 照合に使う本文の長さ（長い本文で遅くならないように。返す本文も同じところで切る） */
const BODY_MAX = 2000;
/** 番号の頭で当たったときの点数（名前の頭から当たったのと同じ重さ） */
const HASH_SCORE = 90;
/** 番号の頭として見る打ち方（16 進の 4 文字から） */
const HASH_PREFIX_RE = /^[0-9a-f]{4,64}$/;
/** 最近開いたコミットの題を読む数 */
const SUBJECTS_MAX = 50;

/** コミットの区切り（コミットの間は RS、項目の間は NUL） */
const SEARCH_FORMAT = "%H%x00%aI%x00%s%x00%b%x1e";

interface Scored {
  hit: GitCommitHit;
  score: number;
}

/**
 * git log の出力から、打った言葉に当たるコミットを合い方のよい順に選ぶ（同じ点数なら新しい順のまま）。
 * 題で当たれば本文は返さない（⌘K の照合は題で足りる）。本文だけで当たったものは本文も返す（⌘K が同じ照合で並べ直すため）
 */
const pickHits = timed("git:commit-search", (out: string, query: string): GitCommitSearch => {
  const match = nameMatcher(query);
  const hex = query.trim().toLowerCase();
  const byHash = HASH_PREFIX_RE.test(hex);
  const records = out.split("\x1e");
  const found: Scored[] = [];
  let scanned = 0;
  for (const record of records) {
    if (!record.trim()) continue;
    if (++scanned > SCAN_MAX) break;
    const [hash, date, subject, rawBody = ""] = record.replace(/^\n/, "").split("\0");
    const hit: GitCommitHit = { hash, subject, date };
    const named = match({ names: [subject] });
    const hashed = byHash && hash.startsWith(hex) ? HASH_SCORE : null;
    const best = Math.max(named?.score ?? -1, hashed ?? -1);
    if (best >= 0) {
      found.push({ hit, score: best });
      continue;
    }
    const body = rawBody.trim().slice(0, BODY_MAX);
    const inBody = body ? match({ names: [], extras: [body] }) : null;
    if (inBody) found.push({ hit: { ...hit, body }, score: inBody.score });
  }
  found.sort((a, b) => b.score - a.score);
  return { commits: found.slice(0, HITS_MAX).map((f) => f.hit), truncated: scanned > SCAN_MAX || found.length > HITS_MAX };
});

/** 履歴と同じ範囲（ブランチ・リモート・タグ・HEAD・退避。リポジトリの中のフォルダなら、その中を変えたもの）のコミットを探す */
export async function searchCommits(repo: string, query: string): Promise<GitCommitSearch> {
  if (!query.trim() || !(await hasRef(repo, "HEAD"))) return { commits: [], truncated: false };
  const [scope, revisions] = await Promise.all([gitPrefix(repo).then((prefix) => (prefix ? ["--", "."] : ["--"])), logRevisions(repo)]);
  const out = await git(repo).run(["log", ...revisions, "--topo-order", "-n", String(SCAN_MAX + 1), `--format=${SEARCH_FORMAT}`, ...scope]);
  return pickHits(out, query);
}

/** 最近開いたコミットの題（番号の順。もうないコミット・番号の形でないものは返さない） */
export async function commitSubjects(repo: string, hashes: readonly string[]): Promise<GitCommitHit[]> {
  const wanted = [...new Set(hashes)].slice(0, SUBJECTS_MAX).filter((h) => {
    try {
      assertCommitHash(h);
      return true;
    } catch {
      return false;
    }
  });
  if (wanted.length === 0) return [];
  // 1 つずつ確かめる（ない番号が 1 つでも混ざると git log ごと失敗するため）。--no-walk でそのコミットだけを読む
  const found = await Promise.all(
    wanted.map((hash) =>
      git(repo)
        .run(["log", "--no-walk", "-n", "1", "--format=%H%x00%aI%x00%s", `${hash}^{commit}`, "--"])
        .then((out) => {
          const [full, date, subject] = out.trim().split("\0");
          return full ? [{ hash: full, subject, date }] : [];
        })
        .catch(() => []),
    ),
  );
  return found.flat();
}
