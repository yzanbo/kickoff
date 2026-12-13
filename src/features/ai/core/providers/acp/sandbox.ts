// ACP の CLI をまるごと macOS の砂場（sandbox-exec。Seatbelt）で包む決まり（純粋な関数）。
// CLI に自分の砂場がない・使えないとき（agy の --sandbox はネットワークも切り、Kickoff の砂場と重ねるとコマンドが全部失敗する）に、
// CLI 自身もそのコマンドもファイルのツールも同じ決まりの中で動かす。読むのとネットワークは絞らず（Claude の砂場と同じ）、書くのは書ける場所だけ、
// 書ける場所の中でも守る置き場（3 つの AI の設定の置き場・git のフックと設定）と、CLI 自身の置き場の中の CLI の設定（権限の規則・フックなど）は書かせず、
// Kickoff の保存先（中の例外のほか）と AI に見せないノートは読みも止める
import path from "node:path";
import { isInside } from "@/foundation/core/system/paths";
import { foldPlacePath, protectedPlacesOf, type ProtectedPlaces } from "@/features/ai/core/providers/shared/protectedPlaces";
import { readBlocked, storeBlocks } from "@/features/ai/core/providers/shared/storeGuard";
import type { SandboxPlan, StoreGuard } from "@/features/ai/core/providers/types";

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
  /**
   * 書ける場所の中でも書かせない守る置き場（書ける場所の直下の AI の設定の置き場・書ける .git のフックと設定）と、その中で書ける場所
   * （Claude Code のサブエージェントのワークツリー・CLI 自身の置き場）。CLI は砂場の中で自分で書くので、承認しても書けない
   */
  protectedPlaces: ProtectedPlaces;
  /**
   * CLI 自身の置き場の中でも書かせない CLI の設定（権限の規則・フック・MCP など）。CLI の置き場を書ける場所・守る置き場の中の書ける場所として許した後に止めるので、
   * 承認しても、コマンドからも書けない（計画モードでも止める）
   */
  ownConfig: string[];
  /** 書ける場所の中にあっても書かせない場所（添付の保存先・参照資料・共通のチャットから見た利用者のプロジェクト） */
  readOnly: string[];
  /** 読みも書きも止める場所（AI に見せないノート。保存先の中の例外の中でも止める） */
  deniedRead: string[];
  /** Kickoff の保存先（読みも書きも止める）と中の例外（readable: 読むだけ・writable: 読み書き）。null = 止めない */
  store: StoreGuard | null;
}

const unique = (dirs: readonly string[]) => [...new Set(dirs.filter((d) => d !== ""))];

/**
 * Kickoff の砂場の一覧（guard の bashSandboxFor）を、包む砂場の決まりにする。ownDirs は CLI 自身が書く置き場（会話の記録・キャッシュなど）、
 * ownConfig はその中でも書かせない CLI の設定（spec.sandboxOwnConfig）。
 * 計画モードは、書ける場所を CLI の置き場と OS の一時フォルダだけにする（作業場所に書けないので、承認したコマンドも読むだけになる）。
 * commandTempDir は作業場所の中なのでふだんは書ける場所に入っているが、念のため足す（一時フォルダの中の利用者のプロジェクトは readOnly が後から止める）。
 * 守る置き場は書ける場所（作業場所が先頭）の直下に置く。CLI 自身の置き場は中にあっても書ける（作業場所をホームフォルダにしたときの ~/.gemini など）
 */
export function seatbeltPolicy(plan: SandboxPlan, opts: { ownDirs: readonly string[]; ownConfig?: readonly string[]; planMode: boolean }): SeatbeltPolicy {
  const work = opts.planMode ? [] : [...plan.writableDirs, ...(plan.commandTempDir ? [plan.commandTempDir] : [])];
  const places = protectedPlacesOf(work);
  // 計画モードは保存先の中の書ける例外（ゴミ箱など）も読むだけにする（作業場所と同じく書かせない）
  const store = plan.store
    ? { dir: plan.store.dir, readable: unique([...plan.store.readable, ...(opts.planMode ? plan.store.writable : [])]), writable: opts.planMode ? [] : unique(plan.store.writable) }
    : null;
  return {
    writable: unique([...work, ...OS_WRITABLE, ...opts.ownDirs]),
    protectedPlaces: { paths: places.paths, except: unique([...places.except, ...opts.ownDirs]) },
    ownConfig: unique(opts.ownConfig ?? []),
    readOnly: unique(plan.readOnlyDirs),
    deniedRead: unique(plan.deniedReadDirs ?? []),
    store,
  };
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
const literals = (paths: readonly string[]) => paths.map((p) => `(literal ${sbplString(p)})`).join(" ");

/**
 * 守る置き場と CLI の設定の上のフォルダ（/ は除く）。名前の付け替え・削除・作り直しを止める（書ける場所の中にある作業場所や CLI の置き場で、上のフォルダの名前を変え、
 * 止める場所の外になったところで書いてから戻す道を止めるため。Claude Code の砂場も、書かせない場所の上のフォルダは同じく止める）
 */
function ancestorsOf(places: readonly string[]): string[] {
  const out = new Set<string>();
  for (const place of places) for (let dir = path.dirname(place); dir !== path.dirname(dir); dir = path.dirname(dir)) out.add(dir);
  return [...out];
}

/**
 * sandbox-exec に渡す決まり（SBPL）。後に書いた規則が勝つので、「書くのは全部止める → 書ける場所を許す → 守る置き場を止める → その中の書ける場所を戻す →
 * CLI の置き場の中の CLI の設定を止める（CLI の置き場を許した後なので勝つ）→
 * 守る置き場と CLI の設定の上のフォルダの名前の付け替え・削除を止める → Kickoff の保存先を読みも書きも止める → 保存先の中の例外を戻す（読むだけ・読み書き）→ 書かせない場所を止める（保存先の中の書ける例外より後なので勝つ）→
 * 見せない場所は読みも止める（いちばん後なので、例外の中でも勝つ）」の順に並べる。ほか（読む・ネットワーク・プロセス・キーチェーンなどのサービス）は allow default のまま通す
 */
export function seatbeltProfile(policy: SeatbeltPolicy): string {
  const { store, protectedPlaces: places } = policy;
  const ancestors = ancestorsOf([...places.paths, ...policy.ownConfig]);
  return [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    `(allow file-write* ${subpaths(policy.writable)})`,
    ...(places.paths.length > 0 ? [`(deny file-write* ${subpaths(places.paths)})`] : []),
    ...(places.paths.length > 0 && places.except.length > 0 ? [`(allow file-write* ${subpaths(places.except)})`] : []),
    ...(policy.ownConfig.length > 0 ? [`(deny file-write* ${subpaths(policy.ownConfig)})`] : []),
    ...(ancestors.length > 0 ? [`(deny file-write-unlink file-write-create ${literals(ancestors)})`] : []),
    ...(store ? [`(deny file-read* file-write* ${subpaths([store.dir])})`] : []),
    ...(store && store.readable.length > 0 ? [`(allow file-read* ${subpaths(store.readable)})`] : []),
    ...(store && store.writable.length > 0 ? [`(allow file-read* file-write* ${subpaths(store.writable)})`] : []),
    ...(policy.readOnly.length > 0 ? [`(deny file-write* ${subpaths(policy.readOnly)})`] : []),
    ...(policy.deniedRead.length > 0 ? [`(deny file-read* file-write* ${subpaths(policy.deniedRead)})`] : []),
  ].join("\n");
}

const insideAny = (dirs: readonly string[], target: string) => dirs.some((d) => isInside(d, target));

/** 大文字・小文字（と同じ名前になる ſ など）を畳んで、中か（砂場は macOS の既定のディスクと同じく、それを区別せずに比べる） */
const insideFolded = (dirs: readonly string[], target: string) => dirs.some((d) => isInside(foldPlacePath(d), foldPlacePath(target)));

/** その場所（実体のパス）が守る置き場（中の書ける場所は外す）か CLI の設定の中か（砂場と同じく、字面だけが違う書き方も同じ場所） */
export const seatbeltProtected = (policy: SeatbeltPolicy, target: string): boolean =>
  (insideFolded(policy.protectedPlaces.paths, target) && !insideFolded(policy.protectedPlaces.except, target)) || insideFolded(policy.ownConfig, target);

/** その場所（実体のパス）に、包んだ砂場の中から書けるか（seatbeltProfile と同じ順の判定） */
export function seatbeltWritable(policy: SeatbeltPolicy, target: string): boolean {
  const { store } = policy;
  const storeReadOnly = store !== null && insideAny(store.readable, target) && !insideAny(store.writable, target);
  const writable = (insideAny(policy.writable, target) && !seatbeltProtected(policy, target)) || (store !== null && insideAny(store.writable, target));
  return writable && !storeBlocks(store, target) && !storeReadOnly && !insideAny(policy.readOnly, target) && !insideAny(policy.deniedRead, target);
}

/** その場所（実体のパス）を、包んだ砂場の中から読めるか（seatbeltProfile と同じ順の判定） */
export function seatbeltReadable(policy: SeatbeltPolicy, target: string): boolean {
  return !readBlocked(policy.store, policy.deniedRead, target);
}

/** 砂場で包んだ起動の引数（sandbox-exec -p <決まり> <CLI の実体> <CLI の引数>…） */
export const seatbeltArgs = (profile: string, executable: string, args: readonly string[]): string[] => ["-p", profile, executable, ...args];
