// 持っていく変更を、違う元から作ったワークツリーに入れる。ぶつかっても入れたままにし、どうなったかを見分ける。
// git stash apply は、ぶつかったときもほかの失敗も終了コード 1 なので、入れたあとの作業ツリーを調べて決める
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { limiter } from "@/foundation/core/system/limiter";
import { STASH_CONFIG, diffNames, dropRevived, unresolvedFiles, untrackedMissing, type CarriedChanges } from "./carry";
import { git, type Git } from "./git";
import { repoTop } from "./reads";

/** 入れたあとの様子（パスはリポジトリの一番上から） */
export type CarryOutcome =
  /** そのまま入った */
  | { kind: "clean" }
  /** ステージなしで入れ直して入った（ステージが外れた） */
  | { kind: "unstaged" }
  /** 直すものが残った。unresolved = Git が未解決とした / blocked = 移した先の別の中身に阻まれて入らなかった新しいファイル / unstaged = ステージの状態が元どおりでない */
  | { kind: "conflict"; unresolved: string[]; blocked: string[]; unstaged: boolean };

/** 入れるのに失敗したあとに調べたこと */
interface CarryFacts {
  unresolved: string[];
  /** 入らなかった、もとからあるファイル */
  missing: string[];
  /** 入らなかった新しいファイル */
  blocked: string[];
  /** ステージした変更があるのに、ステージなしで入れ直した */
  lostStage: boolean;
}

/** 失敗したあとの様子を決める（ぶつかったのではない失敗なら null。変更が欠けたまま移したことにしない） */
export function carryOutcomeOf({ unresolved, missing, blocked, lostStage }: CarryFacts): CarryOutcome | null {
  // ぶつかると、Git はステージの状態を戻さずに終える（ぶつからなかった変更もステージ済みになる）
  if (unresolved.length > 0) return { kind: "conflict", unresolved, blocked, unstaged: true };
  if (missing.length > 0) return null;
  if (blocked.length > 0) return { kind: "conflict", unresolved, blocked, unstaged: lostStage };
  return { kind: lostStage ? "unstaged" : "clean" };
}

/** 持っていく変更を dir のリポジトリに入れる。ぶつかったら入れたままにして様子を返し、ほかの失敗なら投げる */
export async function applyCarryTo(dir: string, carried: Pick<CarriedChanges, "sha" | "deleted">): Promise<CarryOutcome> {
  const outcome = await applied(dir, carried);
  await dropRevived(dir, carried);
  return outcome;
}

async function applied(dir: string, { sha }: Pick<CarriedChanges, "sha">): Promise<CarryOutcome> {
  const top = git((await repoTop(dir)) ?? dir, { timeout: 120_000 });
  // 前の直し方を自動で当てる設定（rerere）は切る: 直っているのに失敗と返り、見分けられない
  const apply = (index: "--index" | "--no-index") => top.run([...STASH_CONFIG, "-c", "rerere.enabled=false", "stash", "apply", index, sha]);
  const status = () => top.run(["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  const before = await status();
  try {
    await apply("--index");
    return { kind: "clean" };
  } catch (first) {
    let failure: unknown = first;
    let lostStage = false;
    // ステージした変更がぶつかると、何も入らずに終わる。何か入っていれば入れ直さない（二重に入る）
    if ((await status()) === before) {
      lostStage = !(await top.ok(["diff", "--quiet", `${sha}^1`, `${sha}^2`]));
      try {
        // 省くと、利用者の設定（stash.index）によっては --index 付きになる
        await apply("--no-index");
        return { kind: lostStage ? "unstaged" : "clean" };
      } catch (second) {
        failure = second;
      }
    }
    const facts = await carryFacts(dir, top, sha).catch(() => {
      // 調べられなければ、入ったことにせず、元の失敗を伝える
      throw failure;
    });
    const outcome = carryOutcomeOf({ ...facts, lostStage });
    if (!outcome) throw failure;
    return outcome;
  }
}

async function carryFacts(dir: string, top: Git, sha: string): Promise<Omit<CarryFacts, "lostStage">> {
  const [unresolved, blocked] = await Promise.all([unresolvedFiles(dir), untrackedMissing(top, sha)]);
  return { unresolved, missing: unresolved.length > 0 ? [] : await mergeMissing(top, sha), blocked };
}

/**
 * 入るはずの中身になっていない、もとからあるファイル。元が違えば、入った変更でも中身は退避と違う（移した先の変更と合わさる・
 * もう同じ変更が入っている・移した先で名前が変わっている）。退避と比べず、Git に作業ツリーの外で合わせさせた中身と比べる
 */
async function mergeMissing(top: Git, sha: string): Promise<string[]> {
  // 1 行目が合わせた中身。ぶつかると終了コード 1
  const [merged] = (await top.run(["merge-tree", "--write-tree", `--merge-base=${sha}^1`, "HEAD", sha], { okCodes: [1] })).split("\n");
  const [changing, differs] = await Promise.all([diffNames(top, "HEAD", merged), diffNames(top, merged)]);
  const now = new Set(differs);
  return changing.filter((file) => now.has(file));
}

/** ファイルと、そのときの中身の印（ファイルがなければ null） */
interface HashedFile {
  path: string;
  hash: string | null;
}

/** 中身を同時に読むファイルの数（変更したファイルは何万個にもなりうる） */
const HASH_READS = 16;

/** ファイル（リポジトリの一番上からのパス）の、いまの中身の印 */
export async function hashFiles(dir: string, files: readonly string[]): Promise<HashedFile[]> {
  const top = (await repoTop(dir)) ?? dir;
  const limited = limiter(HASH_READS);
  return Promise.all(files.map((file) => limited(async () => ({ path: file, hash: await contentHash(path.join(top, file)) }))));
}

/** 中身の印（リンクは指す先の文字。ファイルでなければ "other"。なければ null） */
async function contentHash(file: string): Promise<string | null> {
  const stat = await fs.lstat(file).catch(() => null);
  if (!stat) return null;
  if (!stat.isFile() && !stat.isSymbolicLink()) return "other";
  const hash = createHash("sha256");
  // 大きなファイルもあるので、丸ごとメモリに載せずに少しずつ読む
  if (stat.isSymbolicLink()) hash.update(await fs.readlink(file));
  else await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

/**
 * まだ直っていないファイル。未解決のままか、中身が入れた直後と同じもの
 * （巻き戻しでファイルが戻っても未解決の印は戻らず、入らなかった新しいファイルには初めから印が付かないので、中身も見る）
 */
export async function openCarryFiles(dir: string, carry: { unresolved: HashedFile[]; blocked: HashedFile[] }): Promise<{ unresolved: string[]; blocked: string[] }> {
  const marked = new Set(await unresolvedFiles(dir));
  const open = async (files: HashedFile[]) => {
    const now = await hashFiles(dir, files.map((f) => f.path));
    return files.filter((f, i) => marked.has(f.path) || now[i].hash === f.hash).map((f) => f.path);
  };
  return { unresolved: await open(carry.unresolved), blocked: await open(carry.blocked) };
}
