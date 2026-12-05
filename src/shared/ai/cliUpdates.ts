// AI の CLI の新しい版の見分け方（コアの設定の「接続」と、開発用のスクリプト scripts/check-agent-updates.mjs で共通）。
// スクリプトが Node でそのまま読む（型を取り除いて動かす）ので、ほかのファイルを import しない・型の注釈で消せる書き方だけにする

/** 版（2.1.322・0.169.0 など）を数字の段ごとに比べる。a が新しければ正、同じなら 0、古ければ負 */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((part) => Number.parseInt(part, 10) || 0);
  const pb = b.split(".").map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** 新しい版を知らせる CLI（利用者が自分で入れるもの。Claude Code は Kickoff に同梱なので入らない） */
export type UpdatableCli = "codex" | "agy";

/** 入れ方ごとの上げ方と、最新の版を聞く先 */
export interface CliInstall {
  /** 入れ方の ID（最新の版の覚えの鍵。入れ方が変わったら聞き直す） */
  id: string;
  /** 実体のパスに含む文字（上から最初に合った入れ方。null はほかに合わなかったとき） */
  match: string | null;
  /** 入れ方の名前（画面・知らせの文） */
  label: string;
  /** 上げるコマンド（ターミナルで流す） */
  command: string;
  /** 最新の版を聞く先（JSON の version）。null なら聞く先がないので知らせない */
  latestUrl: string | null;
}

/**
 * CLI ごとの入れ方。Homebrew の cask は npm より遅れて出ることがあるので、聞く先は入れ方ごとに分ける。
 * Homebrew で入れた agy は自分で上げる仕組みが切られている（cask の起動の包みが AGY_CLI_DISABLE_AUTO_UPDATE を立てる）ので brew で上げる。
 * ほかの入れ方の agy は agy update で上げるが、最新の版を聞く先が公開されていないので知らせない
 */
export const CLI_INSTALLS: Record<UpdatableCli, readonly CliInstall[]> = {
  codex: [
    { id: "brew_cask", match: "/Caskroom/codex/", label: "Homebrew の cask", command: "brew upgrade --cask codex", latestUrl: "https://formulae.brew.sh/api/cask/codex.json" },
    { id: "npm", match: "/node_modules/@openai/codex/", label: "npm", command: "npm install -g @openai/codex@latest", latestUrl: "https://registry.npmjs.org/@openai/codex/latest" },
  ],
  agy: [
    { id: "brew_cask", match: "/Caskroom/antigravity-cli/", label: "Homebrew の cask", command: "brew upgrade --cask antigravity-cli", latestUrl: "https://formulae.brew.sh/api/cask/antigravity-cli.json" },
    { id: "self", match: null, label: "agy 自身", command: "agy update", latestUrl: null },
  ],
};

/** CLI の実行ファイルの実体のパス（リンクを解いたもの）から入れ方を見分ける。分からなければ null（上げ方が分からないので知らせない） */
export function cliInstallOf(cli: UpdatableCli, realPath: string): CliInstall | null {
  return CLI_INSTALLS[cli].find((install) => install.match === null || realPath.includes(install.match)) ?? null;
}

/** `--version` の出力（Codex の「codex-cli 0.169.0」・agy の「1.5.24」）の最後の行から版を取り出す。読めなければ null */
export function parseCliVersion(output: string): string | null {
  const line = output.trim().split("\n").at(-1) ?? "";
  return line.match(/(\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.]+)?)\s*$/)?.[1] ?? null;
}

/** 聞いた先の答えから最新の版を取り出す（cask も npm も version。cask の「1.5.24,5270640559783936」は , より前が版）。読めなければ null */
export function cliLatestOf(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const latest = (body as { version?: unknown }).version;
  if (typeof latest !== "string") return null;
  const version = latest.split(",")[0]?.trim() ?? "";
  return /^\d+\.\d+/.test(version) ? version : null;
}

/** 新しい版があるか（読めないものは知らせない） */
export function isNewer(latest: string | null, current: string | null): boolean {
  return Boolean(latest && current && compareVersions(latest, current) > 0);
}
