// 履歴（git log・コミットの詳細と差分・ブランチやタグの一覧）
import type { GitBranchName, GitCommit, GitCommitContains, GitCommitDetail, GitCommitPatch, GitDiff, GitFileAt, GitFileChange, GitLog, GitRefs } from "@shared/git/types";
import { MAX_PATCH_CHARS } from "@shared/git/labels";
import { diffPathArgs, readBlob, toGitDiff } from "./changes";
import { git } from "@/foundation/core/workplace/git";
import { workplaceFiles } from "@/foundation/core/files/folderFiles";
import { isGitHubHost } from "@shared/foundation/codeHost";
import { shownRemoteOf } from "@shared/foundation/tracking";
import { gitPrefix, hasRef, listRemotes, readRemotes, readStashes } from "@/foundation/core/workplace/reads";
import { kindOf, parseAheadBehind } from "@/foundation/core/workplace/status";
import { Invalid } from "@/foundation/core/errors";
import { timed } from "@/foundation/core/system/stallWatch";

/** 履歴の区切り（コミットの間は RS、項目の間は NUL） */
const LOG_FORMAT = "%H%x00%P%x00%an%x00%ae%x00%aI%x00%D%x00%s%x1e";

/** %D を完全な名前で出す（短い名前では、手元の origin/x とリモートの origin/x を見分けられない） */
const DECORATE = "--decorate=full";
const HASH_RE = /^[0-9a-f]{4,64}$/i;

/** コミットの番号の形か確かめる（オプション・範囲の指定と取り違えない） */
export function assertCommitHash(hash: string): void {
  if (!HASH_RE.test(hash)) throw new Invalid("コミットの指定が正しくありません");
}

/** git log の 1 件（LOG_FORMAT の並び）を読む */
export function parseCommit(record: string): GitCommit {
  const [hash, parents, author, email, date, refs, subject] = record.replace(/^\n/, "").split("\0");
  return {
    hash,
    parents: parents ? parents.split(" ") : [],
    author,
    email,
    date,
    refs: refs ? refs.split(", ") : [],
    subject,
  };
}

/**
 * 履歴に出す参照: ブランチ・リモート・タグ・いまの HEAD（ブランチから外れていても）・最後の退避（左の一覧と同じ種類）。
 * --all にしないのは、ほかの道具が中で使う参照（ワークツリーを消す前の控え refs/kickoff/・履歴を書き換えた残り refs/original/・
 * refs/notes/・refs/pull/ など）まで、チップのない枝として出てしまうため。
 * 退避は --glob で渡す（refs/stash と書くと、退避がないときに git が失敗するので、あるかを先に聞く git が 1 つ要る。
 * 「[h]」は、記号のない glob の末尾に git が「/*」を足して refs/stash そのものに当たらなくなるのを避けるため）
 */
export const LOG_REVISIONS: readonly string[] = ["--branches", "--remotes", "--tags", "HEAD", "--glob=refs/stas[h]"];
const LOG_PAGE_SIZE = 200;
const logScope = async (repo: string) => (await gitPrefix(repo)) ? ["--", "."] : ["--"];

/**
 * 履歴（ブランチ・リモート・タグ・HEAD・退避。新しい順で、親より子が先。skip 件目から limit 件）。リポジトリの中のフォルダなら、その中を変えたコミットだけ
 * （親は git がそのフォルダを変えたコミットへつなぎ直すので、線はつながったまま）。
 * file を渡せば、そのファイルを変えたコミットだけ（ファイルの履歴。名前を変える前もたどる --follow で、コミットごとにそのときの名前を file_path に。
 * --follow は親をつなぎ直さないので、parents は本当の親のまま。マージのコミットは出ない（git log の既定どおり差分を見ないため））
 */
export async function gitLog(repo: string, skip = 0, limit = LOG_PAGE_SIZE, file?: string): Promise<GitLog> {
  // コミットがまだなければ空
  if (!(await hasRef(repo, "HEAD"))) return { commits: [], more: false };
  if (file) await workplaceFiles(repo).inside(file);
  // 「--」で参照とパスを分ける（作業場所に HEAD という名前のファイルがあっても、参照として読む）
  // --follow は出したコミットで名前の変更を見つけて追うので、--skip で飛ばすと名前を変えたところより前が抜ける。ファイルの履歴は頭から読んで切る
  const commits = file
    ? readFollowLog(await git(repo).run(["log", DECORATE, ...LOG_REVISIONS, "--topo-order", "-n", String(skip + limit + 1), "--follow", "--relative", "--name-only", "-z", `--format=%x1e${LOG_FORMAT.replace("%x1e", "")}%x00`, "--", file])).slice(skip)
    : readLog(await git(repo).run(["log", DECORATE, ...LOG_REVISIONS, "--topo-order", `--skip=${skip}`, "-n", String(limit + 1), `--format=${LOG_FORMAT}`, ...await logScope(repo)]));
  return { commits: commits.slice(0, limit), more: commits.length > limit };
}

/** 番号だけで履歴の並びを調べ、グラフを先頭からつなげるため、目的の行を含むページの末尾まで読む */
export async function gitLogThrough(repo: string, hash: string): Promise<GitLog | null> {
  assertCommitHash(hash);
  if (!(await hasRef(repo, "HEAD"))) return null;
  const hashes = await git(repo).lines(["log", ...LOG_REVISIONS, "--topo-order", "--format=%H", ...await logScope(repo)]);
  const index = hashes.indexOf(hash);
  if (index < 0) return null;
  const log = await gitLog(repo, 0, Math.ceil((index + 1) / LOG_PAGE_SIZE) * LOG_PAGE_SIZE);
  // 2 回の git log の間にブランチが動いても、目的の行が入っているときだけ使う
  return log.commits.some((commit) => commit.hash === hash) ? log : null;
}

/** git log の出力を読む（同期の処理なので詰まりの見張りに名前を付ける。system/stallWatch.ts） */
const readLog = timed("git:log", (out: string) => out.split("\x1e").filter((r) => r.trim()).map(parseCommit));

/**
 * ファイルの履歴の git log の出力を読む（コミットごとに RS で始まり、LOG_FORMAT の項目・空の項目・改行のあとに、そのときのファイルの名前が NUL 区切りで続く）。
 * 名前がなければ（マージなど）file_path を付けない
 */
const readFollowLog = timed("git:log-follow", (out: string): GitCommit[] =>
  out
    .split("\x1e")
    .filter((r) => r.trim())
    .map((record) => {
      const parts = record.split("\0");
      const commit = parseCommit(parts.slice(0, 7).join("\0"));
      const name = parts.slice(7).map((p) => p.replace(/^\n/, "")).find(Boolean);
      return name ? { ...commit, file_path: name } : commit;
    }),
);
const readNameStatus = timed("git:name-status", parseNameStatus);

/** 名前の変わったファイルなども含めた、変わったファイルの一覧（git diff --name-status -z の出力を読む） */
export function parseNameStatus(out: string): GitFileChange[] {
  const parts = out.split("\0").filter(Boolean);
  const files: GitFileChange[] = [];
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i];
    const kind = kindOf(code[0]);
    if (code[0] === "R" || code[0] === "C") {
      files.push({ old_path: parts[i + 1], path: parts[i + 2], kind });
      i += 2;
    } else {
      files.push({ path: parts[i + 1], kind });
      i += 1;
    }
  }
  return files;
}

/** コミットの詳細（マージは 1 つ目の親との差、最初のコミットは空との差）。ファイルはプロジェクトのフォルダの中だけを、そのフォルダから見たパスで（--relative） */
export async function gitCommitDetail(repo: string, hash: string): Promise<GitCommitDetail> {
  assertCommitHash(hash);
  const head = await git(repo).run(["show", "-s", DECORATE, `--format=${LOG_FORMAT.replace("%x1e", "")}%x00%cn%x00%cI%x00%B`, hash]);
  const [hashFull, parents, author, email, date, refs, subject, committer, committedAt, ...body] = head.split("\0");
  const commit = parseCommit([hashFull, parents, author, email, date, refs, subject].join("\0"));
  const parent = commit.parents[0];
  const changes = parent
    ? await git(repo).run(["diff", "--name-status", "--relative", "-M", "-z", parent, commit.hash])
    : await git(repo).run(["diff-tree", "--root", "--no-commit-id", "-r", "--relative", "-M", "--name-status", "-z", commit.hash]);
  return { ...commit, body: body.join("\0").trim(), committer, committed_at: committedAt, files: readNameStatus(changes) };
}

/** コミットの親（マージなら 2 つ以上、最初のコミットなら空） */
export async function parentsOf(repo: string, hash: string): Promise<string[]> {
  return (await git(repo).text(["show", "-s", "--format=%P", hash])).split(" ").filter(Boolean);
}

/** コミットでの 1 つのファイルの差分の文（1 つ目の親との差。最初のコミットは空との差）。extra は git diff に足すオプション */
async function commitFileDiff(repo: string, hash: string, file: string, oldPath: string | undefined, extra: string[] = []): Promise<string> {
  assertCommitHash(hash);
  const paths = await diffPathArgs(repo, file, oldPath);
  const [parent] = await parentsOf(repo, hash);
  return parent
    ? git(repo).run(["diff", "--no-color", "--no-ext-diff", "--relative", "-M", ...extra, parent, hash, ...paths])
    : git(repo).run(["show", "--no-color", "--no-ext-diff", "--relative", "--format=", ...extra, hash, ...paths]);
}

/** コミットでの 1 つのファイルの差分（1 つ目の親との差。最初のコミットは空との差） */
export async function gitCommitDiff(repo: string, hash: string, file: string, oldPath?: string): Promise<GitDiff> {
  return toGitDiff(await commitFileDiff(repo, hash, file, oldPath));
}

/** そのコミットのときのファイルの中身（詳細の「ファイル全体」。そのコミットにない = 消したファイルは exists: false） */
export async function gitFileAt(repo: string, hash: string, file: string): Promise<GitFileAt> {
  assertCommitHash(hash);
  await workplaceFiles(repo).inside(file);
  // ./ を付けて、リポジトリの中のフォルダのプロジェクトでもそのフォルダから見たパスで読む
  const blob = await readBlob(repo, `${hash}:./${file}`);
  return blob ? { ...blob, exists: true } : { content: "", binary: false, truncated: false, exists: false };
}

/**
 * コミットのパッチ（クリップボードに入れる）。file を付ければそのファイルの差分（バイナリも当てられる形）、なければ git format-patch の形（件名は符号にせず読めるまま。チャットにも貼るため）。
 * format-patch はマージのコミットを出さないので、マージは 1 つ目の親との差をメールの形で出す
 */
export async function gitCommitPatch(repo: string, hash: string, file?: string, oldPath?: string): Promise<GitCommitPatch> {
  assertCommitHash(hash);
  let patch: string;
  if (file) patch = await commitFileDiff(repo, hash, file, oldPath, ["--binary"]);
  else if ((await parentsOf(repo, hash)).length > 1) patch = await git(repo).run(["show", "--no-color", "--no-ext-diff", "--binary", "--format=email", "--no-encode-email-headers", "--diff-merges=first-parent", hash]);
  else patch = await git(repo).run(["format-patch", "-1", "--stdout", "--no-color", "--no-ext-diff", "--no-encode-email-headers", hash]);
  if (patch.length > MAX_PATCH_CHARS) throw new Invalid("パッチが大きすぎて、コピーできません");
  return { patch };
}

/** コミットを含むブランチ・リモートのブランチ・タグ（"origin/HEAD" のような、リモートの既定のブランチを指す名前は除く） */
export async function gitCommitContains(repo: string, hash: string): Promise<GitCommitContains> {
  assertCommitHash(hash);
  const out = await git(repo).lines(["for-each-ref", `--contains=${hash}`, "--format=%(refname)", "refs/heads", "refs/remotes", "refs/tags"]);
  const contains: GitCommitContains = { branches: [], remotes: [], tags: [] };
  for (const ref of out) {
    if (ref.startsWith("refs/heads/")) contains.branches.push(ref.slice(11));
    else if (ref.startsWith("refs/remotes/") && !ref.endsWith("/HEAD")) contains.remotes.push(ref.slice(13));
    else if (ref.startsWith("refs/tags/")) contains.tags.push(ref.slice(10));
  }
  return contains;
}

/**
 * 手元のブランチの名前と、いまのブランチか（⌘K のブランチの節。名前の順で、名前と印は履歴の左の一覧（gitRefs）と同じ。
 * ⌘K を開くたびに読むので、行に出さない追いかけている先との差（upstream:track。ブランチごとに数える）・リモート・退避は読まない）
 */
export async function gitBranchNames(repo: string): Promise<GitBranchName[]> {
  const lines = await git(repo).lines(["for-each-ref", "--format=%(refname)%00%(HEAD)", "refs/heads"]);
  return lines.map((line) => {
    const [ref, head] = line.split("\0");
    return { name: ref.slice(11), current: head === "*" };
  });
}

/** ブランチ・リモート・タグ・stash（履歴の左の一覧） */
export async function gitRefs(repo: string): Promise<GitRefs> {
  const refs: GitRefs = { branches: [], remotes: [], tags: [], stashes: [] };
  const [out, github, names] = await Promise.all([
    git(repo).run([
      "for-each-ref",
      "--format=%(refname)%00%(objectname)%00%(*objectname)%00%(upstream)%00%(upstream:track)%00%(HEAD)%00%(worktreepath)",
      "refs/heads",
      "refs/remotes",
      "refs/tags",
    ]),
    // GitHub の remote（URL のホストが GitHub として扱うもの）
    readRemotes(repo).then((r) => new Set(r.filter((remote) => remote.host !== null && isGitHubHost(remote.host)).map((remote) => remote.name)), () => new Set<string>()),
    listRemotes(repo).catch((): string[] => []),
  ]);
  for (const line of out.split("\n").filter(Boolean)) {
    const [ref, object, peeled, upstream, track, head, worktree] = line.split("\0");
    // 注釈つきのタグは、指しているコミットを使う
    const hash = peeled || object;
    if (ref.startsWith("refs/heads/")) {
      // 短くした名前（upstream:short）は使わない: 手元に「origin/main」という名前のブランチがあると「remotes/origin/main」になり、手元のブランチの追跡とも見分けられない
      const tracked = upstream.startsWith("refs/remotes/") && track !== "[gone]";
      refs.branches.push({
        name: ref.slice(11),
        hash,
        current: head === "*",
        upstream: tracked ? upstream.slice(13) : null,
        ...parseAheadBehind(tracked ? track : ""),
        worktree: worktree || null,
      });
    } else if (ref.startsWith("refs/remotes/")) {
      const name = ref.slice(13);
      if (name.endsWith("/HEAD")) continue;
      const remote = shownRemoteOf(name, names);
      let group = refs.remotes.find((r) => r.name === remote);
      if (!group) refs.remotes.push((group = { name: remote, github: github.has(remote), branches: [] }));
      group.branches.push({ name, hash });
    } else if (ref.startsWith("refs/tags/")) {
      refs.tags.push({ name: ref.slice(10), hash });
    }
  }
  for (const { ref, sha, message } of await readStashes(repo).catch(() => [])) refs.stashes.push({ ref, hash: sha, message });
  return refs;
}
