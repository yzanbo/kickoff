// 移すために作ったものの片付け: 失敗したとき・［やめる］・アプリが途中で終了したあとの、どれも同じ手順を通る。
// 持っていった変更を先に元の場所へ戻し、戻せたときだけワークツリーを消す（ブランチも -D で消すので、変更もコミットも戻せない。迷ったら残して知らせる）
import fs from "node:fs";
import path from "node:path";
import type { ReservationFix } from "@shared/chat/reservation";
import { errorMessage } from "@shared/foundation/errors";
import { fileNames } from "@shared/foundation/fileNames";
import type { GitWorktree } from "@shared/foundation/workplace";
import { localRef } from "@shared/foundation/worktreeBase";
import type { Project } from "@shared/projects/types";
import type { ChatStoreDeps, MoveBases } from "@/features/chat/core/index";
import { holderFinder } from "@/foundation/core/system/paths";
import { applyCarry, carriedFiles, carryMissing, findStash, pathsOverlap, stagedNames, unresolvedFiles, type CarriedChanges } from "@/foundation/core/workplace/carry";
import { restoreStashed } from "@/foundation/core/workplace/carryStash";
import { cutOffWorktree, envStarted, releaseCutOff, touchedByOthers, type CutOff, type OwnWrites } from "@/foundation/core/workplace/cutOff";
import { dropWorktreeRecord, folderStateOf, missingVolumeOf } from "@/foundation/core/workplace/folderState";
import { git } from "@/foundation/core/workplace/git";
import type { WorkplaceKit } from "@/foundation/core/workplace/kit";
import { shaOf } from "@/foundation/core/workplace/reads";
import { dropStash } from "@/foundation/core/workplace/stashes";
import { forgetWorktrees, listWorktrees, removeWorktree, worktreeRootFor } from "@/foundation/core/workplace/worktrees";
import type { RunningTerminalsPort } from "@/features/workplaceMove/core/target";
import { stateMark, type MoveWork, type WorkCarry } from "./work";

export interface CleanupDeps {
  store: Pick<ChatStoreDeps, "chats" | "projects">;
  /** 作業場所で動いている内蔵ターミナル（terminal が登録した関数。なければ見ない） */
  terminals: () => RunningTerminalsPort | null;
  /** 作ったブランチを、ほかのチャットが移る予約の元に選んでいるか */
  moveBases: Pick<MoveBases, "reservedBy" | "movingTo">;
  /** ワークツリーを作る人（作るときに書くファイルを聞く） */
  workplace: Pick<WorkplaceKit, "creator">;
}

/** 片付けの答え。note = 残したものを利用者に伝える文（なければ null）、done = 調べ終えたか（false なら、あとでもう一度片付ける。外付けのディスクが外れているなど） */
export interface CleanupResult {
  note: string | null;
  done: boolean;
  /** 作ったワークツリーを残した: whole = 用意が済んでいる・part = 用意か片付けの途中で、欠けたファイルがあるかもしれない */
  left?: "whole" | "part";
}

const CLEAN: CleanupResult = { note: null, done: true };

/** own = 片付ける予約のチャット（自分の予約は、使っている相手に数えない） */
export async function cleanupWork(deps: CleanupDeps, project: Pick<Project, "repo_path">, work: MoveWork, own?: number): Promise<CleanupResult> {
  if (work.carry) {
    const returned = await returnWorkCarry(project.repo_path, work.carry);
    if (!returned.done) return returned;
    // 戻せなかった変更は、作ったワークツリーにも入っていることがある
    if (returned.note !== null) return { done: true, note: `${returned.note}。${leftNote(work.branch)}` };
  }
  return discardWorktree(deps, project.repo_path, work, own).catch((e: unknown) => ({ note: `${failedNote(work.branch)}（${errorMessage(e)}）`, done: false }));
}

/**
 * ［やり直す］の前の片付け。同じ名前（branch）で作り直すのに、手の入った作りかけが残るなら、始めずに止める
 * （そのまま使うと、欠けたファイルを「消した」ものとしてコミットしうる）。別の名前なら、残して進む
 */
export async function cleanupForRetry(deps: CleanupDeps, project: Pick<Project, "repo_path">, work: MoveWork, branch: string | null, own?: number): Promise<CleanupResult & { fix?: ReservationFix }> {
  const result = await cleanupWork(deps, project, work, own);
  if (result.left === undefined || work.branch !== branch) return result;
  // もとからあったブランチの、用意の済んだワークツリーは、そのまま使って始まる
  if (result.left === "whole" && work.how !== "branched") return CLEAN;
  return { done: false, fix: "name", note: stuckNote(work, result.left) };
}

/** 退避を探して、元の場所へ戻す（退避がなければ、入れる前に止まったか、もう戻し終えている） */
async function returnWorkCarry(repo: string, { dir, tag, deleted }: WorkCarry): Promise<CleanupResult> {
  let sha: string | null;
  try {
    // 退避の一覧は、同じリポジトリのどの作業場所から見ても同じ（元の作業場所がもうなくても探せる）
    sha = await findStash(repo, tag);
  } catch {
    return { done: false, note: `持っていこうとした変更の退避「${tag}」を調べられませんでした` };
  }
  if (sha === null) return CLEAN;
  if (!fs.existsSync(dir)) return { done: true, note: leftoverNote(tag, []) };
  return { done: true, note: await returnCarry(dir, { sha, tag, deleted }) };
}

/** 持っていった変更を元の場所へ戻し、退避を消す。戻せなければ（ほかのチャットが同じファイルを書き換えたなど）退避を残し、利用者に伝える文を返す */
async function returnCarry(dir: string, carried: CarriedChanges): Promise<string | null> {
  try {
    await applyCarry(dir, carried);
  } catch {
    await restoreRest(dir, carried).catch(() => {});
    // 待つ間に元の場所でコミットが進んでいると、ぶつかった印つきで入る（消えたのではないので、分けて伝える）
    const unresolved = await unresolvedFiles(dir).catch((): string[] => []);
    const missing = await carryMissing(dir, carried).catch(() => null);
    const files = missing ? [...missing.tracked, ...missing.untracked].filter((file) => !unresolved.includes(file)) : [];
    // 元の場所から外せていなかった新しいファイルがあると、もうあるので失敗と返る。どれもその中身であるなら、戻せている
    if (!missing || files.length + unresolved.length > 0) return leftoverNote(carried.tag, files, unresolved);
  }
  await dropStash(dir, carried.sha).catch(() => {});
  return null;
}

/**
 * 全部を断られたとき（待つ間にほかのチャットが 1 つのファイルを書き換えた・関係のないファイルをステージしたなど）、戻せるものだけを戻す。
 * ほかの誰かが、持っていったのと同じファイルをステージしていれば、その中身を捨てることになるので触らない
 */
async function restoreRest(dir: string, carried: CarriedChanges): Promise<void> {
  const staged = await stagedNames(git(dir), "HEAD");
  const ours = staged.length > 0 ? await carriedFiles(dir, carried) : [];
  if (!pathsOverlap(staged, ours)) await restoreStashed(dir, carried, { keepStaged: staged.length > 0 });
}

/** 元の場所へ戻せなかった変更の知らせ */
function leftoverNote(tag: string, files: string[], unresolved: string[] = []): string {
  const names = [
    ...(files.length ? [`戻らなかったファイル: ${fileNames(files)}`] : []),
    ...(unresolved.length ? [`元の場所でぶつかったまま残っているファイル: ${fileNames(unresolved)}（中身を直し、変更の画面で解決済みにしてください）`] : []),
  ];
  return `持っていこうとしたコミットしていない変更を、元の場所へ戻せませんでした。変更は消さずに、履歴の退避「${tag}」に残してあります${names.length ? `。${names.join("。")}` : ""}`;
}

const leftNote = (branch: string) => `移すために作ったワークツリー（${branch}）も残しました。要らなければ片付けてください`;

const keptNote = (branch: string) => `移すために作ったワークツリー（${branch}）は、そのあとで使われているか、中身が変わっているので、消さずに残しました。要らなければ片付けてください`;

const stuckNote = ({ branch, folder }: MoveWork, left: "whole" | "part") =>
  `前に作ったワークツリー（${branch}）が使われているか、中身が変わっているので、やり直せませんでした: ${folder}${left === "part" ? PARTIAL_NOTE : ""}。予約をやめてから片付けるか、別の名前で始めてください`;

const failedNote = (branch: string) => `移すために作ったワークツリー（${branch}）を消せませんでした`;

const folderNote = (folder: string) => `作りかけのフォルダが残っています: ${folder}（中を確かめて、要らなければ消してください）`;

/** 作る・消す途中で止まったものを残すときの続き（そのまま使うと、足りないファイルを「消した」ものとしてコミットしうる） */
const PARTIAL_NOTE = "。用意か片付けの途中なので、足りないファイルがあるかもしれません";

const existingNote = (branch: string) => `もとからあるブランチ「${branch}」を使っていたので、ワークツリーもブランチも消さずに残しました。要らなければ片付けてください`;

/**
 * 作ったワークツリーを、手が入っていなければ消す。新しく作ったブランチは一緒に消し、もとからあったブランチ（checked_out）は残す。
 * もとからあったブランチのワークツリーは、用意が済んでいれば残す（次にそのブランチで始めるとき、そのまま使える）。もうあったワークツリー（reused）は触らない
 */
async function discardWorktree(deps: CleanupDeps, repo: string, work: MoveWork, own: number | undefined): Promise<CleanupResult> {
  const { branch, folder } = work;
  const ours = work.how === "branched";
  const existing: CleanupResult = { note: existingNote(branch), done: true, left: "whole" };
  if (work.how === "reused") return existing;
  let list: GitWorktree[];
  try {
    list = await listWorktrees(repo, { fresh: true });
  } catch {
    return { note: `移すために作ったワークツリー（${branch}）を調べられませんでした`, done: false };
  }
  const kept = { note: ours ? keptNote(branch) : existingNote(branch), done: true };
  // 情報を残し、あとでもう一度消せるようにする
  const failed = { note: failedNote(branch), done: false };
  const tip = await shaOf(repo, localRef(branch));
  const found = list.find((w) => w.path === folder);
  // ブランチのない状態で使っていたら、記録を外すと中のコミットを見つけられなくなる。別のブランチなら、動かしただけのほかのワークツリーかもしれない。どちらも下で残す
  const gone = found !== undefined && found.branch === branch && !fs.existsSync(found.root);
  if (gone) {
    const stuck = await dropGone(repo, found);
    if (stuck !== null) return { note: `${failedNote(branch)}（${stuck}）`, done: false };
    list = list.filter((w) => w !== found);
  }
  if (!ours && work.ready && found && !gone) return existing;
  const made = gone ? undefined : found;
  // 別のブランチに切り替えて使っている
  if (made && made.branch !== branch) return keep(repo, made.root, work, { ...kept, left: "part" });
  if (!made) {
    const rest = await restFolder(repo, branch, folder);
    if (tip === null || !ours) return rest;
    // ブランチを作った直後か、ワークツリーだけ消したところで止まった（残すと、同じ名前でやり直せない）
    if (tip !== work.sha || list.some((w) => w.branch === branch) || (await reserved(deps, repo, branch, own))) return kept;
    return git(repo)
      .run(["branch", "-D", branch])
      .then(
        () => rest,
        () => failed,
      );
  }
  const cut = await cutOffWorktree(repo, made.root);
  const partial: CleanupResult = cut !== null || !work.ready ? { ...kept, note: `${kept.note}${PARTIAL_NOTE}`, left: "part" } : { ...kept, left: "whole" };
  const env = work.ready || (await envStarted(repo, made.root).catch(() => false));
  const writes: OwnWrites = (file) => deps.workplace.creator().writes(file, env);
  if (!(await asMade(repo, made, work, { tip, cut, own: writes })) || (ours && (await reserved(deps, repo, branch, own)))) return keep(repo, made.root, work, partial);
  // 待ちを挟まない確かめは、消す直前に行う
  if (inUse(deps, made.root) || deps.moveBases.movingTo(made.root, own) !== null || (deps.terminals()?.in(folder, null) ?? []).length > 0) return keep(repo, made.root, work, partial);
  return removeWorktree(repo, folder, { force: true, halfMade: !work.ready && cut === "adding", deleteBranch: ours, own: writes }).then(
    () => CLEAN,
    () => failed,
  );
}

/**
 * フォルダを手で消されたワークツリーの記録を外す（残すと、消すことも同じ名前で作り直すこともできない）。外せなければ理由。
 * 外付けのディスクが外れているだけなら外さない（つなぎ直したときに、中の作業が Git とのつながりを失う）
 */
async function dropGone(repo: string, { root, locked }: GitWorktree): Promise<string | null> {
  const volume = await missingVolumeOf(root);
  if (volume !== null) return `ワークツリーのあるディスク「${volume}」が見えません。つなぎ直してから、もう一度試してください`;
  if (locked && (await cutOffWorktree(repo, root)) === null) return "ロックされています。git worktree unlock で外してから、もう一度試してください";
  await dropWorktreeRecord(repo, root);
  forgetWorktrees(repo);
  return null;
}

/** 残すと決めた: 途中のロックを外す（残すと、git worktree remove がロックを理由に断る）。途中だったことの印は残り、欠けたファイルが戻るまで使い始めない */
async function keep(repo: string, root: string, work: MoveWork, kept: CleanupResult): Promise<CleanupResult> {
  await releaseCutOff(repo, root, { adding: !work.ready }).catch(() => {});
  forgetWorktrees(repo);
  return kept;
}

/**
 * ワークツリーの一覧にないのに残ったフォルダ（作る途中で Git が強制終了したときなど）。誰のものか確かめられないので、空のときだけ消す。
 * 作業するフォルダは、ワークツリーの中のフォルダのこともあるので、一番上で見る（中だけを見ると、残骸に気づかず「片付いた」と答える）
 */
async function restFolder(repo: string, branch: string, folder: string): Promise<CleanupResult> {
  const top = await worktreeRootFor(repo, branch).catch(() => folder);
  const root = folder.startsWith(top + path.sep) ? top : folder;
  for (const dir of [folder, root]) await fs.promises.rmdir(dir).catch(() => {});
  return fs.existsSync(root) ? { note: folderNote(root), done: true } : CLEAN;
}

/** 片付けずにあきらめる（［片付けずに外す］・もう一度片付ける機会のないとき）。残っているかもしれないものの場所を伝える文を返す */
export async function leaveWork(repo: string, work: MoveWork): Promise<string> {
  const { how, branch, folder, carry } = work;
  const made = (await listWorktrees(repo, { fresh: true }).catch(() => [])).find((w) => w.path === folder);
  // もうあったワークツリー（reused）の途中の印は、ほかの誰かが作っているもの
  if (made && how !== "reused") await releaseCutOff(repo, made.root, { adding: !work.ready }).catch(() => {});
  forgetWorktrees(repo);
  return [
    `${how === "branched" ? "移すために作った" : "使っていた"}ワークツリー（${branch}）が残っているかもしれません: ${folder}`,
    ...(carry ? [`持っていこうとした変更が元の場所（${carry.dir}）になければ、履歴の退避「${carry.tag}」に残っています`] : []),
  ].join("。");
}

const reserved = async ({ moveBases }: CleanupDeps, repo: string, branch: string, own: number | undefined) => (await moveBases.reservedBy(repo, [localRef(branch)], own)) !== null;

/**
 * ワークツリーが、Kickoff が作ったときのままか（調べられなければ投げる。「手が入った」と決めると、作りかけの情報を捨ててしまう）。
 * 用意が済んでいれば、済んだときの様子の印と比べる。途中・消しかけなら、Kickoff が書くもののほかに何も入っていないかを見る
 */
async function asMade(repo: string, made: GitWorktree, work: MoveWork, { tip, cut, own }: { tip: string | null; cut: CutOff | null; own: OwnWrites }): Promise<boolean> {
  if (!work.ready || cut !== null) return tip === work.sha && !(await touchedByOthers(repo, made.root, { sha: work.sha, cut, own }));
  if (work.mark === null) return false;
  const now = await stateMark(work.folder);
  // 「.git」が書き換えられて読めないのは、手が入ったもの（待っても読めるようにならない）
  if (now === null && fs.existsSync(work.folder) && (await folderStateOf(repo, made.root)) === "present") throw new Error("変更の様子を読めませんでした");
  return now === work.mark;
}

/** 中を作業場所や本体のフォルダにしているもの（同じリポジトリの別のフォルダを本体にしたプロジェクトも、同じワークツリーを使う） */
function inUse({ store }: CleanupDeps, root: string): boolean {
  const inside = holderFinder([root]);
  return [...store.chats.worktreePlaces().map((place) => place.path), ...store.projects.list().map((p) => p.repo_path)].some((dir) => inside(dir) !== null);
}
