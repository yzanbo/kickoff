// 作る・消す途中で切れたワークツリー: どこで切れたかの印（Git のロック）と、ほかの誰かの手が入っていないか。
// 消し始める直前の中身を、Git の管理フォルダに控える（途中でアプリが終了しても、ワークツリーと一緒に残り、消し終えると一緒になくなる）
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { adminDirFor } from "./folderState";
import { git, nulList } from "./git";

/** 消し始めたことを覚えるロックの理由（Git の中に残るので、途中でアプリが終了しても、欠けたのが Kickoff の消しかけだと分かる） */
export const REMOVING = "kickoff-removing";
/** 消し始める直前の中身の控え */
const NOTE = "kickoff-removing.json";
/** 取り出しの途中で索引がまだないときに、比べるためだけに作る索引 */
const SPARE_INDEX = "kickoff-index";

/** その相対パスは、作るときに Kickoff が書くものか（フォルダは「/」で終わる） */
export type OwnWrites = (file: string) => boolean;

/** 消し始める直前の様子: 索引の中身の印と、コミットと違うファイル（新しいもの・無視しているものも）の大きさと更新時刻 */
interface Note {
  index: string | null;
  files: Record<string, string>;
}

/**
 * 途中で切れたワークツリーか: adding = 作っている途中（git worktree add は、取り出し終えるまで「initializing」のロックを付ける）・removing = removeWorktree が消している途中。
 * どちらでもなければ null（利用者のロックは理由が違う）。root はワークツリーの一番上のフォルダ
 */
export async function cutOffWorktree(repo: string, root: string): Promise<"adding" | "removing" | null> {
  const blocks = (await git(repo).run(["worktree", "list", "--porcelain"], { env: { LC_ALL: "C" } })).split("\n\n").map((block) => block.split("\n"));
  const lines = blocks.find((block) => block.includes(`worktree ${root}`)) ?? [];
  if (lines.includes("locked initializing")) return "adding";
  return lines.includes(`locked ${REMOVING}`) ? "removing" : null;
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

/** 消し始める印を付ける（中身を控えてから）。利用者のロックがあれば付けずに false。halfMade = 作っている途中の印は、消し始めの印に替えてよい */
export async function markRemoving(repo: string, root: string, { halfMade, own }: { halfMade: boolean; own: OwnWrites }): Promise<boolean> {
  const cut = await cutOffWorktree(repo, root);
  if (cut === "removing") return true;
  if (cut === "adding" && !halfMade) return false;
  const admin = await adminOf(repo, root);
  const note = path.join(admin, NOTE);
  // 控えられなくても消してよい（続きから消すときに、手が入ったかを厳しく見るだけ）
  const state = await differing(repo, root, null, own).catch(() => null);
  if (state) await fs.writeFile(note, JSON.stringify({ index: state.index, files: state.files } satisfies Note));
  if (cut === "adding") {
    // 外してから付け直すと、間で切れたときに何の途中か分からなくなるので、理由だけを書き換える
    await fs.writeFile(path.join(admin, "locked"), `${REMOVING}\n`);
    return true;
  }
  if (await git(repo).ok(["worktree", "lock", "--reason", REMOVING, root])) return true;
  await fs.rm(note, { force: true });
  return false;
}

/** もう消さないと決めた: 途中の印を外す（残すと、利用者が片付けるときに「ロックされている」と断られる）。adding = 作っている途中の印も外す（自分が作っていたもののとき） */
export async function releaseCutOff(repo: string, root: string, { adding }: { adding: boolean }): Promise<void> {
  const cut = await cutOffWorktree(repo, root);
  if (cut === null || (cut === "adding" && !adding)) return;
  await git(repo).run(["worktree", "unlock", root]);
  await fs.rm(path.join(await adminOf(repo, root), NOTE), { force: true });
}

/**
 * 作り終えていない・消しかけのワークツリーに、ほかの誰かの手が入っているか（調べられなければ投げる）。sha = 取り出した（取り出している）コミット。
 * Kickoff が書くもの・途中で切れて欠けたファイル・消し始める前からあって変わっていないものは、数えない
 */
export async function touchedByOthers(repo: string, root: string, { sha, cut, own }: { sha: string | null; cut: "adding" | "removing" | null; own: OwnWrites }): Promise<boolean> {
  if (cut === "removing" && !(await exists(root))) return false;
  // 「.git」がないのに中身があるなら、Kickoff が作ったフォルダではない（消しかけなら、先に消えていることがある）
  if (cut === "adding" && !(await exists(path.join(root, ".git")))) return (await fs.readdir(root).catch(() => [])).length > 0;
  const { index, files, staged, missing } = await differing(repo, root, sha, own);
  if (cut === null && missing) return true;
  const note = cut === "removing" ? await noteOf(repo, root) : null;
  if (note ? note.index !== index : staged) return true;
  return Object.entries(files).some(([file, mark]) => note?.files[file] !== mark);
}

/** 消し始める直前の控え（ない・書いている途中で切れたなら null。どちらも、まだ何も消していないか、控える前の形で消し始めたもの） */
async function noteOf(repo: string, root: string): Promise<Note | null> {
  try {
    return JSON.parse(await fs.readFile(path.join(await adminOf(repo, root), NOTE), "utf8")) as Note;
  } catch {
    return null;
  }
}

interface Differing extends Note {
  /** 索引がコミットと違う */
  staged: boolean;
  /** コミットにあるファイルが欠けている */
  missing: boolean;
}

/** コミットと違うところ（Kickoff が書くものは除く） */
async function differing(repo: string, root: string, sha: string | null, own: OwnWrites): Promise<Differing> {
  const admin = await adminOf(repo, root);
  // 取り出し終える前は索引がない。そのまま比べると全部のファイルが「消した」「新しい」に見えるので、コミットから作って比べる
  const real = await exists(path.join(admin, "index"));
  const env = real ? {} : { GIT_INDEX_FILE: path.join(admin, SPARE_INDEX) };
  // 消しかけで .git がもうないことがあるので、管理フォルダを直に指す（指さないと、上のフォルダのリポジトリを読むことがある）
  const run = (...args: string[]) => git(root).run(["--git-dir", admin, "--work-tree", root, ...args], { env });
  if (!real) await run("read-tree", sha ?? "HEAD");
  // 無視しているフォルダと新しいフォルダは、「/」で終わる 1 行になる
  const lines = nulList(await run("status", "--porcelain=v2", "-z", "--no-renames", "--untracked-files=normal", "--ignored=matching"));
  const index = real ? createHash("sha256").update(await run("ls-files", "-s", "-z")).digest("hex") : null;
  const found: Differing = { index, files: {}, staged: false, missing: false };
  for (const line of lines) {
    const extra = line.startsWith("? ") || line.startsWith("! ");
    if (!extra && line[2] !== ".") found.staged = true;
    // 「1 XY sub mH mI mW hH hI パス」・ぶつかったものは「u XY sub m1 m2 m3 mW h1 h2 h3 パス」
    const file = extra ? line.slice(2) : line.split(" ").slice(line.startsWith("u ") ? 10 : 8).join(" ");
    const marks = await marksIn(root, file, own);
    if (marks === null) found.missing = true;
    else Object.assign(found.files, marks);
  }
  return found;
}

/** ファイル（フォルダなら中のすべて）の大きさと更新時刻。なければ null */
async function marksIn(root: string, file: string, own: OwnWrites): Promise<Record<string, string> | null> {
  const stat = await fs.lstat(path.join(root, file)).catch(() => null);
  if (stat === null) return null;
  const name = file.endsWith("/") ? file.slice(0, -1) : file;
  if (own(stat.isDirectory() ? `${name}/` : name)) return {};
  if (!stat.isDirectory()) return { [name]: `${stat.size}:${stat.mtimeMs}` };
  const marks: Record<string, string> = {};
  for (const inside of await fs.readdir(path.join(root, name))) Object.assign(marks, await marksIn(root, `${name}/${inside}`, own));
  return marks;
}
