// 移すために作ったものの片付け: 失敗したとき・［やめる］・アプリが途中で終了したあとの、どれも同じ手順を通る。
// 持っていった変更を先に元の場所へ戻し、戻せたときだけワークツリーを消す（ブランチも -D で消すので、変更もコミットも戻せない。迷ったら残して知らせる）
import fs from "node:fs";
import { fileNames } from "@shared/foundation/fileNames";
import type { GitWorktree } from "@shared/foundation/workplace";
import { localRef } from "@shared/foundation/worktreeBase";
import type { Project } from "@shared/projects/types";
import type { ChatStoreDeps, MoveBases } from "@/features/chat/core/index";
import { holderFinder } from "@/foundation/core/system/paths";
import { applyCarry, carriedFiles, carryMissing, findStash, pathsOverlap, stagedNames, unresolvedFiles, type CarriedChanges } from "@/foundation/core/workplace/carry";
import { restoreStashed } from "@/foundation/core/workplace/carryStash";
import { git, nulList } from "@/foundation/core/workplace/git";
import type { WorkplaceKit } from "@/foundation/core/workplace/kit";
import { shaOf } from "@/foundation/core/workplace/reads";
import { dropStash } from "@/foundation/core/workplace/stashes";
import { cutOffWorktree, listWorktrees, releaseRemoving, removeWorktree } from "@/foundation/core/workplace/worktrees";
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
  return discardWorktree(deps, project.repo_path, work, own);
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

const failedNote = (branch: string) => `移すために作ったワークツリー（${branch}）を消せませんでした`;

const folderNote = (folder: string) => `作りかけのフォルダが残っています: ${folder}（中を確かめて、要らなければ消してください）`;

const existingNote = (branch: string) => `もとからあるブランチ「${branch}」を使っていたので、ワークツリーもブランチも消さずに残しました。要らなければ片付けてください`;

async function discardWorktree(deps: CleanupDeps, repo: string, work: MoveWork, own: number | undefined): Promise<CleanupResult> {
  const { branch, folder } = work;
  if (work.how !== "branched") return { note: existingNote(branch), done: true };
  let list: GitWorktree[];
  try {
    list = await listWorktrees(repo, { fresh: true });
  } catch {
    return { note: `移すために作ったワークツリー（${branch}）を調べられませんでした`, done: false };
  }
  const kept = { note: keptNote(branch), done: true };
  // 情報を残し、あとでもう一度消せるようにする
  const failed = { note: failedNote(branch), done: false };
  const tip = await shaOf(repo, localRef(branch));
  const made = list.find((w) => w.path === folder);
  // 別のブランチに切り替えて使っている
  if (made && made.branch !== branch) return kept;
  if (!made) {
    const rest = await restFolder(folder);
    if (tip === null) return rest;
    // ブランチを作った直後か、ワークツリーだけ消したところで止まった（残すと、同じ名前でやり直せない）
    if (tip !== work.sha || list.some((w) => w.branch === branch) || (await reserved(deps, repo, branch, own))) return kept;
    return git(repo)
      .run(["branch", "-D", branch])
      .then(
        () => rest,
        () => failed,
      );
  }
  const cut = await cutOffWorktree(repo, made.root).catch(() => null);
  const halfMade = !work.ready && cut === "adding";
  // 前に消し始めたものは、そのとき手が入っていないのを確かめてある（欠けているのは、消しかけだから）
  const same = cut === "removing" ? tip === work.sha : work.ready ? work.mark !== null && (await stateMark(folder)) === work.mark : tip === work.sha && (halfMade || (await onlyOwnFiles(deps, made.root)));
  if (!same || (await reserved(deps, repo, branch, own))) return kept;
  // 待ちを挟まない確かめは、消す直前に行う
  if (inUse(deps, made.root) || deps.moveBases.movingTo(made.root, own) !== null || (deps.terminals()?.in(folder, null) ?? []).length > 0) return kept;
  return removeWorktree(repo, folder, { force: true, halfMade, deleteBranch: true }).then(
    () => CLEAN,
    () => failed,
  );
}

/** ワークツリーの一覧にないのに残ったフォルダ（作る途中で Git が強制終了したときなど）。誰のものか確かめられないので、空のときだけ消す */
async function restFolder(folder: string): Promise<CleanupResult> {
  await fs.promises.rmdir(folder).catch(() => {});
  return fs.existsSync(folder) ? { note: folderNote(folder), done: true } : CLEAN;
}

/** 片付けずにあきらめる（［片付けずに外す］・もう一度片付ける機会のないとき）。残っているかもしれないものの場所を伝える文を返す */
export async function leaveWork(repo: string, { how, branch, folder, carry }: MoveWork): Promise<string> {
  await releaseRemoving(repo, folder).catch(() => {});
  return [
    `${how === "branched" ? "移すために作った" : "使っていた"}ワークツリー（${branch}）が残っているかもしれません: ${folder}`,
    ...(carry ? [`持っていこうとした変更が元の場所（${carry.dir}）になければ、履歴の退避「${carry.tag}」に残っています`] : []),
  ].join("。");
}

const reserved = async ({ moveBases }: CleanupDeps, repo: string, branch: string, own: number | undefined) => (await moveBases.reservedBy(repo, [localRef(branch)], own)) !== null;

/** 用意の途中のワークツリーに、作る処理が書くもののほかは何もないか（読めなければ、ないとは言えない） */
async function onlyOwnFiles({ workplace }: CleanupDeps, root: string): Promise<boolean> {
  // 無視しているフォルダは、中を 1 つずつ出さずに「/」で終わる 1 行になる
  const status = await git(root)
    .run(["status", "--porcelain=v2", "-z", "--untracked-files=all", "--ignored=matching"])
    .catch(() => null);
  return status !== null && nulList(status).every((line) => line.startsWith("! ") && workplace.creator().writes(line.slice(2)));
}

/** 中を作業場所や本体のフォルダにしているもの（同じリポジトリの別のフォルダを本体にしたプロジェクトも、同じワークツリーを使う） */
function inUse({ store }: CleanupDeps, root: string): boolean {
  const inside = holderFinder([root]);
  return [...store.chats.worktreePlaces().map((place) => place.path), ...store.projects.list().map((p) => p.repo_path)].some((dir) => inside(dir) !== null);
}
