// ⌘K のコミットの節: 履歴と同じ範囲のコミットを、題・本文・番号で探す。照合は ⌘K と同じ nameMatch
// （git log --grep では、ひらがなとカタカナ・全角と半角の揺れと、飛び飛びの打ち方を当てられないため）。
// 読んだコミットは照合に要る形（表記をそろえた題と本文）にして作業場所ごとに覚え、打つたびには照合だけをやり直す（範囲の参照が 1 つでも動いたら読み直す）
import type { GitCommitHit, GitCommitSearch } from "@shared/git/types";
import { foldedMatcher, foldForMatch, type FoldedMatchTarget } from "@shared/foundation/search/nameMatch";
import type { Clock, TimerHandle } from "@/foundation/core/clock";
import { git } from "@/foundation/core/workplace/git";
import { timed } from "@/foundation/core/system/stallWatch";
import { assertCommitHash, LOG_REVISIONS } from "./history";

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
/** 記録を覚えておく作業場所の数（⌘K が探すのはツールパネルの作業場所 1 つ。作業場所を行き来する分だけ持ち、使ったのが古いものから手放す） */
const KEEP_WORKPLACES = 2;
/** 探さないまま、これだけ経った記録は手放す（ms。2 万件の記録は数十 MB あるので、探し終えたあとまで持ち続けない） */
const IDLE_DROP_MS = 5 * 60_000;

/** コミットの区切り（コミットの間は RS、項目の間は NUL） */
const SEARCH_FORMAT = "%H%x00%aI%x00%s%x00%b%x1e";
/** 最近開いたコミットの題の区切り（SEARCH_FORMAT から本文を除いたもの） */
const SUBJECT_FORMAT = "%H%x00%aI%x00%s%x1e";

/** 照合に要る形にしたコミット 1 件（題と、照合する長さまでの本文。どちらも表記をそろえた形を添える） */
interface IndexedCommit {
  hit: GitCommitHit;
  byName: FoldedMatchTarget;
  /** 本文（本文だけで当たったときに返す）と、名前でない手がかりとしての照合の相手。本文がなければ null */
  body: { text: string; target: FoldedMatchTarget } | null;
}

/** 作業場所のコミットの記録（新しい順） */
interface CommitIndex {
  commits: readonly IndexedCommit[];
  /** SCAN_MAX より多くあった（古いものは探していない） */
  truncated: boolean;
}

interface Scored {
  hit: GitCommitHit;
  score: number;
}

/**
 * git log の出力から切り出した文を、出力から切り離して写す（V8 は長い部分文字列を元の文字列の一部として持つので、そのまま覚えると
 * 本文の切った先も含めて出力全体を掴み続ける。JSON にして戻すと、ちょうどの長さの新しい文になる（番号・日時のような ASCII だけの文は 1 文字 1 バイト））
 */
const detach = (s: string): string => JSON.parse(JSON.stringify(s)) as string;

/** git log の出力を記録にする（題と本文は表記をそろえた形も作る。同期の処理なので詰まりの見張りに名前を付ける） */
const indexCommits = timed("git:commit-index", (out: string): CommitIndex => {
  const commits: IndexedCommit[] = [];
  let scanned = 0;
  for (const record of out.split("\x1e")) {
    if (!record.trim()) continue;
    if (++scanned > SCAN_MAX) break;
    const [hash, date, subject, rawBody = ""] = record.replace(/^\n/, "").split("\0");
    const hit: GitCommitHit = { hash: detach(hash), subject: detach(subject), date: detach(date) };
    const body = detach(rawBody.trim().slice(0, BODY_MAX));
    commits.push({ hit, byName: { names: [foldForMatch(hit.subject)] }, body: body ? { text: body, target: { names: [], extras: [foldForMatch(body)] } } : null });
  }
  return { commits, truncated: scanned > SCAN_MAX };
});

/**
 * 記録から、打った言葉に当たるコミットを合い方のよい順に選ぶ（同じ点数なら新しい順のまま）。
 * 題で当たれば本文は返さない（⌘K の照合は題で足りる）。本文だけで当たったものは本文も返す（⌘K が同じ照合で並べ直すため）
 */
const pickHits = timed("git:commit-search", (index: CommitIndex, query: string): GitCommitSearch => {
  const match = foldedMatcher(query);
  const hex = query.trim().toLowerCase();
  const byHash = HASH_PREFIX_RE.test(hex);
  const found: Scored[] = [];
  for (const { hit, byName, body } of index.commits) {
    const named = match(byName);
    const hashed = byHash && hit.hash.startsWith(hex) ? HASH_SCORE : null;
    const best = Math.max(named?.score ?? -1, hashed ?? -1);
    if (best >= 0) {
      found.push({ hit, score: best });
      continue;
    }
    const inBody = body ? match(body.target) : null;
    if (body && inBody) found.push({ hit: { ...hit, body: body.text }, score: inBody.score });
  }
  found.sort((a, b) => b.score - a.score);
  return { commits: found.slice(0, HITS_MAX).map((f) => f.hit), truncated: index.truncated || found.length > HITS_MAX };
});

/** 探す範囲のいまの様子（refs は記録を読み直すかの鍵。scope は git log に渡すフォルダの絞り） */
interface Range {
  refs: string;
  scope: string[];
}

/**
 * 探す範囲（履歴と同じ参照）がいま指すコミットと、リポジトリの中のフォルダの位置を 1 回の git で読む（HEAD がない・Git でなければ null）。
 * 出力は 1 行目がフォルダの位置（一番上なら空）、続けて範囲の参照の指すコミットを git log に渡す順に並べたもの。
 * 範囲のどれかが動けば（コミット・チェックアウト・リセット・ほかの作業場所のコミット・フェッチ・退避）出力が変わるので、出力をそのまま鍵にする
 */
async function readRange(repo: string): Promise<Range | null> {
  const refs = await git(repo)
    .run(["rev-parse", "--show-prefix", ...LOG_REVISIONS, "--"])
    .catch(() => null);
  if (refs === null) return null;
  return { refs, scope: refs.slice(0, refs.indexOf("\n")) ? ["--", "."] : ["--"] };
}

/** 範囲のコミットを読んで記録にする（リポジトリの中のフォルダなら、その中を変えたものだけ） */
async function loadIndex(repo: string, scope: readonly string[]): Promise<CommitIndex> {
  return indexCommits(await git(repo).run(["log", ...LOG_REVISIONS, "--topo-order", "-n", String(SCAN_MAX + 1), `--format=${SEARCH_FORMAT}`, ...scope]));
}

/** ⌘K のコミットの検索（作業場所ごとの記録を持つ。コアを止めるときに clear で手放す） */
export interface CommitSearch {
  /** 作業場所（repo）の、履歴と同じ範囲（ブランチ・リモート・タグ・HEAD・退避。リポジトリの中のフォルダなら、その中を変えたもの）のコミットを探す */
  search(repo: string, query: string): Promise<GitCommitSearch>;
  clear(): void;
}

/** 作業場所 1 つの記録（読んでいる間は約束のまま持ち、同じ範囲で続けて探す頼みは同じ読み込みを待つ） */
interface Entry {
  refs: string;
  index: Promise<CommitIndex>;
  dropTimer: TimerHandle | null;
}

export function createCommitSearch(clock: Pick<Clock, "setTimeout" | "clearTimeout">): CommitSearch {
  /** 作業場所 → 記録（使ったのが古い順。使うたびに末尾へ回す） */
  const entries = new Map<string, Entry>();
  const drop = (repo: string, entry: Entry) => {
    clock.clearTimeout(entry.dropTimer);
    if (entries.get(repo) === entry) entries.delete(repo);
  };
  /** 使った記録を新しい側へ回して手放す時計をかけ直し、数を超えた分を古いものから手放す */
  const use = (repo: string, entry: Entry) => {
    const old = entries.get(repo);
    if (old && old !== entry) drop(repo, old);
    entries.delete(repo);
    entries.set(repo, entry);
    clock.clearTimeout(entry.dropTimer);
    entry.dropTimer = clock.setTimeout(() => drop(repo, entry), IDLE_DROP_MS);
    for (const [other, e] of entries) if (entries.size > KEEP_WORKPLACES) drop(other, e);
  };
  return {
    async search(repo, query) {
      if (!query.trim()) return { commits: [], truncated: false };
      const range = await readRange(repo);
      if (range === null) return { commits: [], truncated: false };
      const known = entries.get(repo);
      const entry = known && known.refs === range.refs ? known : { refs: range.refs, index: loadIndex(repo, range.scope), dropTimer: null };
      use(repo, entry);
      // 読めなかった記録は覚えない（次に探すときに読み直す）
      const index = await entry.index.catch((e: unknown) => {
        drop(repo, entry);
        throw e;
      });
      return pickHits(index, query);
    },
    clear() {
      for (const [repo, entry] of entries) drop(repo, entry);
    },
  };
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
  // 1 回の git で読む（--ignore-missing で、もうない番号・コミットでないもの・短くて決まらない番号を飛ばす。--no-walk=unsorted で、渡した順にそのコミットだけ）
  const out = await git(repo)
    .run(["log", "--no-walk=unsorted", "--ignore-missing", `--format=${SUBJECT_FORMAT}`, ...wanted.map((hash) => `${hash}^{commit}`), "--"])
    .catch(() => "");
  return out.split("\x1e").flatMap((record) => {
    const [full, date, subject] = record.replace(/^\n/, "").split("\0");
    return full && subject !== undefined ? [{ hash: full, subject, date }] : [];
  });
}
