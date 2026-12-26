import path from "node:path";
import { app } from "electron";
import { DRAWIO_EDITOR_FILES } from "@shared/foundation/drawioEditor";
import { APP_ENVS } from "@/foundation/core/system/appEnv";
import { seedDevData, type DevDataSeedRules } from "@/foundation/core/db/devData";

// 起動したアプリの環境: 本番（インストールしたアプリ）と開発（npm run dev）で、名前・保存先・ポートを分ける（同時に動かせるように。core/system/appEnv.ts）

/** ビルドした出力（out/main の隣に preload・renderer がある。メインプロセスは 1 つのファイルに束ねるので、どのファイルからでも同じ） */
const outDir = path.join(import.meta.dirname, "..");
/** 画面に読み込ませる preload */
export const PRELOAD_FILE = path.join(outDir, "preload", "index.cjs");
/**
 * Swift の補助コマンド（native/<名前> をビルドが out/native に作る。scripts/native-helpers.ts）。
 * 実行ファイルは asar の中からは動かせないので、製品版では asar の外（app.asar.unpacked）に置いたものを指す
 */
const nativeHelper = (name: string) => path.join(outDir, "native", name).replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
/** macOS の音声認識の補助コマンド（コアが呼ぶ） */
export const SPEECH_HELPER = nativeHelper("kickoff-speech");
/** メニューバーの項目の補助コマンド（メインが起動して話す） */
export const MENUBAR_HELPER = nativeHelper("kickoff-menubar");
/** 会議の録音のコマンド（メインが切り離して起こす） */
export const RECORDER_HELPER = nativeHelper("kickoff-recorder");
/** 会議の録音の話者分離の補助コマンド（コアが停止のあとに呼ぶ） */
export const DIARIZER_HELPER = nativeHelper("kickoff-diarizer");
/** フォルダの使用量を測る補助コマンド（コアが設定の「ストレージ」で呼ぶ） */
export const DISK_USAGE_HELPER = nativeHelper("kickoff-diskusage");
/** DB クライアントの DB ワーカー（ビルドが out/main/dbWorker.js に作る。作るのはメイン（utilityProcess）、話すのはコアのプロセス） */
export const DB_WORKER_FILE = path.join(outDir, "main", "dbWorker.js");
/** コアのプロセス（ビルドが out/main/core.js に作る。メインが utilityProcess で起動する。src/app/core/hostMain.ts） */
export const CORE_FILE = path.join(outDir, "main", "core.js");
/** 本番の画面のファイル（コアが配る） */
export const RENDERER_DIR = path.join(outDir, "renderer");
/** 同梱した draw.io の編集画面のファイル（コアが配る。out の隣 = アプリの根からの決まった場所。開発版も製品版も同じ形） */
export const DRAWIO_EDITOR_DIR = path.join(outDir, "..", DRAWIO_EDITOR_FILES);

/**
 * 名前と保存先を決める（ヘッドレス起動の daemon とそろえる）。開発時は、動作確認用に KICKOFF_REMOTE_DEBUG=<port> のときだけ
 * 外から画面を操作できるようにする。返すのはコアのポートと、開発時の画面の URL（electron-vite の dev サーバー。本番はコアが配る）
 */
export function setupEnvironment(): { port: number; devUrl: string | undefined } {
  const env = APP_ENVS[app.isPackaged ? "production" : "development"];
  app.setName(env.name);
  app.setPath("userData", measureDataDir() ?? path.join(app.getPath("appData"), env.name));
  if (process.env.KICKOFF_REMOTE_DEBUG && !app.isPackaged) {
    app.commandLine.appendSwitch("remote-debugging-port", process.env.KICKOFF_REMOTE_DEBUG);
    // 確かめるときは開発版のウィンドウを前に出さない（利用者の入力が入る）ので、隠れたウィンドウでもタイマー・描画・アニメーションを止めない
    // （止まると、なめらかなスクロールや「スクロールし終えたら」の動きを外から確かめられない）
    for (const flag of ["disable-background-timer-throttling", "disable-backgrounding-occluded-windows", "disable-renderer-backgrounding"]) app.commandLine.appendSwitch(flag);
  }
  // 画面の V8 に、しばらく呼ばれていない関数のバイトコードを捨てさせない（長く放っておいたあとの最初の操作で、コンパイルし直さない）。
  // 30 分放っておいたあと、長いチャットを開き直す JS が 115 → 71ms（コンパイルし直し 43 → 0ms）、画面のメモリの増えは約 5MB だった。
  // 起動のあとに足すので、画面（埋め込みブラウザの webview も）にだけ効き、メインには効かない
  app.commandLine.appendSwitch("js-flags", "--no-flush-bytecode");
  // Chromium は同じ相手への接続を 6 本までにするが、どのウィンドウもコアの知らせ（/api/events）を 1 本ずつつないだままにする。
  // 外さないと、本体と合わせて 6 つ目のウィンドウを開いたところで、全部のウィンドウの読み書きが止まる（localhost は開発版の Vite。
  // 部品を読むのに一度に数百本つなぐようになるので、受ける側を scripts/dev-server-connections.mjs で整えてある）
  app.commandLine.appendSwitch("ignore-connections-limit", "127.0.0.1,localhost");
  return { port: Number(process.env.KICKOFF_PORT ?? env.port), devUrl: process.env.ELECTRON_RENDERER_URL };
}

/**
 * 決まった保存先（開発時の環境変数 KICKOFF_USER_DATA_DIR。製品版では見ない）。開発版の保存先・製品版に触らずに起動するとき
 * （決まったデータの開発版 npm run dev:fixture）
 */
function measureDataDir(): string | null {
  const dir = process.env.KICKOFF_USER_DATA_DIR;
  return dir && !app.isPackaged ? path.resolve(dir) : null;
}

/**
 * 開発のデータがまだなければ、本番のデータから一度だけ写す（起動中の印を保存先に作る前に呼ぶ。測るための一時の保存先には写さない = 製品版の DB を読まない）。
 * rules は機能が足す写し方の決まり（src/app が渡す）
 */
export function seedDevDataOnce(rules: DevDataSeedRules) {
  if (!app.isPackaged && !measureDataDir()) seedDevData(path.join(app.getPath("appData"), APP_ENVS.production.name), app.getPath("userData"), rules);
}
