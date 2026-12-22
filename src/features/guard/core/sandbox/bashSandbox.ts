// AI の Bash の砂場（プロバイダー非依存）: Bash のコマンドが書ける場所を、作業場所・ノートのフォルダ・決まりの例外だけにし、AI に見せないノートは読ませない。
// Kickoff の保存先は、AI に要る場所（添付・ゴミ箱・kickoff-trash など）のほかは読みも書きも止める（storeGuardOf）。
// 止めるのは OS（Claude Code は macOS の Seatbelt）で、ここは「どこに書けるか・どのコマンドを砂場の外で流すか」の一覧を作るだけ（各 CLI の設定に直すのはプロバイダー）
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DB_BACKUPS_FOLDER, DB_FILE, DB_RESTORE_FILE } from "@/foundation/core/db/db";
import { TOKEN_FILE } from "@/foundation/core/http/auth";
import { git } from "@/foundation/core/workplace/git";
import type { AgentSandboxRules } from "@/features/guard/core/platformRules";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import type { SandboxPlan, StoreGuard } from "@/features/ai/core/index";
import { FILE_SNAPSHOTS_FOLDER } from "@/features/chat/core/index";

/** 実行のたびに使うもの（startCore が作る） */
export interface BashSandboxDeps {
  /** OS ごとの決まり（一時フォルダ・キャッシュ・パッケージの置き場・砂場の外で流すコマンド） */
  rules: AgentSandboxRules;
  /** Bash の通信を通す中継のポート（networkRelay.ts。起こせなければ null） */
  proxyPort: number | null;
  /** Kickoff のゴミ箱の置き場（kickoff-trash が書く。置けなかったら null） */
  trashDir: string | null;
  /** Kickoff の保存先（AI に読ませも書かせもしない。省くか null = 止めない） */
  storeDir?: string | null;
  /** kickoff-trash の置き場（保存先の bin/。コマンドとして読ませる。置けなかったら省くか null） */
  commandDir?: string | null;
}

/** OS によらないキャッシュ（ホームフォルダからの場所。npm・pnpm・yarn・bun と XDG のキャッシュ） */
export const HOME_CACHE_DIRS = [".npm", ".cache", ".pnpm-store", ".yarn", ".bun"];

/**
 * 道具が自分の状態を書くフォルダ（ホームフォルダからの場所）。docker build（buildx）はビルダーの一覧・ビルドの記録を書く（入れないと砂場で止まる）。
 * 認証の情報の入る ~/.docker/config.json（docker login）は利用者の設定なので、~/.docker 全体は入れない
 */
export const HOME_STATE_DIRS = [path.join(".docker", "buildx")];

/** Electron を起動する（Electron のアプリを動かす）スクリプトの見分け方（electron . / electron-vite dev・preview / electron-forge start） */
const ELECTRON_LAUNCH = /(^|[\s;&|(])(electron(\s|$)|electron-vite\s+(dev|preview)\b|electron-forge\s+start\b)/;

/** package.json から直接 Electron を起動するコマンド（npx から） */
export const ELECTRON_DIRECT_COMMANDS = ["npx electron:*", "npx electron-vite:*"];

/**
 * Electron を起動するスクリプトの名前（Electron は起動するときにサービスの登録（bootstrap_check_in）をし、砂場の規則がそれを断る。設定で許す方法がなく、--no-sandbox でも同じ）
 */
export function electronLaunchScripts(scripts: Record<string, unknown>): string[] {
  return Object.entries(scripts)
    .filter(([, command]) => typeof command === "string" && ELECTRON_LAUNCH.test(command))
    .map(([name]) => name);
}

/** スクリプトを流すコマンド（npm・pnpm・yarn・bun。決まりは「すべてがこのどれかで始まるときだけ砂場の外」なので、前に VAR=値・後ろにパイプ・リダイレクトを付けると砂場の中に戻る） */
export function scriptRunCommands(names: string[]): string[] {
  return names.flatMap((name) => [
    `npm run ${name}:*`,
    ...(name === "start" ? ["npm start:*"] : []),
    `pnpm ${name}:*`,
    `pnpm run ${name}:*`,
    `yarn ${name}:*`,
    `yarn run ${name}:*`,
    `bun run ${name}:*`,
  ]);
}

/** 作業場所の package.json が Electron を使っていれば、Electron を起動するコマンド（使っていなければ空） */
async function electronCommandsOf(workdir: string): Promise<string[]> {
  const text = await fs.readFile(path.join(workdir, "package.json"), "utf8").catch(() => null);
  if (text === null) return [];
  let pkg: { scripts?: Record<string, unknown>; dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown> };
  try {
    pkg = JSON.parse(text) as typeof pkg;
  } catch {
    return [];
  }
  if (!pkg.dependencies?.electron && !pkg.devDependencies?.electron) return [];
  return [...scriptRunCommands(electronLaunchScripts(pkg.scripts ?? {})), ...ELECTRON_DIRECT_COMMANDS];
}

/** 共有の .git（ワークツリーでコミットすると本体の .git に書く。丸ごと例外にする。Git でなければ null） */
async function gitCommonDir(workdir: string): Promise<string | null> {
  return (await git(workdir, { timeout: 5000 }).maybe(["rev-parse", "--path-format=absolute", "--git-common-dir"])).trim() || null;
}

/** 重なりを除いて、実体のパスにする（まだないものは、あるところまでを解く） */
function realDirs(dirs: (string | null)[]): string[] {
  return [...new Set(dirs.filter((d): d is string => d !== null && d !== "").map(realPathLoose))];
}

/**
 * このチャットの実行の砂場を作る。書ける = 作業場所・ノートのフォルダ・決まりの例外（共有の .git・Claude Code のサブエージェントのワークツリー・ゴミ箱・
 * 一時フォルダ・キャッシュ・道具の状態（docker の buildx）・パッケージの置き場）。利用者の設定ファイル（~/.gitconfig・~/.zshrc・~/.claude.json など）は入れない
 * （Claude Code の設定のフックは砂場の外で動くので、Bash で書ければ砂場を抜けられる。Edit で書くなら書き込み先の守りが承認カードで聞く）。
 * deniedDirs（共通のチャットから見た利用者のプロジェクト）は、一時フォルダなど書ける場所の中にあっても書かせない側に入れる。ただし書ける場所を中に持つものは入れない
 * （砂場の規則は「書ける → 書かせない」の順で後に書いたほうが勝ち、書かせない場所の中を書ける場所に戻せないため。入れると作業フォルダ・共通のノートまで書けなくなる）。
 * deniedDirs が一時フォルダの中にあれば commandTempDir も付ける（Codex の砂場は、一時フォルダごと書ける場所から外す）。
 * hiddenDirs（AI に見せないノート）は読ませない側（deniedReadDirs）に入れる（上のフォルダを再帰で読むコマンド・名前を組み立てたコマンドも OS が止める）
 */
export async function bashSandboxFor(
  deps: BashSandboxDeps,
  { workdir, writableDirs, readOnlyDirs, deniedDirs = [], hiddenDirs = [] }: { workdir: string; writableDirs: string[]; readOnlyDirs: string[]; deniedDirs?: string[]; hiddenDirs?: string[] },
): Promise<SandboxPlan> {
  const home = os.homedir();
  const [commonDir, platformDirs, electronCommands] = await Promise.all([gitCommonDir(workdir), deps.rules.writableDirs(), electronCommandsOf(workdir)]);
  // Claude Code のサブエージェントのワークツリー（isolation: "worktree"。<リポジトリ>/.claude/worktrees/<名前>）。共有の .git が <リポジトリ>/.git のときだけ分かる
  const subagentWorktrees = commonDir && path.basename(commonDir) === ".git" ? path.join(path.dirname(commonDir), ".claude", "worktrees") : null;
  const writable = realDirs([workdir, ...writableDirs, commonDir, subagentWorktrees, deps.trashDir, ...[...HOME_CACHE_DIRS, ...HOME_STATE_DIRS].map((d) => path.join(home, d)), ...platformDirs]);
  const denied = realDirs(deniedDirs).filter((dir) => !writable.some((w) => isInside(dir, w)));
  // denied はもう実体のパスなので、解き直さずに重なりだけ除く（共通のチャットでは readOnlyDirs は deniedDirs にも入っている）
  const readOnly = [...new Set([...realDirs(readOnlyDirs), ...denied])];
  const hidden = realDirs(hiddenDirs);
  const guard = storeGuardOf(deps.storeDir ?? null, { writable, readOnly, commandDir: deps.commandDir ?? null, hidden });
  // 書ける場所が保存先を含み、中に書ける例外があるときだけ書かせない項目を数える（ほかのときは保存先を丸ごと書かせない側に入れられるか、もともと書けない）
  const store = guard && guard.writable.length > 0 && writable.some((w) => isInside(w, guard.dir)) ? { ...guard, unwritable: await unwritableStoreEntries(guard) } : guard;
  return {
    writableDirs: writable,
    readOnlyDirs: readOnly,
    unsandboxedCommands: [...new Set([...deps.rules.unsandboxedCommands, ...electronCommands])],
    proxyPort: deps.proxyPort,
    commandTempDir: await commandTempDirFor(workdir, denied, deps.rules.tempDirs),
    deniedReadDirs: hidden,
    store,
  };
}

/**
 * Kickoff の保存先の読み書きを止める決まり（3 つの AI の砂場が同じものを使う。保存先がなければ null）。dirs はどれも実体のパス。
 * 例外は、保存先の中にある書ける場所（ゴミ箱・共通のチャットの作業フォルダなど）と読むだけの場所（添付・引き継ぎの全文の記録）、kickoff-trash の置き場だけ。
 * DB・token・ファイルの控えの置き場は例外にしない。見せないノートを中に持つ場所は例外にしない（Claude Code の allowRead は denyRead より強く、
 * 例外の中の見せないノートまで読めてしまうため）
 */
export function storeGuardOf(storeDir: string | null, dirs: { writable: string[]; readOnly: string[]; commandDir: string | null; hidden: string[] }): StoreGuard | null {
  if (storeDir === null) return null;
  const dir = realPathLoose(storeDir);
  const exception = (d: string) => d !== dir && isInside(dir, d) && !dirs.hidden.some((h) => isInside(d, h));
  const writable = [...new Set(dirs.writable.filter(exception))];
  const readable = [...(dirs.commandDir ? [realPathLoose(dirs.commandDir)] : []), ...dirs.readOnly].filter((d) => exception(d) && !writable.includes(d));
  return { dir, readable: [...new Set(readable)], writable };
}

/** 保存先の中の決まりの名前（Kickoff が起動時・初めて使うときに作る。まだなくても書かせない。DB と WAL のファイル・控え・token・ファイルの控えの置き場） */
const STORE_FIXED_ENTRIES = [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`, DB_BACKUPS_FOLDER, DB_RESTORE_FILE, TOKEN_FILE, FILE_SNAPSHOTS_FOLDER];

/**
 * 保存先の中の書かせない項目（StoreGuard.unwritable）。保存先の直下（readdir と決まりの名前）のうち、書ける例外でもその祖先でもないもの。
 * 例外の祖先は中へたどって同じことをする（読めないフォルダは空とみなす）。読むだけの例外（添付・kickoff-trash の置き場）も書かせない側に入る
 */
export async function unwritableStoreEntries(store: StoreGuard, fixed: readonly string[] = STORE_FIXED_ENTRIES): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string, names: readonly string[]): Promise<void> => {
    const found = await fs.readdir(dir).catch(() => []);
    for (const name of [...new Set([...found, ...names])].sort()) {
      const entry = path.join(dir, name);
      if (store.writable.some((w) => isInside(w, entry))) continue;
      if (store.writable.some((w) => isInside(entry, w))) await walk(entry, []);
      else out.push(entry);
    }
  };
  await walk(store.dir, fixed);
  return out;
}

/** コマンドの一時ファイルの置き場（作業場所からの名前。一時フォルダを書ける場所から外す砂場のため） */
export const COMMAND_TEMP_FOLDER = ".kickoff-tmp";

/**
 * 書かせないフォルダ（deniedDirs）が一時フォルダの中にあれば、作業場所の中に一時ファイルの置き場を作って返す（なければ null）。
 * 書かせないフォルダを渡すのは共通のチャットだけなので、プロジェクトのチャットはいつも null（一時フォルダをそのまま書ける）
 */
async function commandTempDirFor(workdir: string, denied: string[], tempDirs: string[]): Promise<string | null> {
  // tempDirs はもとから実体のパス（AgentSandboxRules）
  if (!denied.some((dir) => tempDirs.some((t) => isInside(t, dir)))) return null;
  const dir = path.join(realPathLoose(workdir), COMMAND_TEMP_FOLDER);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/**
 * システムプロンプトの砂場の行（書けない場所・外で流すコマンドを初めから伝え、止められてから試し直す手間を省く。editScopeEnabled: 書き込み先の守りがあるか。
 * wrapped: CLI ごと砂場で包む AI（providerCan の wrapped_sandbox）。ファイルのツールも砂場の中で動き、外への書き込みは承認せずに断る（acp/permissions.ts の
 * SANDBOX_WRITE_DECLINED と同じ前提）ので、Edit / Write を勧めずに利用者に頼ませる。外で流す決まりのコマンドも砂場の中で動き、通信は絞らない
 */
export function sandboxPromptLines(unsandboxed: string[], editScopeEnabled: boolean, wrapped: boolean): string[] {
  // 外で流すコマンドは、npm・npx・brew の形だけを見せる（pnpm・yarn などの言い換えまで並べない）
  const shown = [...new Set(unsandboxed.filter((c) => /^(npm|npx|brew) /.test(c)).map((c) => c.replace(/:\*$/, "")))];
  const commands = shown.map((c) => `\`${c}\``).join("・");
  if (wrapped)
    return [
      `- このチャットの AI は、コマンドもファイルのツールも Kickoff の砂場の中で動きます。書けるのは作業フォルダ・ノートフォルダ・一時フォルダ・キャッシュ・パッケージの置き場だけで、ほかの場所にはコマンドでも（Operation not permitted になります）ファイルのツールでも書けません（承認しても書けません）。書けない場所のファイルを変える必要があるときは、自分で書かずに、変えたい中身と理由を利用者に示して頼んでください。同じリポジトリのほかの作業場所（本体・ほかのワークツリー）も変えられないので、要るときは自分でチャットを作らずに、利用者に「そのワークツリーのチャットで行うか、そこで子チャットを作るか」を提案してください。利用者の設定を変えるコマンド（git config --global・gh auth login など）は流さずに、利用者に示して自分のターミナルで流してもらってください。`,
      ...(shown.length > 0 ? [`- 次のコマンドも砂場の中で動きます: ${commands}。砂場の中で動かないときは、利用者に示して自分のターミナルで流してもらってください。`] : []),
    ];
  return [
    `- Bash のコマンドは砂場の中で動き、作業フォルダ・ノートフォルダ・一時フォルダ・キャッシュ・パッケージの置き場の外には書けません（Operation not permitted になります）。${editScopeEnabled ? "作業フォルダの外のファイルを変えるときは Edit / Write を使ってください（Kickoff が利用者に確かめます）。同じリポジトリのほかの作業場所（本体・ほかのワークツリー）は変えられないので、要るときは自分でチャットを作らずに、利用者に「そのワークツリーのチャットで行うか、そこで子チャットを作るか」を提案してください。" : "ファイル編集ツールの編集先を確認する Kickoff の制限はオフです。"}利用者の設定を変えるコマンド（git config --global・claude mcp add・gh auth login など）は流さずに、利用者に示して自分のターミナルで流してもらってください。`,
    `- 砂場の外への通信は、HTTP の中継を通るもの（curl・npm・git の https・gh など）だけが通ります。ssh などの直接の通信は通りません（git は https で）。`,
    ...(shown.length > 0
      ? [
          `- 次のコマンドは、砂場の中では動かないので砂場の外で流れます: ${commands}。前に VAR=値、後ろにパイプ・リダイレクト・&& などを付けると砂場の中に戻って失敗するので、それだけを単独で流してください（裏で動かすときは Bash の run_in_background を使い、出力はその知らせで読んでください）。`,
        ]
      : []),
  ];
}
