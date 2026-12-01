// Swift の補助コマンド（native/<名前>/main.swift）を、ビルドのときに out/native/<名前> へ作る。
// electron.vite.config.ts のメインプロセスのビルドに差し込むので、npm run dev・build・dist・install-app のどれでも作られる
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/** 作る補助コマンドと、作れなかったときに使えなくなるもの（警告の文） */
const HELPERS = [
  // 音声入力の「macOS の音声認識」（コアが呼ぶ。src/features/voice/core/macos.ts）
  { name: "kickoff-speech", lost: "音声入力の「macOS の音声認識」は使えません" },
  // メニューバーの項目（メインが起動して話す。src/foundation/desktop/app/statusTray.ts）
  { name: "kickoff-menubar", lost: "メニューバーにアイコンが出ません" },
] as const;

/** 例外から、コマンドの標準エラー（なければ例外の文）を取り出す */
const failureText = (e: unknown) => String((e as { stderr?: unknown } | null)?.stderr || e).trim();

/**
 * 補助コマンドを作る（ソースより新しいものがあれば作らない）。Swift のコンパイラ（Xcode の Command Line Tools）がない・
 * SDK が古いなどで作れなくても、ビルドは止めない（その Kickoff ではその補助コマンドを使う機能が使えないだけ）
 */
function buildHelper(source: string, output: string, lost: string, warn: (message: string) => void) {
  if (fs.existsSync(output) && fs.statSync(output).mtimeMs >= fs.statSync(source).mtimeMs) return;
  fs.mkdirSync(path.dirname(output), { recursive: true });
  // 古い macOS でも起動できるよう、対象の版は低くしておく（新しい API は実行のときに確かめて使う）
  const target = `${process.arch === "arm64" ? "arm64" : "x86_64"}-apple-macos12.0`;
  try {
    execFileSync("swiftc", ["-O", "-target", target, source, "-o", output], { stdio: ["ignore", "ignore", "pipe"] });
  } catch (e) {
    fs.rmSync(output, { force: true });
    warn(`補助コマンド ${path.basename(output)} を作れませんでした（${lost}）: ${failureText(e)}`);
  }
}

/** メインプロセスのビルドの始めに、補助コマンドを作る */
export function nativeHelpers(): Plugin {
  return {
    name: "kickoff-native-helpers",
    buildStart() {
      if (process.platform !== "darwin") return;
      for (const { name, lost } of HELPERS) {
        const source = path.resolve("native", name, "main.swift");
        this.addWatchFile(source);
        buildHelper(source, path.resolve("out/native", name), lost, (message) => this.warn(message));
      }
    },
  };
}
