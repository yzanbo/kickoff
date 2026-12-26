// Electron なしでコアだけを起動する（開発・動作確認用。保存先とポートは開発用: appEnv.ts）
import path from "node:path";
import { DRAWIO_EDITOR_FILES } from "@shared/foundation/drawioEditor";
import { macosPlatform } from "@/foundation/core/platform/macos/index";
import { APP_ENVS, appDataDir } from "@/foundation/core/system/appEnv";
import { seedDevData } from "@/foundation/core/db/devData";
import { waitForShellPath } from "@/foundation/core/system/exec";
import { DEV_DATA_SEED_RULES } from "@/app/shared/devData";
import { macosParts } from "./platform";
import { startCore } from "./startCore";

const platform = macosPlatform();
// macOS の音声認識の補助コマンドは、ビルド（npm run build・npm run dev）が out/native に作る
const platformParts = macosParts(platform, { speechHelper: path.resolve("out/native/kickoff-speech") });

const dataDir = process.env.KICKOFF_DATA_DIR ?? appDataDir(platform.appDataRoot, "development");
const port = Number(process.env.KICKOFF_PORT ?? APP_ENVS.development.port);
// 開発のデータがまだなければ、本番のデータから一度だけ写す
if (!process.env.KICKOFF_DATA_DIR) seedDevData(appDataDir(platform.appDataRoot, "production"), dataDir, DEV_DATA_SEED_RULES);
// PATH: 前回の値を先に入れ、ログインシェルの読み直しは裏で始める（待つのは外部コマンドを起こす所だけ。コアのプロセスと同じ）
waitForShellPath(platform.startShellPath(dataDir).ready);

const core = await startCore({ dataDir, port, host: process.env.KICKOFF_HOST, drawioEditorDir: path.resolve(DRAWIO_EDITOR_FILES), platform, platformParts, backupWorker: path.resolve("src/foundation/core/db/backupWorker.ts"), readWorker: path.resolve("src/foundation/core/db/readWorker.ts"), diskUsageHelper: path.resolve("out/native/kickoff-diskusage"), terminalEnv: { KICKOFF_TERMINAL_OF: "development" } });
// ブラウザで開くときは、一度だけ使えるログインの URL（5 分）から入る（本体のトークンを URL に入れない）
console.log(`Kickoff core: ${core.localUrl}\nブラウザで開く（一度だけ・5 分）: ${core.browserLoginUrl()}`);

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => void core.close().then(() => process.exit(0)));
}
