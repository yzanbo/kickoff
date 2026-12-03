// CI の結果（GitHub Actions の REST の応答・gh run view のログ）を画面の形にする（純粋な関数。テストは ciNormalize.test.ts）
import type { CiExternalCheck, CiJob, CiRun, CiStepLog } from "@shared/github/ciTypes";
import { ciStateOf, commitStatusState } from "@shared/github/checks";

// GitHub の答えは形が決まらないので、読むところだけ any で受ける
type Raw = any;

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** REST の workflow run 1 つ */
export function toCiRun(raw: Raw): CiRun {
  return {
    id: Number(raw?.id ?? 0),
    workflow: str(raw?.name) ?? "（名前のないワークフロー）",
    number: Number(raw?.run_number ?? 0),
    attempt: Number(raw?.run_attempt ?? 1),
    title: str(raw?.display_title) ?? str(raw?.head_commit?.message)?.split("\n")[0] ?? "",
    branch: str(raw?.head_branch),
    event: str(raw?.event) ?? "",
    sha: String(raw?.head_sha ?? ""),
    state: ciStateOf(raw?.status, raw?.conclusion),
    url: String(raw?.html_url ?? ""),
    pulls: (Array.isArray(raw?.pull_requests) ? raw.pull_requests : []).map((p: Raw) => Number(p?.number)).filter((n: number) => Number.isInteger(n) && n > 0),
    actor: str(raw?.actor?.login),
    created_at: String(raw?.created_at ?? ""),
    updated_at: String(raw?.updated_at ?? raw?.created_at ?? ""),
  };
}

/** REST の job 1 つ（ステップは番号の順） */
export function toCiJob(raw: Raw): CiJob {
  const steps = (Array.isArray(raw?.steps) ? raw.steps : []).map((s: Raw) => ({ number: Number(s?.number ?? 0), name: String(s?.name ?? ""), state: ciStateOf(s?.status, s?.conclusion) }));
  return {
    id: Number(raw?.id ?? 0),
    name: String(raw?.name ?? ""),
    state: ciStateOf(raw?.status, raw?.conclusion),
    started_at: str(raw?.started_at),
    completed_at: str(raw?.completed_at),
    url: str(raw?.html_url),
    steps: steps.sort((a: { number: number }, b: { number: number }) => a.number - b.number),
  };
}

/**
 * ブランチの先頭のコミットの、外の CI の成否（commit status と、GitHub Actions でない check run）。
 * statusBody は REST の commits/{ref}/status、checksBody は commits/{ref}/check-runs の答え
 */
export function toExternalChecks(branch: string, statusBody: Raw, checksBody: Raw): CiExternalCheck[] {
  const sha = String(statusBody?.sha ?? checksBody?.check_runs?.[0]?.head_sha ?? "");
  const statuses = (Array.isArray(statusBody?.statuses) ? statusBody.statuses : []).map(
    (s: Raw): CiExternalCheck => ({
      name: String(s?.context ?? ""),
      branch,
      sha,
      state: commitStatusState(s?.state),
      description: str(s?.description),
      url: str(s?.target_url),
      updated_at: str(s?.updated_at),
    }),
  );
  const checks = (Array.isArray(checksBody?.check_runs) ? checksBody.check_runs : [])
    .filter((c: Raw) => c?.app?.slug !== "github-actions")
    .map(
      (c: Raw): CiExternalCheck => ({
        name: String(c?.name ?? ""),
        branch,
        sha: String(c?.head_sha ?? sha),
        state: ciStateOf(c?.status, c?.conclusion),
        description: str(c?.output?.title),
        url: str(c?.details_url) ?? str(c?.html_url),
        updated_at: str(c?.completed_at) ?? str(c?.started_at),
      }),
    );
  return [...statuses, ...checks];
}

/** 行の頭の時刻（gh run view --log の各行。頭に BOM が付くことがある） */
const LINE_TIME = /^\uFEFF?\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/;

/** gh が書く「^[[」（ESC を ^ と [ で書いたもの）の色の印 */
const CARET_ESC = /\^\[\[(?=[0-9;?]*[ -/]*[@-~])/g;

/**
 * gh run view --log（--log-failed）の出力（1 行 =「ジョブの名前 \t ステップの名前 \t 時刻 行」）を、ジョブ・ステップごとに分ける。
 * 出てきた順を保ち、行の頭の時刻は外す（色の制御文字は残す。gh が「^[」と書いたものは ESC に戻す）。形の違う行は前のステップの続きにする
 */
export function parseRunLog(text: string): { job: string; step: string; lines: string[] }[] {
  const out: { job: string; step: string; lines: string[] }[] = [];
  for (const raw of text.split("\n")) {
    if (raw === "" && out.length === 0) continue;
    const first = raw.indexOf("\t");
    const second = first < 0 ? -1 : raw.indexOf("\t", first + 1);
    // gh は端末でないとき ESC を「^[」の 2 文字で書くので、色の印に戻す（画面で色を付け、AI に渡すときは外せるように）
    const line = (second < 0 ? raw : raw.slice(second + 1)).replace(LINE_TIME, "").replace(/\r$/, "").replace(CARET_ESC, "\u001b[");
    const job = second < 0 ? (out.at(-1)?.job ?? "") : raw.slice(0, first);
    const step = second < 0 ? (out.at(-1)?.step ?? "") : raw.slice(first + 1, second);
    const last = out.at(-1);
    if (last && last.job === job && last.step === step) last.lines.push(line);
    else out.push({ job, step, lines: [line] });
  }
  // 終わりの改行でできた空の行は落とす
  const tail = out.at(-1);
  if (tail && tail.lines.at(-1) === "") tail.lines.pop();
  return out;
}

/** 1 つのジョブのログを、ステップごとにまとめる（同じ名前のステップが離れて出ても 1 つに。出てきた順） */
export function stepLogsOf(text: string): CiStepLog[] {
  const steps = new Map<string, string[]>();
  for (const part of parseRunLog(text)) steps.set(part.step, [...(steps.get(part.step) ?? []), ...part.lines]);
  return [...steps].map(([name, lines]) => ({ name, lines }));
}

/** 色・カーソルの制御文字（ANSI のエスケープ）を外す（AI に渡すチップの中身） */
export const stripAnsi = (text: string): string => text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");

/** Dependabot の更新の実行の名前の末尾（実行ごとに違う番号。「npm_and_yarn in /apps/web for vite - Update #1568188283」） */
const DYNAMIC_RUN_SUFFIX = / - Update #\d+$/;

/**
 * 実行をまとめるワークフローの見分け（純粋な関数）: ふつうはワークフローの名前。GitHub が用意する dynamic のワークフロー（Dependabot の更新）は
 * 実行ごとに名前の末尾の番号が違うので外す（同じ更新のやり直しは 1 つ、エコシステム・ディレクトリ・依存の違う更新は別々）
 */
function workflowKeyOf(run: Pick<CiRun, "workflow" | "event">): string {
  return run.event === "dynamic" ? run.workflow.replace(DYNAMIC_RUN_SUFFIX, "") : run.workflow;
}

/**
 * ワークフローとブランチの組ごとのいちばん新しい実行（同じ組の古い実行は見ない = 落ちたあと通った組は落ちていない。純粋な関数）。
 * branches を渡せばそのブランチだけ。ブランチの分からない実行は数えない
 */
function latestRunsByWorkflowBranch(runs: readonly CiRun[], branches?: ReadonlySet<string>): CiRun[] {
  const latest = new Map<string, CiRun>();
  for (const run of runs) {
    if (!run.branch || (branches && !branches.has(run.branch))) continue;
    const key = `${run.branch}\u0000${workflowKeyOf(run)}`;
    const seen = latest.get(key);
    if (!seen || run.created_at > seen.created_at || (run.created_at === seen.created_at && run.id > seen.id)) latest.set(key, run);
  }
  return [...latest.values()];
}

/**
 * 失敗している実行（全 GitHub の CI の上の欄。純粋な関数）: ワークフローとブランチの組ごとのいちばん新しい実行が落ちているもの
 * （落ちたあと同じ組で通っていれば出さない。動いている最中の組も、まだ落ちていないので出さない）。終わったのが新しい順
 */
export function failingRuns(runs: readonly CiRun[]): CiRun[] {
  return latestRunsByWorkflowBranch(runs)
    .filter((r) => r.state === "failure")
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id);
}

/**
 * 失敗を知らせる実行（純粋な関数）: 見張るブランチの、ワークフローごとのいちばん新しい実行（latestRunsByWorkflowBranch = 落ちたあと通ったものは知らせない）のうち、
 * 終わって落ちていて、まだ知らせておらず、終わってから recentMs 以内のもの（Kickoff を入れた・見張りを入れたときに、ずっと前の失敗をまとめて知らせない）
 */
export function failuresToNotify(runs: CiRun[], branches: Set<string>, notified: Set<number>, now: number, recentMs: number): CiRun[] {
  return latestRunsByWorkflowBranch(runs, branches)
    .filter((r) => r.state === "failure" && !notified.has(r.id) && now - Date.parse(r.updated_at) <= recentMs)
    .sort((a, b) => a.id - b.id);
}
