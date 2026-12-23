import { z } from "zod";
import type { BranchRenamed, GitApi } from "@/features/git/core/index";
import { gitBlame } from "@/features/git/core/blame";
import { deletedRefs, mergePreview, resolveConflict, runBranchAction, runOperationAction } from "@/features/git/core/branches";
import { commitStaged, discardPaths, fetchRemote, gitDiff, gitOriginal, pullBranch, stagePaths, unstagePaths } from "@/features/git/core/changes";
import { gitBranchNames, gitCommitContains, gitCommitDetail, gitCommitDiff, gitCommitPatch, gitFileAt, gitLog, gitLogThrough, gitRefs } from "@/features/git/core/history";
import { commitSubjects, type CommitSearch } from "@/features/git/core/commitSearch";
import { workplaceFiles } from "@/foundation/core/files/folderFiles";
import { GIT_RESET_MODES } from "@shared/git/labels";
import { gitStatus } from "@/features/git/core/status";
import { gitCompare, gitCompareDiff } from "@/features/git/core/compare";
import { forcePushPreview } from "@/features/git/core/forcePush";
import { pushBranch, pushDestinationSchema, pushTargetInfo } from "@/features/git/core/push";
import { resetIntoTrash, resetPreview } from "@/features/git/core/resetTrash";
import type { MoveBases } from "@/features/chat/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import { gitContract } from "@shared/git/contract";
import type { Project } from "@shared/projects/types";
import type { RemoteGit } from "@/foundation/core/workplace/kit";
import { implement, type Param } from "@/foundation/core/http/implement";
import { branchName, flagOn, repoPath, workdirQuery } from "@/foundation/core/http/zodParts";

const diffQuerySchema = workdirQuery.extend({ path: repoPath, old: repoPath.optional(), staged: flagOn("0") });
/** コミットの番号（短い形も。16 進の形かはコアの assertCommitHash が確かめる） */
const commitHash = z.string().min(4).max(64);
/** 比べる両端（to を省けば作業場所） */
const compareQuery = workdirQuery.extend({ from: commitHash, to: commitHash.optional() });

/** Git の操作をしてから、新しい状態を返す（操作の失敗は 400） */
async function gitAction(dir: string, action: () => Promise<void>) {
  await action();
  return gitStatus(dir);
}

/** ブランチ・タグの名前（手元・リモート・タグ・コミットの番号）。「-」で始まる名前はコアが断る */
const refName = z.string().trim().min(1).max(255);
/** まとめて当てるコミット（履歴で選んだもの。当てる順に並べる） */
const commitHashes = z.array(refName).min(1).max(1000);
/** 退避のコミット（省かない番号だけ） */
const stashHash = z.string().regex(/^[0-9a-f]{40,64}$/);

/** ブランチ・タグの操作の本文（履歴の左の一覧・コミットのチップの右クリック） */
const branchActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("checkout"), branch: refName }),
  z.object({ action: z.literal("checkout_remote"), remote_branch: refName, name: branchName }),
  z.object({ action: z.literal("checkout_detached"), ref: refName }),
  z.object({ action: z.literal("fast_forward"), branch: refName }),
  z.object({ action: z.literal("pull"), branch: refName }),
  z.object({ action: z.literal("push"), branch: refName, destination: pushDestinationSchema.optional() }),
  z.object({ action: z.literal("merge"), branch: refName }),
  z.object({ action: z.literal("rebase"), branch: refName }),
  z.object({ action: z.literal("create_branch"), name: branchName, from: refName, checkout: z.boolean() }),
  z.object({ action: z.literal("create_tag"), name: refName, at: refName, message: z.string().max(10_000).nullable(), push: z.boolean() }),
  z.object({ action: z.literal("set_upstream"), branch: refName, upstream: refName.nullable() }),
  z.object({ action: z.literal("rename_branch"), branch: refName, name: branchName }),
  z.object({ action: z.literal("delete_branch"), branch: refName, force: z.boolean(), remote: z.boolean() }),
  z.object({ action: z.literal("delete_remote_branch"), remote_branch: refName }),
  z.object({ action: z.literal("push_tag"), name: refName }),
  z.object({ action: z.literal("delete_tag"), name: refName, remote: z.boolean() }),
  z.object({ action: z.literal("force_push"), branch: refName, expect: commitHash }),
  z.object({ action: z.literal("stash_save"), message: z.string().max(10_000).nullable(), include_untracked: z.boolean() }),
  z.object({ action: z.literal("stash_pop"), hash: stashHash }),
  z.object({ action: z.literal("stash_apply"), hash: stashHash }),
  z.object({ action: z.literal("stash_drop"), hash: stashHash }),
  z.object({ action: z.literal("cherry_pick"), hashes: commitHashes }),
  z.object({ action: z.literal("revert"), hashes: commitHashes }),
  z.object({ action: z.literal("reset"), to: refName, mode: z.enum(GIT_RESET_MODES) }),
  z.object({ action: z.literal("restore_files"), ref: refName.nullable(), paths: z.array(repoPath).min(1).max(1000) }),
  z.object({ action: z.literal("reword"), hash: commitHash, message: z.string().max(10_000) }),
]);

/** ステージ・ステージの取り消し・変更を捨てるの本文 */
const pathsBody = z.object({ paths: z.array(repoPath).min(1).max(5000) });
/** パスの :hash はそのまま渡す（git が知らない名前なら 400） */
const hashParam: Param<string> = { parse: (raw) => raw };

/**
 * 作業場所の Git（ソース管理の状態・差分・ステージ・コミット・プッシュ・プル・履歴・ブランチの操作）。操作するフォルダは取り決めの workdir: true が ?worktree= から解く。
 * ファイルの一覧・中身は files の routes/files.ts、ワークツリーは worktrees の routes/worktrees.ts
 */
export function gitRoutes({ remoteGit, projectParam, withRepoLock, branchRenamed, moveBases, autoFetch, trash, commitSearch }: {
  remoteGit: RemoteGit;
  /** リセットで外れたコミットを入れる Kickoff のゴミ箱 */
  trash: Pick<TrashApi, "addRecord" | "items">;
  projectParam: Param<Project>;
  withRepoLock: GitApi["withRepoLock"];
  /** 登録されたもの（GitApi.onBranchRenamed）を順に呼ぶ */
  branchRenamed: BranchRenamed;
  /** 移る予約の元に選んだブランチは消さない */
  moveBases: Pick<MoveBases, "assertFree">;
  autoFetch(dir: string, run: () => Promise<void>): Promise<void>;
  /** ⌘K のコミットの検索（作業場所ごとの記録を持つもの。コアに 1 つ） */
  commitSearch: CommitSearch;
}) {
  /** 変更する操作（リポジトリの鍵の中で。自動のフェッチの途中なら終わるのを待ち、終わったら新しい状態を返す） */
  const userAction = (dir: string, action: () => Promise<void>) => withRepoLock(dir, "user", () => gitAction(dir, action));
  return implement(gitContract, {
    context: { projectId: projectParam, hash: hashParam },
    "GET /api/projects/:projectId/git/status": { query: workdirQuery, run: ({ workdir }) => gitStatus(workdir) },
    "GET /api/projects/:projectId/git/diff": { query: diffQuerySchema, run: ({ workdir, query }) => gitDiff(workdir, query.path, query.staged, query.old) },
    // 差分の元の中身（差分から編集するとき、左に並べる。staged なら HEAD、そうでなければ索引）
    "GET /api/projects/:projectId/git/original": { query: diffQuerySchema, run: ({ workdir, query }) => gitOriginal(workdir, query.path, query.staged, query.old) },
    // 行ごとの変更の記録（git blame。エディタのいまの行の右に、いつ誰が変えたかを出す。Git で管理していないファイルは null）
    "GET /api/projects/:projectId/git/blame": { query: workdirQuery.extend({ path: repoPath }), run: ({ workdir, query }) => gitBlame(workdir, query.path) },
    // ステージ・ステージの取り消し・変更を捨てる（元に戻す）・コミット・プッシュ。終わったら新しい状態を返す
    "POST /api/projects/:projectId/git/stage": { query: workdirQuery, body: pathsBody, run: ({ workdir, body }) => userAction(workdir, () => stagePaths(workdir, body.paths)) },
    "POST /api/projects/:projectId/git/unstage": { query: workdirQuery, body: pathsBody, run: ({ workdir, body }) => userAction(workdir, () => unstagePaths(workdir, body.paths)) },
    "POST /api/projects/:projectId/git/discard": { query: workdirQuery, body: pathsBody, run: ({ workdir, body }) => userAction(workdir, () => discardPaths(workdir, body.paths)) },
    "POST /api/projects/:projectId/git/commit": {
      query: workdirQuery,
      body: z.object({ message: z.string().max(10_000), amend: z.boolean().optional() }),
      run: ({ workdir, body }) => userAction(workdir, () => commitStaged(workdir, body.message, body.amend)),
    },
    "GET /api/projects/:projectId/git/push-target": { query: workdirQuery.extend({ branch: refName.optional() }), run: ({ workdir, query }) => pushTargetInfo(workdir, query.branch) },
    "POST /api/projects/:projectId/git/push": {
      query: workdirQuery,
      body: z.object({ destination: pushDestinationSchema.optional() }),
      run: ({ workdir, body }) => userAction(workdir, () => pushBranch(workdir, remoteGit, { destination: body.destination })),
    },
    // 履歴（読むだけ）
    "GET /api/projects/:projectId/git/refs": { query: workdirQuery, run: ({ workdir }) => gitRefs(workdir) },
    "GET /api/projects/:projectId/git/log": {
      query: workdirQuery.extend({ skip: z.coerce.number().int().min(0).default(0), path: repoPath.optional() }),
      run: ({ workdir, query }) => gitLog(workdir, query.skip, undefined, query.path),
    },
    "GET /api/projects/:projectId/git/log-through": {
      query: workdirQuery.extend({ hash: commitHash }),
      run: ({ workdir, query }) => gitLogThrough(workdir, query.hash),
    },
    // ⌘K のコミットの節（題・本文・番号で探す）と、最近開いたコミットの題・ブランチの節（名前といまのブランチか）
    "GET /api/projects/:projectId/git/commit-search": { query: workdirQuery.extend({ q: z.string().max(200) }), run: ({ workdir, query }) => commitSearch.search(workdir, query.q) },
    "GET /api/projects/:projectId/git/commit-subjects": {
      query: workdirQuery.extend({ hashes: z.string().max(5000).default("") }),
      run: ({ workdir, query }) => commitSubjects(workdir, query.hashes.split(",").filter(Boolean)),
    },
    "GET /api/projects/:projectId/git/branch-names": { query: workdirQuery, run: ({ workdir }) => gitBranchNames(workdir) },
    "GET /api/projects/:projectId/git/commits/:hash": { query: workdirQuery, run: ({ workdir, hash }) => gitCommitDetail(workdir, hash) },
    "GET /api/projects/:projectId/git/commits/:hash/diff": {
      query: workdirQuery.extend({ path: repoPath, old: repoPath.optional() }),
      run: ({ workdir, hash, query }) => gitCommitDiff(workdir, hash, query.path, query.old),
    },
    // そのコミットのときのファイルの中身（詳細の「ファイル全体」）
    "GET /api/projects/:projectId/git/commits/:hash/file": { query: workdirQuery.extend({ path: repoPath }), run: ({ workdir, hash, query }) => gitFileAt(workdir, hash, query.path) },
    // コミットのパッチ（右クリックの「パッチをコピー」。path を付ければそのファイルだけ）と、コミットを含むブランチ・タグ（「含まれているブランチ・タグ」）
    "GET /api/projects/:projectId/git/commits/:hash/patch": {
      query: workdirQuery.extend({ path: repoPath.optional(), old: repoPath.optional() }),
      run: ({ workdir, hash, query }) => gitCommitPatch(workdir, hash, query.path, query.old),
    },
    "GET /api/projects/:projectId/git/commits/:hash/contains": { query: workdirQuery, run: ({ workdir, hash }) => gitCommitContains(workdir, hash) },
    // 比べる（コミットの右クリックの「いまの作業場所と比べる」・2 つ選んだときの「選んだ 2 つのコミットを比べる」）
    "GET /api/projects/:projectId/git/compare": { query: compareQuery, run: ({ workdir, query }) => gitCompare(workdir, query.from, query.to ?? null) },
    "GET /api/projects/:projectId/git/compare/diff": {
      query: compareQuery.extend({ path: repoPath, old: repoPath.optional() }),
      run: ({ workdir, query }) => gitCompareDiff(workdir, query.from, query.to ?? null, query.path, query.old),
    },
    // 作業場所にいまファイルがあるか（コミットのファイルの右クリックで、開く・外のアプリの項目を出すか決める）
    "GET /api/projects/:projectId/git/file-exists": {
      query: workdirQuery.extend({ path: repoPath }),
      run: async ({ workdir, query }) => ({ exists: await workplaceFiles(workdir).exists(query.path) }),
    },
    // フェッチ（リモートの情報を取ってくる。作業中のファイルは変えない。auto は画面が裏で頼む自動のフェッチで、飛ばすかはコアが決め、失敗は知らせない）・プル（早送りで最新にする）
    "POST /api/projects/:projectId/git/fetch": {
      query: workdirQuery,
      body: z.object({ auto: z.boolean().optional() }),
      run: async ({ workdir, body }) => {
        if (!body.auto) return userAction(workdir, () => fetchRemote(workdir, remoteGit));
        await autoFetch(workdir, () => fetchRemote(workdir, remoteGit));
        return gitStatus(workdir);
      },
    },
    "POST /api/projects/:projectId/git/pull": { query: workdirQuery, run: ({ workdir }) => userAction(workdir, () => pullBranch(workdir, remoteGit)) },
    // ブランチ・タグの操作（チェックアウト・プッシュ・マージなど）。終わったら状態と、衝突して止まったら衝突したファイルを返す。
    // リセットで外れるコミットがあれば、ゴミ箱に入れてその項目も返す
    "POST /api/projects/:projectId/git/branch-action": {
      query: workdirQuery,
      body: branchActionSchema,
      run: ({ workdir: dir, body, projectId: project }) => withRepoLock(dir, "user", async () => {
        await moveBases.assertFree(dir, await deletedRefs(dir, body));
        const run = () => runBranchAction(dir, body, remoteGit);
        const { conflicts, trashed } = body.action === "reset" ? await resetIntoTrash(trash, project, dir, body.to, run) : { ...(await run()), trashed: null };
        if (body.action === "rename_branch") await branchRenamed(dir, body.branch, body.name);
        return { status: await gitStatus(dir), conflicts, trashed };
      }),
    },
    // マージ・リベースの前の見込み（取り込むものがあるか・早送りで済むか・衝突しそうなファイル）
    "GET /api/projects/:projectId/git/merge-preview": { query: workdirQuery.extend({ branch: refName }), run: ({ workdir, query }) => mergePreview(workdir, query.branch) },
    // 強制プッシュの前の見込み（確かめのダイアログに、リモートから消えるコミットを添える）
    "GET /api/projects/:projectId/git/force-push-preview": {
      query: workdirQuery.extend({ branch: refName, amend: flagOn("0") }),
      run: ({ workdir, query }) => forcePushPreview(workdir, query.branch, query.amend),
    },
    // リセットの前の見込み（確かめのダイアログに、どのブランチからもたどれなくなるコミットを添える）
    "GET /api/projects/:projectId/git/reset-preview": { query: workdirQuery.extend({ to: refName }), run: ({ workdir, query }) => resetPreview(workdir, query.to) },
    // 途中で止まっているマージ・リベースなどを、取りやめる・続ける・飛ばす
    "POST /api/projects/:projectId/git/operation": {
      query: workdirQuery,
      body: z.object({ action: z.enum(["abort", "continue", "skip"]) }),
      run: ({ workdir: dir, body }) => withRepoLock(dir, "user", async () => {
        const { conflicts } = await runOperationAction(dir, body.action);
        return { status: await gitStatus(dir), conflicts, trashed: null };
      }),
    },
    // 衝突したファイルを解く（こちらの中身・取り込む側の中身を使う・いまの中身で解決済みにする）
    "POST /api/projects/:projectId/git/resolve": {
      query: workdirQuery,
      body: z.object({ path: repoPath, how: z.enum(["ours", "theirs", "mark"]) }),
      run: ({ workdir: dir, body }) => userAction(dir, () => resolveConflict(dir, body.path, body.how)),
    },
  });
}
