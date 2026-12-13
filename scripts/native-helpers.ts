// Swift の補助コマンドを、ビルドのときに out/native/<名前> へ作る。
// - swiftc で作るもの: native/<名前>/ の .swift をまとめて 1 つの実行ファイルにする
// - Swift のパッケージで作るもの: native/<名前>/Package.swift（外の Swift のパッケージに頼るもの。作り方は native-packages.mjs）
// electron.vite.config.ts のメインプロセスのビルドに差し込むので、npm run dev・build・dist・install-app のどれでも作られる
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { buildPackageHelpers, sourceFingerprint, type PackageHelper } from "./native-packages.mjs";

/** swiftc で作る補助コマンドと、作れなかったときに使えなくなるもの（警告の文）・対象の macOS（それより古い Mac では起動できない） */
const HELPERS = [
  // 音声入力の「macOS の音声認識」（コアが呼ぶ。src/features/voice/core/macos.ts）。新しい API は実行のときに確かめて使う
  { name: "kickoff-speech", lost: "音声入力の「macOS の音声認識」は使えません", macos: "12.0" },
  // メニューバーの項目（メインが起動して話す。src/foundation/desktop/app/statusTray.ts）
  { name: "kickoff-menubar", lost: "メニューバーにアイコンが出ません", macos: "12.0" },
  // 会議の録音（メインが切り離して起こし、メインとコアがソケットでつなぐ。src/features/meetingRecording/CLAUDE.md）。
  // Core Audio のプロセスのタップを使うので 14.2 から（それより古い Mac では会議の録音のボタンを出さない）
  { name: "kickoff-recorder", lost: "会議の録音は使えません", macos: "14.2" },
] as const;

/** Swift のパッケージで作る補助コマンド（依存のバージョンは native/<名前>/Package.resolved で固定する） */
const PACKAGE_HELPERS: readonly PackageHelper[] = [
  // 会議の録音の話者分離（コアが停止のあとに呼ぶ。src/features/meetingRecording/core/helpers.ts）。FluidAudio の Diarizer の trait だけを入れる
  { name: "kickoff-diarizer", product: "kickoff-diarizer", lost: "会議の録音の話者分離は使えません" },
];

/** 例外から、コマンドの標準エラー（なければ例外の文）を取り出す */
const failureText = (e: unknown) => String((e as { stderr?: unknown } | null)?.stderr || e).trim();

/**
 * swiftc で補助コマンドを作る（ソースと対象の macOS の指紋が前と同じなら作らない）。Swift のコンパイラ（Xcode の Command Line Tools）がない・
 * SDK が古いなどで作れなくても、ビルドは止めない（その Kickoff ではその補助コマンドを使う機能が使えないだけ）
 */
function buildHelper(dir: string, output: string, cacheDir: string, helper: (typeof HELPERS)[number], warn: (message: string) => void) {
  const sources = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".swift"))
    .sort()
    .map((name) => path.join(dir, name));
  const target = `${process.arch === "arm64" ? "arm64" : "x86_64"}-apple-macos${helper.macos}`;
  const fingerprint = sourceFingerprint(dir, { swift: target });
  // 指紋は out の外に置く（out/native は丸ごとアプリに入るため）
  const stampFile = path.join(cacheDir, `${helper.name}.inputs`);
  if (fs.existsSync(output) && fs.existsSync(stampFile) && fs.readFileSync(stampFile, "utf8") === fingerprint) return;
  fs.mkdirSync(path.dirname(output), { recursive: true });
  // 動いている補助コマンド（会議の録音は Kickoff の作り直しの間も動き続ける）を同じ場所で上書きしない。別の名前に作ってから置き換える
  const temporary = `${output}.tmp-${process.pid}`;
  try {
    execFileSync("swiftc", ["-O", "-target", target, ...sources, "-o", temporary], { stdio: ["ignore", "ignore", "pipe"] });
    fs.renameSync(temporary, output);
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(stampFile, fingerprint);
  } catch (e) {
    fs.rmSync(temporary, { force: true });
    fs.rmSync(output, { force: true });
    fs.rmSync(stampFile, { force: true });
    warn(`補助コマンド ${path.basename(output)} を作れませんでした（${helper.lost}）: ${failureText(e)}`);
  }
}

/** メインプロセスのビルドの始めに、補助コマンドを作る */
export function nativeHelpers(): Plugin {
  return {
    name: "kickoff-native-helpers",
    buildStart() {
      if (process.platform !== "darwin") return;
      const warn = (message: string) => this.warn(message);
      // 指紋・取ってきた依存・途中の結果は out の外に置く（out を消しても作り直しが速いように）
      const cacheDir = path.resolve("node_modules/.cache/kickoff-native");
      for (const helper of HELPERS) {
        const dir = path.resolve("native", helper.name);
        for (const name of fs.readdirSync(dir)) this.addWatchFile(path.join(dir, name));
        buildHelper(dir, path.resolve("out/native", helper.name), cacheDir, helper, warn);
      }
      buildPackageHelpers(PACKAGE_HELPERS, { root: path.resolve("."), outDir: path.resolve("out/native"), cacheDir, warn });
    },
  };
}
