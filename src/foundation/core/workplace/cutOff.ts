// 作る・消す途中で切れたワークツリー: どこで切れたかの印（Git のロック）と、ほかの誰かの手が入っていないか。
// 取り出した直後・消し始める直前の中身と、途中で止まったまま残したことを、Git の管理フォルダに控える（途中でアプリが終了しても、ワークツリーと一緒に残り、消し終えると一緒になくなる）
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileNames } from "@shared/foundation/fileNames";
// HostPlatform を通すと、ワークツリーを作る・消す・使い回す呼び手のすべてが渡すことになるので、macOS のものを直に読む（ほかの OS を足すときは、ここで選び分ける）
import { isFileOpen } from "@/foundation/core/platform/macos/openFiles";
import { adminDirFor } from "./folderState";
import { git, nulList, STATUS_ARGS, type GitRunOptions } from "./git";

/** 消し始めたことを覚えるロックの理由（Git の中に残るので、途中でアプリが終了しても、欠けたのが Kickoff の消しかけだと分かる） */
export const REMOVING = "kickoff-removing";
/** 取り出した直後・消し始める直前の中身の控え */
const NOTE = "kickoff-note.json";
/** 途中で止まったものを、消さずに残した印（中身は、どちらの途中だったか） */
const LEFT = "kickoff-left";
/** 実行環境のファイル（.env など）を書き始めた印 */
const ENV_STARTED = "kickoff-env";
/** 取り出しの途中で索引がまだないときに、比べるためだけに作る索引 */
const SPARE_INDEX = "kickoff-index";

/** その相対パスは、作るときに Kickoff が書くものか（フォルダは「/」で終わる） */
export type OwnWrites = (file: string) => boolean;

/**
 * 途中で切れたところ: adding = 作っている途中（git worktree add は、取り出し終えるまで「initializing」のロックを付ける）・removing = removeWorktree が消している途中。
 * left_ が付くのは、消さないと決めて印を外したもの（releaseCutOff。欠けたファイルが戻るまで、使い始めるのを断る）
 */
export type CutOff = "adding" | "removing" | "left_adding" | "left_removing";

/** ある時の様子: 索引の中身の印と、コミットと違うファイル（新しいもの・無視しているものも）の大きさと更新時刻 */
interface Note {
  /** added = 取り出した直後（あとから Kickoff が書くものは入っていない）・removing = 消し始める直前（写し終えたものも入っている） */
  at: "added" | "removing";
  index: string | null;
  files: Record<string, string>;
}

/** 作る・消す途中の印（Git のロック）が付いたワークツリーの、一番上のフォルダ → どちらの途中か */
export async function cutOffLocks(repo: string): Promise<Map<string, "adding" | "removing">> {
  const blocks = (await git(repo).run(["worktree", "list", "--porcelain"], { env: { LC_ALL: "C" } })).split("\n\n").map((block) => block.split("\n"));
  const found = new Map<string, "adding" | "removing">();
  for (const lines of blocks) {
    const root = lines[0]?.replace(/^worktree /, "") ?? "";
    if (lines.includes("locked initializing")) found.set(root, "adding");
    if (lines.includes(`locked ${REMOVING}`)) found.set(root, "removing");
  }
  return found;
}

/** 途中で切れたワークツリーか。どちらでもなければ null（利用者のロックは理由が違う）。root はワークツリーの一番上のフォルダ */
export async function cutOffWorktree(repo: string, root: string): Promise<CutOff | null> {
  const cut = (await cutOffLocks(repo)).get(root);
  if (cut) return cut;
  const admin = await adminDirFor(repo, root);
  const left = admin && (await fs.readFile(path.join(admin, LEFT), "utf8").catch(() => null));
  return left ? (left === "adding" ? "left_adding" : "left_removing") : null;
}

const adminOf = async (repo: string, root: string): Promise<string> => {
  const admin = await adminDirFor(repo, root);
  if (admin === null) throw new Error("ワークツリーの git の管理フォルダが見つかりません");
  return admin;
};

const exists = (file: string): Promise<boolean> =>
  fs.lstat(file).then(
    () => true,
    () => false,
  );

/** いまの様子を控える（控えられなければ、前の控えも残さない。古い控えと比べると、手が入ったかを誤る） */
async function writeNote(repo: string, root: string, at: Note["at"], cut: CutOff | null, own: OwnWrites): Promise<void> {
  const file = path.join(await adminOf(repo, root), NOTE);
  const now = await differing(repo, root, { sha: null, cut, own }).catch(() => null);
  if (now === null) return fs.rm(file, { force: true });
  const files = Object.fromEntries(now.found.map(({ name, mark }) => [name, mark]));
  await fs.writeFile(file, JSON.stringify({ at, index: now.index, files } satisfies Note));
}

/** 取り出した直後の様子を控える（取り出しのフックが作ったものを、あとで手が入ったうちに数えない） */
export const noteAdded = (repo: string, root: string, own: OwnWrites): Promise<void> => writeNote(repo, root, "added", null, own);

/** 実行環境のファイルを書き始める印を付ける（用意の途中で切れたとき、.env を Kickoff が書いたのか、ほかの誰かが置いたのかを見分ける） */
export const noteEnvStarted = async (repo: string, root: string): Promise<void> => fs.writeFile(path.join(await adminOf(repo, root), ENV_STARTED), "");

/** 実行環境のファイルを書き始めていたか */
export async function envStarted(repo: string, root: string): Promise<boolean> {
  const admin = await adminDirFor(repo, root);
  return admin !== null && (await exists(path.join(admin, ENV_STARTED)));
}

/** 消し始める印を付ける（中身を控えてから）。利用者のロックがあれば付けずに false。halfMade = 作っている途中の印は、消し始めの印に替えてよい */
export async function markRemoving(repo: string, root: string, { halfMade, own }: { halfMade: boolean; own: OwnWrites }): Promise<boolean> {
  const cut = await cutOffWorktree(repo, root);
  if (cut === "removing") return true;
  if (cut === "adding" && !halfMade) return false;
  const admin = await adminOf(repo, root);
  await writeNote(repo, root, "removing", cut, own);
  if (cut === "adding") {
    // 外してから付け直すと、間で切れたときに何の途中か分からなくなるので、理由だけを書き換える
    await fs.writeFile(path.join(admin, "locked"), `${REMOVING}\n`);
    return true;
  }
  // 付けられなくても、控えはそのままでよい（印と段階が合わない控えとは比べない。noteOf）
  return git(repo).ok(["worktree", "lock", "--reason", REMOVING, root]);
}

/**
 * もう消さないと決めた: 途中のロックを外し（残すと、利用者が片付けるときに「ロックされている」と断られる）、途中で止まったものを残した印に替える。
 * adding = 作っている途中のロックも外す（自分が作っていたもののとき）
 */
export async function releaseCutOff(repo: string, root: string, { adding }: { adding: boolean }): Promise<void> {
  const cut = await cutOffWorktree(repo, root);
  if (cut !== "removing" && !(cut === "adding" && adding)) return;
  const admin = await adminOf(repo, root);
  // 先に印を付ける（外したところで切れると、途中だったことが分からなくなる）
  await fs.writeFile(path.join(admin, LEFT), cut);
  await restoreIndex(admin, root);
  await git(repo).run(["worktree", "unlock", root]);
}

/** そのファイルを開いているプロセスがあるか（調べられなければ投げる。テストでは偽物を渡す） */
type IsOpen = typeof isFileOpen;

/** 作っている途中の印が付いたものを、いま Git が取り出しているか（索引のロックを開いているプロセスがあるか。調べられなければ、動いているものとして扱う） */
export async function stillAdding(repo: string, root: string, isOpen: IsOpen = isFileOpen): Promise<boolean> {
  const admin = await adminDirFor(repo, root).catch(() => null);
  if (admin === null) return true;
  return isOpen(path.join(admin, "index.lock")).catch(() => true);
}

/**
 * 取り出しの途中で切れて索引がなければ、コミットから作る（ないと、全部のファイルが「消した」「新しい」に見え、欠けたファイルだけを戻せない）。あるようになったら true。
 * Git は取り出し終えるまで索引のロックを開いているので、強制終了で残ったロックは外す。まだ動いているのに外すと、その Git が失敗してフォルダごと消すので、外さない
 */
async function restoreIndex(admin: string, root: string, isOpen: IsOpen = isFileOpen): Promise<boolean> {
  const index = path.join(admin, "index");
  if (await exists(index)) return true;
  const lock = `${index}.lock`;
  if (await exists(lock)) {
    if (await isOpen(lock).catch(() => true)) return false;
    await fs.rm(lock, { force: true });
  }
  if (!(await git(root).ok(["--git-dir", admin, "--work-tree", root, "read-tree", "HEAD"]))) return false;
  // 一部のフォルダだけを取り出す設定なら、範囲の外に印を付け直す（ないと「消した」に見える）。その設定でなければ、失敗して何も変わらない。
  // ワークツリーに向けて流すと、範囲の外のフォルダを、利用者が置いた無視しているファイルごと消すので、空のフォルダに向けて索引だけを直す
  const empty = await fs.mkdtemp(path.join(admin, "kickoff-empty-"));
  await git(empty).ok(["--git-dir", admin, "--work-tree", empty, "sparse-checkout", "reapply"]);
  await fs.rm(empty, { recursive: true, force: true });
  return true;
}

/**
 * 使い始めてはいけない理由（よければ null）: 作る・消す途中か、途中で止まったまま残したもので、欠けたファイルがまだある
 * （そのまま使うと、欠けたファイルを「消した」ものとしてコミットしうる）。戻っていれば印を外すので、そのあとで利用者が消したファイルは見ない
 */
export async function unfinishedProblem(repo: string, { root, branch }: { root: string; branch: string | null }, isOpen?: IsOpen): Promise<string | null> {
  const cut = await cutOffWorktree(repo, root);
  if (cut === null) return null;
  const which = `${branch === null ? "この" : `ブランチ「${branch}」の`}ワークツリーは、作る途中か消す途中`;
  const going = `${which}です: ${root}。済んでいなければ待ち、止まったままなら片付けてください`;
  if (cut === "adding" || cut === "removing") return going;
  const admin = await adminOf(repo, root);
  if (!(await restoreIndex(admin, root, isOpen))) return going;
  const { lines, run } = await statusOf(admin, root, null, ["--untracked-files=no"]);
  // ステージして消したものは、消すと決めたもの。ファイルを戻したあとで利用者が消した・短くしたものは、途中で切れたものと見分けられないので、名前と進め方を出す
  const lacking: string[] = [];
  for (const line of lines) if (!line.staged && (await isCut(root, line, run)) !== false) lacking.push(line.file);
  if (lacking.length > 0) return `${which}で止まったもので、足りないファイルがあります（${fileNames(lacking, 3)}）: ${root}。ファイルを戻すか、片付けてください。わざと変えたものなら、ステージすると始められます`;
  for (const name of [LEFT, NOTE]) await fs.rm(path.join(admin, name), { force: true });
  return null;
}

/**
 * 作り終えていない・消しかけのワークツリーに、ほかの誰かの手が入っているか（調べられなければ投げる）。sha = 取り出した（取り出している）コミット。
 * Kickoff が書くもの・途中で切れて欠けたファイル・控えたときからあって変わっていないものは、数えない。Kickoff が書くのは取り出し終えたあとなので、取り出しの途中なら、どれもほかの誰かのもの
 */
export async function touchedByOthers(repo: string, root: string, { sha, cut, own }: { sha: string | null; cut: CutOff | null; own: OwnWrites }): Promise<boolean> {
  const adding = cut === "adding" || cut === "left_adding";
  // 「.git」がないのに中身があるなら、Kickoff が作ったフォルダではない（消しかけなら、先に消えていることがある）
  if (adding && !(await exists(path.join(root, ".git")))) return (await fs.readdir(root).catch(() => [])).length > 0;
  const { index, found, staged, missing } = await differing(repo, root, { sha, cut, own: adding ? () => false : own });
  if (cut === null && missing) return true;
  const note = await noteOf(repo, root, cut);
  if (note ? note.index !== index : staged) return true;
  // 消し始める直前の控えには、Kickoff が書いたファイルも入っている（そのあとで変わっていれば、直したのは利用者）
  return found.some(({ name, mark, ours }) => note?.files[name] !== mark && !(ours && note?.at !== "removing"));
}

/** いまの段階で比べてよい控え（ない・書いている途中で切れたなら null。どちらも、控える前の形と比べる） */
async function noteOf(repo: string, root: string, cut: CutOff | null): Promise<Note | null> {
  if (cut === "adding") return null;
  try {
    const note = JSON.parse(await fs.readFile(path.join(await adminOf(repo, root), NOTE), "utf8")) as Note;
    return note.at === (cut === null ? "added" : "removing") ? note : null;
  } catch {
    return null;
  }
}

type RunGit = (args: string[], opts?: GitRunOptions) => Promise<string>;

/** git status の 1 行 */
interface StatusLine {
  kind: "tracked" | "new" | "ignored";
  /** 一番上からの相対。無視しているフォルダと新しいフォルダは、「/」で終わる 1 行になる */
  file: string;
  staged: boolean;
}

/** 「1 XY sub mH mI mW hH hI パス」・ぶつかったものは「u XY sub m1 m2 m3 mW h1 h2 h3 パス」・新しいものは「? パス」・無視しているものは「! パス」。見出し（「# 」）は出さない（STATUS_ARGS） */
function parseStatus(line: string): StatusLine {
  if (line.startsWith("? ") || line.startsWith("! ")) return { kind: line[0] === "?" ? "new" : "ignored", file: line.slice(2), staged: false };
  return { kind: "tracked", file: line.split(" ").slice(line.startsWith("u ") ? 10 : 8).join(" "), staged: line[2] !== "." };
}

/** コミットとの違いを読む。real = 索引がある（取り出し終える前はない） */
async function statusOf(admin: string, root: string, sha: string | null, scope: string[]): Promise<{ real: boolean; run: RunGit; lines: StatusLine[] }> {
  // 索引がないまま比べると全部のファイルが「消した」「新しい」に見えるので、コミットから作って比べる
  const real = await exists(path.join(admin, "index"));
  const env = real ? {} : { GIT_INDEX_FILE: path.join(admin, SPARE_INDEX) };
  // 消しかけで .git がもうないことがあるので、管理フォルダを直に指す（指さないと、上のフォルダのリポジトリを読むことがある）
  const run: RunGit = (args, opts) => git(root).run(["--git-dir", admin, "--work-tree", root, ...args], { ...opts, env });
  if (!real) await run(["read-tree", sha ?? "HEAD"]);
  const out = await run(["status", ...STATUS_ARGS, "--no-renames", ...scope]);
  return { real, run, lines: nulList(out).map(parseStatus) };
}

/** 途中で切れたせいの違いか: ファイルがない・取り出している途中で切れて、コミットの中身の途中までしかない（利用者が書いた中身は含まないので、消しても失わない）。比べられなければ（大きすぎるなど）null */
async function isCut(root: string, { kind, file, staged }: StatusLine, run: RunGit): Promise<boolean | null> {
  if (kind !== "tracked") return false;
  const at = path.join(root, file);
  const stat = await fs.lstat(at).catch(() => null);
  if (stat === null) return true;
  if (staged || !stat.isFile()) return false;
  const whole = await run(["cat-file", "--filters", `HEAD:${file}`], { encoding: "latin1" }).catch(() => null);
  if (whole === null) return null;
  return stat.size < whole.length && whole.startsWith(await fs.readFile(at, "latin1"));
}

interface Found {
  name: string;
  /** 大きさと更新時刻 */
  mark: string;
  /** 作るときに Kickoff が書くもの */
  ours: boolean;
}

interface Differing {
  index: string | null;
  found: Found[];
  /** 索引がコミットと違う */
  staged: boolean;
  /** コミットにあるファイルが欠けている */
  missing: boolean;
}

/** コミットと違うところ（Kickoff が写したフォルダの中は見ない） */
async function differing(repo: string, root: string, { sha, cut, own }: { sha: string | null; cut: CutOff | null; own: OwnWrites }): Promise<Differing> {
  const { real, run, lines } = await statusOf(await adminOf(repo, root), root, sha, ["--untracked-files=normal", "--ignored=matching"]);
  const index = real ? createHash("sha256").update(await run(["ls-files", "-s", "-z"])).digest("hex") : null;
  const all: Differing = { index, found: [], staged: lines.some((line) => line.staged), missing: false };
  // Kickoff が書くのは、Git で無視しているものだけ。消しかけでは .gitignore が先に消えて、新しいファイルに見えることがある
  const unignored = cut === "removing" || cut === "left_removing";
  for (const line of lines) {
    const mine: OwnWrites = (file) => (line.kind === "ignored" || (line.kind === "new" && unignored)) && own(file);
    // 途中で切れていないのに短いのは、利用者が直したもの。比べられないものも、手が入ったものとして残す
    if (cut === null ? !(await exists(path.join(root, line.file))) : await isCut(root, line, run)) all.missing = true;
    else all.found.push(...(await foundIn(root, line.file, mine)));
  }
  return all;
}

/** ファイル（フォルダなら中のすべて） */
async function foundIn(root: string, file: string, own: OwnWrites): Promise<Found[]> {
  const name = file.endsWith("/") ? file.slice(0, -1) : file;
  const stat = await fs.lstat(path.join(root, name));
  if (!stat.isDirectory()) return [{ name, mark: `${stat.size}:${stat.mtimeMs}`, ours: own(name) }];
  if (own(`${name}/`)) return [];
  const inside: Found[] = [];
  for (const child of await fs.readdir(path.join(root, name))) inside.push(...(await foundIn(root, `${name}/${child}`, own)));
  return inside;
}
