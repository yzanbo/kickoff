import path from "node:path";
import { listBackups } from "@/foundation/core/db/backup";
import { DB_FILE } from "@/foundation/core/db/db";
import { DATABASE_MARK, readMeta } from "@/foundation/core/db/meta";
import { givesUpFiles, prepareRestore, restoredMigrationBackupOf, writeRestorePlan, type FreshFolder, type RestorePlan } from "@/foundation/core/db/restore";
import { assertDatabasePresent, findUsable, StartError, startFailureOf } from "@/foundation/core/db/startFailure";
import { closeKernel, createKernel, type Kernel } from "@/foundation/core/kernel";
import { serveCore, stopFeatures } from "@/foundation/core/serve";
import { UPLOADS_FOLDER } from "@/features/attachments/core/index";
import { FILE_SNAPSHOTS_FOLDER } from "@/features/chat/core/index";
import { rememberReplaced } from "@/features/dbBackup/core/index";
import { runFolderMove } from "@/features/folderMove/core/index";
import { TRASH_FOLDER } from "@/features/trash/core/index";
import { ALL_SETTINGS } from "@/app/shared/settings";
import { repairRestoredDb, repairRestoredFiles, RESTORE_FILE_STEPS } from "./afterRestore";
import { assembleCore, type AppAssembly } from "./assemble";
import { MIGRATIONS } from "./migrations";
import { prepareCore } from "./prepare";
import { realEnv } from "./realEnv";
import type { Core, CoreEnv, CoreOptions } from "./types";

/** DB と組で使うフォルダ。DB だけを空から始めると中身がどこからも使われていないように見えて片付くので、新しく始めるときはよける（AI の設定の写しは DB に依らない） */
const FRESH_FOLDERS: readonly FreshFolder[] = [{ name: TRASH_FOLDER }, { name: UPLOADS_FOLDER }, { name: FILE_SNAPSHOTS_FOLDER, keep: ["ai-config"] }];

const LATEST = MIGRATIONS.at(-1)?.version ?? 0;

/**
 * Kickoff のコア（DB・エージェント実行・HTTP API）を起動する（envOf = 外の世界の API の作り方。テストが偽物を渡す）: DB の入れ替え（選んだとき・前の続き）→ 土台を開く → 機能を組み立てる →
 * 待ち受けて機能を始める。Electron にもヘッドレスにも依存しない。失敗は、原因と選べるものを付けて StartError で投げる
 */
export async function startCore(opts: CoreOptions, envOf: (opts: CoreOptions) => CoreEnv = realEnv): Promise<Core> {
  try {
    return await start(opts, envOf);
  } catch (e) {
    throw new StartError(startFailureOf(e, opts.dataDir, LATEST, Date.now()), e);
  }
}

async function start(opts: CoreOptions, envOf: (opts: CoreOptions) => CoreEnv): Promise<Core> {
  const plan = prepareRestore({ dataDir: opts.dataDir, choice: opts.choice ?? null, now: Date.now(), latest: LATEST, freshFolders: FRESH_FOLDERS });
  if (plan?.kind !== "fresh") assertDatabasePresent(opts.dataDir, FRESH_FOLDERS, Date.now());
  // 土台（保存先・Bus・DB）
  const k = createKernel({
    dataDir: opts.dataDir,
    port: opts.port,
    host: opts.host,
    staticDir: opts.staticDir,
    drawioEditorDir: opts.drawioEditorDir,
    platform: opts.platform,
    onChildProcess: opts.onChildProcess,
    migrationBackup: plan?.kind === "restore" ? restoredMigrationBackupOf(path.join(opts.dataDir, DB_FILE)) : undefined,
    onCompacting: () => opts.onStage?.("dbCompacting"),
    migrations: MIGRATIONS,
    settings: ALL_SETTINGS,
  });
  opts.onStage?.("dbOpened");
  const assembled = await assemble(k, envOf(plan?.state === "fix" && plan.kind === "restore" ? { ...opts, recoveredReason: "restored" } : opts), plan);
  const served = await serveCore(k, assembled, { listen: { host: k.paths.host, port: k.paths.port } });
  opts.onStage?.("listening");
  k.reclaim.start();
  const localUrl = `http://127.0.0.1:${k.paths.port}`;
  return {
    port: k.paths.port,
    token: served.token,
    localUrl,
    databaseMark: readMeta(k.db, DATABASE_MARK),
    bus: k.bus,
    databaseStats: () => assembled.apis.chat.stats(),
    runningChats: assembled.runningChats,
    lingeringWork: assembled.lingeringWork,
    workBeforeQuit: assembled.workBeforeQuit,
    pauseForQuit: assembled.pauseForQuit,
    // 別スレッドを渡されない起動（テスト）では控えも取らないので、戻す先もない
    restoreOffer: async () => (opts.backupWorker ? findUsable(listBackups(k.paths.dataDir, k.paths.databaseId, Date.now()), LATEST, opts.backupWorker) : null),
    awakeNeeds: assembled.awakeNeeds,
    settings: () => k.settings.get(),
    turns: assembled.apis.chat.runner,
    menubar: assembled.apis.notifications.menubar,
    browserLoginUrl: () => `${localUrl}/login?code=${served.browserLogin.issue()}`,
    terminals: assembled.terminals,
    // 止める順（機能 → 流れ続けている外部コマンド → … → ためた途中の返答 → HTTP → DB）は serveCore が決める
    close: served.close,
  };
}

/** 機能を組み立てる。入れ替えたあとなら、組み立ての前に DB を、あとにファイルを直す（どちらも待ち受けの前）。失敗したら DB を閉じてから投げる（続けて別の控えに入れ替えられるように） */
async function assemble(k: Kernel, env: CoreEnv, plan: RestorePlan | null): Promise<AppAssembly> {
  let assembled: AppAssembly | null = null;
  try {
    if (plan?.state === "fix") repairRestoredDb(k.db, plan);
    // 前の名前のフォルダの引っ越し（chat は組み立てのときに送信待ちを読み込み、あとから書き戻すので、それより前に DB のパスを直す）
    const folderMove = await runFolderMove(k, { defaultDir: env.notes.defaultDir, scope: env.folderMove.scope });
    assembled = assembleCore(k, env, { ...(await prepareCore(k, env)), folderMove });
    if (plan) await repairFiles(k, assembled, plan);
    return assembled;
  } catch (e) {
    if (assembled) await stopFeatures(k, assembled.features);
    closeKernel(k);
    throw e;
  }
}

/** ファイルの直しを飛ばしたことの知らせ */
const SKIPPED = { text: "控えに戻したあとのファイルの確かめが、続けて途中で止まったので、飛ばして起動しました。ゴミ箱のものは、日数がたっても消しません。", path: null };

/** ファイルの直し。ここまで来れば DB は使えるので、済まなかった機能の分だけを次の起動に残す（起動は止めない） */
async function repairFiles(k: Kernel, assembled: AppAssembly, plan: RestorePlan): Promise<void> {
  const { dataDir } = k.paths;
  if (givesUpFiles(plan)) {
    k.log.warn(`控えに戻したあとのファイルの直し（${plan.pending.join("・")}）が続けて途中で止まったので、飛ばします`);
    for (const f of assembled.features) if (plan.pending.includes(f.name)) f.skipAfterRestore?.();
    return rememberReplaced(k.db, plan, [SKIPPED], dataDir);
  }
  const files: RestorePlan = plan.state === "files" ? plan : { ...plan, state: "files", tries: 1, pending: plan.kind === "restore" ? [...RESTORE_FILE_STEPS] : [] };
  writeRestorePlan(dataDir, files);
  const { pending, leftovers } = await repairRestoredFiles(assembled.features, files.pending, { id: files.id, backupAt: files.backupAt ?? files.decidedAt, decidedAt: files.decidedAt }, k.log);
  rememberReplaced(k.db, files, leftovers, dataDir);
  writeRestorePlan(dataDir, pending.length > 0 ? { ...files, tries: 0, pending } : null);
}
