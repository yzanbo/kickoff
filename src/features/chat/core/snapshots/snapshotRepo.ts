// 作業場所の控えの置き場（Kickoff の保存先の下に、作業場所ごとに 1 つの Git の置き場）。控え 1 つは Git の木（tree）で、参照 refs/kickoff/points/<控えの ID> で残す。
// 利用者のリポジトリ（.git の中も）には何も書かない。別の GIT_DIR・索引で動かし、利用者の Git の設定・フック・全体の無視と属性の決まりを読ませない
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { CommandError, nonInteractiveEnv, runCommand } from "@/foundation/core/system/exec";
import { git, nulList } from "@/foundation/core/workplace/git";
import { SNAPSHOT_MAX_FILE_BYTES, type SkippedFile } from "@shared/chat/fileRestore";

/** 1 回の控え（木の ID と、控えなかったファイル） */
export interface TakenSnapshot {
  tree: string;
  skipped: SkippedFile[];
}

/** 木と木の差の 1 行（mode は "100644" など。その木になければ null） */
export interface TreeChange {
  path: string;
  before: string | null;
  after: string | null;
}

/** 控えを残す参照の頭（後ろに表 file_snapshots の ID） */
const POINT_REFS = "refs/kickoff/points/";
/** 1 回の控えで見るファイルの上限（作業場所を広く取りすぎたときに、何十万ものファイルを控えない） */
const SNAPSHOT_MAX_FILES = 200_000;
/** 入れ子のリポジトリ（Git が中を見ずに 1 つの印にするもの） */
const GITLINK = "160000";
/** Git でないフォルダで、いつも控えないもの（作り直せるもの・秘密の値を書くもの。Git の作業場所は利用者の無視の決まりに従う） */
const PLAIN_FOLDER_EXCLUDES = [
  "node_modules/",
  "bower_components/",
  ".venv/",
  "venv/",
  "__pycache__/",
  "*.pyc",
  ".pytest_cache/",
  ".mypy_cache/",
  ".tox/",
  ".next/",
  ".nuxt/",
  ".svelte-kit/",
  ".turbo/",
  ".parcel-cache/",
  ".cache/",
  ".gradle/",
  ".DS_Store",
  ".env",
  ".env.*",
];
/** 中身をそのまま控えて戻す（行末・フィルター・文字コードを変えない。作業場所の .gitattributes より強い info/attributes に書く） */
const RAW_ATTRIBUTES = "* -text -filter -ident !eol !working-tree-encoding\n";
/** 置き場の設定（全体の無視・属性の決まり・フックを読まない。片付けは裏に回さず終わるまで待つ） */
const REPO_CONFIG = "[core]\n\texcludesFile = /dev/null\n\tattributesFile = /dev/null\n\thooksPath = /dev/null\n\tfsmonitor = false\n\tautocrlf = false\n[gc]\n\tautoDetach = false\n";

/** 作業場所ごとの置き場（同じ作業場所はいつも同じフォルダ。中の workdir に作業場所のパスを書く） */
export function snapshotDirOf(root: string, workdir: string): string {
  return path.join(root, createHash("sha256").update(path.resolve(workdir)).digest("hex").slice(0, 16));
}

/** Git の作業場所なら利用者のリポジトリの info/exclude の中身、Git でないフォルダなら Kickoff の決まり（置き場の info/exclude に写す） */
async function excludeRulesFor(workdir: string): Promise<string> {
  const common = (await git(workdir).maybe(["rev-parse", "--path-format=absolute", "--git-common-dir"])).trim();
  if (!common) return `${PLAIN_FOLDER_EXCLUDES.join("\n")}\n`;
  return fs.readFile(path.join(common, "info", "exclude"), "utf8").catch(() => "");
}

/** 読めないファイルで索引に入れられなかったときの、そのファイル（git update-index の失敗の文から。ほかの失敗なら null） */
function unreadablePath(e: unknown): string | null {
  return e instanceof CommandError ? (/Unable to process path (.+)$/m.exec(e.stderr)?.[1] ?? null) : null;
}

/**
 * 作業場所 1 つの控えの置き場。中の操作は同時に流さない（流す順は呼ぶ側の作業場所ごとのロックが守る）。
 * 利用者の環境の GIT_ で始まる変数は外す（ほかのリポジトリを指していることがある）
 */
export class SnapshotRepo {
  readonly gitDir: string;
  private readonly index: string;
  private ready: Promise<void> | null = null;
  /** いま info/exclude に書いてある中身（同じなら書き直さない） */
  private exclude: string | null = null;

  constructor(
    readonly dir: string,
    readonly workdir: string,
  ) {
    this.gitDir = path.join(dir, "git");
    // 索引は置き場の既定の場所（片付け（gc）が、索引から指す中身を消さないように）
    this.index = path.join(this.gitDir, "index");
  }

  private env(index: string, worktree: boolean): NodeJS.ProcessEnv {
    const base = Object.fromEntries(Object.entries(nonInteractiveEnv()).filter(([key]) => !key.startsWith("GIT_") || key === "GIT_TERMINAL_PROMPT"));
    return { ...base, GIT_DIR: this.gitDir, ...(worktree ? { GIT_WORK_TREE: this.workdir } : {}), GIT_INDEX_FILE: index, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_LITERAL_PATHSPECS: "1" };
  }

  /** git を動かす（refsOnly は参照と片付けだけの操作: 作業場所がもうなくても動くよう、作業場所を渡さず置き場の中で動かす） */
  private run(args: string[], opts: { input?: string; index?: string; okCodes?: number[]; timeout?: number; refsOnly?: boolean } = {}): Promise<string> {
    const env = this.env(opts.index ?? this.index, !opts.refsOnly);
    return runCommand("git", args, { cwd: opts.refsOnly ? this.gitDir : this.workdir, env, input: opts.input, okCodes: opts.okCodes, timeout: opts.timeout ?? 60_000, maxBuffer: 64 * 1024 * 1024 });
  }

  /** 置き場を作る（なければ）。前に書いている途中で終わった索引のロックは消す（この置き場を使うのはこのプロセスだけで、操作は 1 つずつ流す） */
  private ensure(): Promise<void> {
    return (this.ready ??= this.create().catch((e: unknown) => {
      this.ready = null;
      throw e;
    }));
  }

  private async create(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.rm(path.join(this.gitDir, "index.lock"), { force: true });
    const made = await fs.stat(path.join(this.gitDir, "HEAD")).then(
      () => true,
      () => false,
    );
    if (!made) {
      await this.run(["init", "-q", "--template="]);
      await fs.appendFile(path.join(this.gitDir, "config"), REPO_CONFIG);
    }
    await fs.mkdir(path.join(this.gitDir, "info"), { recursive: true });
    await fs.writeFile(path.join(this.gitDir, "info", "attributes"), RAW_ATTRIBUTES);
    await fs.writeFile(path.join(this.dir, "workdir"), this.workdir);
  }

  private async writeExclude(rules: string): Promise<void> {
    if (rules === this.exclude) return;
    await fs.writeFile(path.join(this.gitDir, "info", "exclude"), rules);
    this.exclude = rules;
  }

  /**
   * いまの作業場所を控える。索引に覚えた大きさと時刻で変わったファイルだけを読み直すので、2 回目からは変わった分だけ速い。
   * 控えないもの: 無視するファイル・入れ子のリポジトリ・上限より大きいファイル・読めないファイル（後ろの 2 つは skipped に返す）
   */
  async take(): Promise<TakenSnapshot> {
    await this.ensure();
    await this.writeExclude(await excludeRulesFor(this.workdir));
    await this.run(["update-index", "-q", "--refresh"], { okCodes: [1] });
    const listed = [...new Set(nulList(await this.run(["ls-files", "-z", "--others", "--modified", "--deleted", "--exclude-standard"])))];
    if (listed.length > SNAPSHOT_MAX_FILES) throw new Error(`ファイルが ${SNAPSHOT_MAX_FILES} 個より多いため、控えを取りません`);
    const update: string[] = [];
    const drop: string[] = [];
    const skipped: SkippedFile[] = [];
    for (let i = 0; i < listed.length; i += 512) {
      await Promise.all(
        listed.slice(i, i + 512).map(async (name) => {
          // 入れ子のリポジトリは「名前/」で出る
          if (name.endsWith("/")) return;
          const st = await fs.lstat(path.join(this.workdir, name)).catch(() => null);
          if (!st) return void update.push(name);
          if (st.isFile() && st.size > SNAPSHOT_MAX_FILE_BYTES) {
            drop.push(name);
            skipped.push({ path: name, size: st.size, mtime: Math.round(st.mtimeMs) });
          } else if (st.isFile() || st.isSymbolicLink()) update.push(name);
        }),
      );
    }
    for (let pending = update, tries = 0; pending.length > 0; tries++) {
      try {
        await this.run(["update-index", "-z", "--add", "--remove", "--stdin"], { input: pending.join("\0") });
        break;
      } catch (e) {
        const bad = unreadablePath(e);
        if (!bad || tries >= 20 || !pending.includes(bad)) throw e;
        pending = pending.filter((p) => p !== bad);
        drop.push(bad);
        const st = await fs.lstat(path.join(this.workdir, bad)).catch(() => null);
        skipped.push({ path: bad, size: st?.size ?? 0, mtime: Math.round(st?.mtimeMs ?? 0) });
      }
    }
    if (drop.length > 0) await this.run(["update-index", "-z", "--force-remove", "--stdin"], { input: drop.join("\0") });
    const tree = (await this.run(["write-tree"])).trim();
    return { tree, skipped: skipped.sort((a, b) => a.path.localeCompare(b.path)) };
  }

  /** 木 a から木 b で変わったファイル（入れ子のリポジトリの印は除く） */
  async changes(a: string, b: string): Promise<TreeChange[]> {
    if (a === b) return [];
    const out = nulList(await this.run(["diff-tree", "-r", "-z", "--no-renames", a, b]));
    const changes: TreeChange[] = [];
    // 並び: ":<前の mode> <後の mode> <前の ID> <後の ID> <印>"・"<パス>" の繰り返し
    for (let i = 0; i + 1 < out.length; i += 2) {
      const [before, after] = out[i].slice(1).split(" ");
      if (before === GITLINK || after === GITLINK) continue;
      changes.push({ path: out[i + 1], before: /^0+$/.test(before) ? null : before, after: /^0+$/.test(after) ? null : after });
    }
    return changes;
  }

  /** 木 a から木 b への行の増減（パス → [足した行, 消した行]。中身が文字でないファイルは 0） */
  async lineCounts(a: string, b: string): Promise<Map<string, [number, number]>> {
    const counts = new Map<string, [number, number]>();
    if (a === b) return counts;
    for (const row of nulList(await this.run(["diff-tree", "-r", "-z", "--no-renames", "--numstat", a, b]))) {
      const [added, deleted, ...name] = row.split("\t");
      counts.set(name.join("\t"), [Number(added) || 0, Number(deleted) || 0]);
    }
    return counts;
  }

  /** 木 tree の中身で、作業場所のファイル paths を書き直す（なければ作る。一時の索引に読んでから書き出す） */
  async checkout(tree: string, paths: readonly string[]): Promise<void> {
    if (paths.length === 0) return;
    const index = path.join(this.dir, `restore-${randomUUID()}.index`);
    try {
      await this.run(["read-tree", tree], { index });
      await this.run(["checkout-index", "-f", "-z", "--stdin"], { index, input: paths.join("\0") });
    } finally {
      await fs.rm(index, { force: true });
    }
  }

  /** 控えを残す（片付けで木を消さないよう、控えの ID の参照で指す） */
  async keep(id: number, tree: string): Promise<void> {
    await this.run(["update-ref", `${POINT_REFS}${id}`, tree], { refsOnly: true });
  }

  /** 残している控えの ID */
  async keptIds(): Promise<number[]> {
    await this.ensure();
    return (await this.run(["for-each-ref", "--format=%(refname)", POINT_REFS], { refsOnly: true })).split("\n").flatMap((ref) => (ref.startsWith(POINT_REFS) ? [Number(ref.slice(POINT_REFS.length))] : []));
  }

  /** 控えを外し、どこからも指されなくなった中身を消して小さくする */
  async forget(ids: readonly number[]): Promise<void> {
    if (ids.length === 0) return;
    await this.run(["update-ref", "--stdin"], { input: ids.map((id) => `delete ${POINT_REFS}${id}\n`).join(""), refsOnly: true });
    await this.run(["gc", "--prune=now", "--quiet"], { timeout: 300_000, refsOnly: true });
  }
}

/** 置き場の下にある作業場所ごとの置き場（中の workdir が読めないものは除く） */
export async function snapshotReposIn(root: string): Promise<SnapshotRepo[]> {
  const names = await fs.readdir(root).catch(() => [] as string[]);
  const repos = await Promise.all(
    names.map(async (name) => {
      const dir = path.join(root, name);
      const workdir = await fs.readFile(path.join(dir, "workdir"), "utf8").catch(() => null);
      return workdir ? new SnapshotRepo(dir, workdir) : null;
    }),
  );
  return repos.filter((r) => r !== null);
}
