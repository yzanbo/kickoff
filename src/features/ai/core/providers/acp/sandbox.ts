// ACP の CLI をまるごと macOS の砂場（sandbox-exec。Seatbelt）で包む決まり（純粋な関数）。
// CLI に自分の砂場がない・使えないとき（agy の --sandbox はネットワークも切り、Kickoff の砂場と重ねるとコマンドが全部失敗する）に、
// CLI 自身もそのコマンドもファイルのツールも同じ決まりの中で動かす。読むのとネットワークは絞らず（Claude の砂場と同じ）、書くのは書ける場所だけ、
// AI に見せないノートは読みも止める
import { isInside } from "@/foundation/core/system/paths";
import type { SandboxPlan } from "@/features/ai/core/providers/types";

/** macOS の砂場を起こすコマンド（OS に付いてくる。ここになければ砂場を起こせない） */
export const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

/**
 * どの作業でも書ける OS の場所（実体のパス）: /tmp の実体・$TMPDIR を含む /private/var/folders（同じ人の下の C = キャッシュも CLI が使う）・
 * /dev（/dev/null・端末・疑似端末。書かせないとシェルのリダイレクトとコマンドの端末が止まる）
 */
const OS_WRITABLE = ["/private/tmp", "/private/var/folders", "/dev"];

/** 包む砂場の決まり（パスはどれも実体のパス） */
export interface SeatbeltPolicy {
  /** 書ける場所 */
  writable: string[];
  /** 書ける場所の中にあっても書かせない場所（添付の保存先・参照資料・共通のチャットから見た利用者のプロジェクト） */
  readOnly: string[];
  /** 読みも書きも止める場所（AI に見せないノート） */
  deniedRead: string[];
}

const unique = (dirs: readonly string[]) => [...new Set(dirs.filter((d) => d !== ""))];

/**
 * Kickoff の砂場の一覧（guard の bashSandboxFor）を、包む砂場の決まりにする。ownDirs は CLI 自身が書く置き場（会話の記録・設定・キャッシュ）。
 * 計画モードは、書ける場所を CLI の置き場と OS の一時フォルダだけにする（作業場所に書けないので、承認したコマンドも読むだけになる）。
 * commandTempDir は作業場所の中なのでふだんは書ける場所に入っているが、念のため足す（一時フォルダの中の利用者のプロジェクトは readOnly が後から止める）
 */
export function seatbeltPolicy(plan: SandboxPlan, opts: { ownDirs: readonly string[]; planMode: boolean }): SeatbeltPolicy {
  const work = opts.planMode ? [] : [...plan.writableDirs, ...(plan.commandTempDir ? [plan.commandTempDir] : [])];
  return { writable: unique([...work, ...OS_WRITABLE, ...opts.ownDirs]), readOnly: unique(plan.readOnlyDirs), deniedRead: unique(plan.deniedReadDirs ?? []) };
}

/**
 * 決まりの文字列の中のパス（"…"）。\ と " は \ を前に付ける。改行などの制御文字は決まりの読み方が分からないので、書かずに失敗にする
 * （砂場の決まりが崩れたまま起動しないように）
 */
export function sbplString(value: string): string {
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new Error(`砂場の決まりに書けない文字が入ったパスです: ${JSON.stringify(value)}`);
  return `"${value.replace(/[\\"]/g, (c) => `\\${c}`)}"`;
}

const subpaths = (dirs: readonly string[]) => dirs.map((d) => `(subpath ${sbplString(d)})`).join(" ");

/**
 * sandbox-exec に渡す決まり（SBPL）。後に書いた規則が勝つので、「書くのは全部止める → 書ける場所を許す → その中の書かせない場所を止める →
 * 見せない場所は読みも止める」の順に並べる。ほか（読む・ネットワーク・プロセス・キーチェーンなどのサービス）は allow default のまま通す
 */
export function seatbeltProfile(policy: SeatbeltPolicy): string {
  return [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    `(allow file-write* ${subpaths(policy.writable)})`,
    ...(policy.readOnly.length > 0 ? [`(deny file-write* ${subpaths(policy.readOnly)})`] : []),
    ...(policy.deniedRead.length > 0 ? [`(deny file-read* file-write* ${subpaths(policy.deniedRead)})`] : []),
  ].join("\n");
}

/** その場所（実体のパス）に、包んだ砂場の中から書けるか（seatbeltProfile と同じ順の判定） */
export function seatbeltWritable(policy: SeatbeltPolicy, target: string): boolean {
  const inside = (dirs: readonly string[]) => dirs.some((d) => isInside(d, target));
  return inside(policy.writable) && !inside(policy.readOnly) && !inside(policy.deniedRead);
}

/** 砂場で包んだ起動の引数（sandbox-exec -p <決まり> <CLI の実体> <CLI の引数>…） */
export const seatbeltArgs = (profile: string, executable: string, args: readonly string[]): string[] => ["-p", profile, executable, ...args];
