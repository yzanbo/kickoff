// AI の画面を開くツール（palette の open_tool_view）に渡す、「GitHub」の画面の PR・Issue と「CI」の画面の実行（番号・ID で指す。GitHub の画面と同じ連携先で引く）。
// PR・Issue・CI は AI が gh で探せるので、探すツールには出さない
import type { PaletteAiItems, PaletteChatPlace } from "@/features/palette/core/index";
import { GITHUB_VIEW_NAMES } from "@shared/github/viewNames";
import type { Project } from "@shared/projects/types";
import type { CiService } from "./ci";
import { lookupItems } from "./palette";
import type { GitHubService } from "./service";

/** AI の渡した PR・Issue（「12」「#12」「pr 12」「issue #12」・GitHub の URL。種類を省けば null = どちらでも。読めなければ null） */
export function githubRefIn(given: string): { kind: "pr" | "issue" | null; number: number } | null {
  const text = given.trim();
  const url = /\/(pull|issues)\/(\d{1,9})(?:[/?#].*)?$/.exec(text);
  if (url) return { kind: url[1] === "pull" ? "pr" : "issue", number: Number(url[2]) };
  const m = /^(?:(pr|pull request|issue)\s*)?#?(\d{1,9})$/i.exec(text);
  if (!m) return null;
  const word = m[1]?.toLowerCase();
  return { kind: word === undefined ? null : word === "issue" ? "issue" : "pr", number: Number(m[2]) };
}

/** AI の渡した CI の実行の ID（数字か、実行の URL の …/actions/runs/<ID>。読めなければ null） */
export function ciRunIdIn(given: string): number | null {
  const text = given.trim();
  const m = /^(\d{1,15})$/.exec(text) ?? /\/actions\/runs\/(\d{1,15})(?:[/?#].*)?$/.exec(text);
  return m ? Number(m[1]) : null;
}

const projectOf = (project: (id: number) => Project | undefined, place: PaletteChatPlace): Project => {
  const found = project(place.projectId);
  if (!found) throw new Error("このチャットのプロジェクトが見つかりません");
  return found;
};

/** palette に登録するもの（「GitHub」の PR・Issue） */
export function githubItemAiItems(d: { github: GitHubService; project(id: number): Project | undefined }): PaletteAiItems {
  return {
    view: GITHUB_VIEW_NAMES.github.id,
    help: "PR・Issue の番号（「12」「pr 12」「issue 12」か GitHub の URL）。その 1 件の詳細を開く",
    async resolve(place, item) {
      const ref = githubRefIn(item);
      if (!ref) throw new Error(`PR・Issue の番号「${item}」が読めません（「12」「pr 12」「issue 12」のように番号で指す）`);
      // 番号は PR と Issue で重ならないので、種類を省いたら両方で引く（あるほうだけが返る）
      const kinds = ref.kind ? [ref.kind] : (["pr", "issue"] as const);
      const [found] = await lookupItems(d.github, projectOf(d.project, place), kinds.map((kind) => ({ kind, number: ref.number })));
      if (!found) throw new Error(`${ref.kind === "issue" ? "Issue" : ref.kind === "pr" ? "PR" : "PR・Issue"} #${ref.number} が見つかりません（このプロジェクトの GitHub の連携先にないか、GitHub と連携していない）`);
      return { item: { kind: "github_item", item_kind: found.kind, number: found.number }, label: `${found.kind === "pr" ? "PR" : "Issue"} #${found.number}「${found.title}」` };
    },
  };
}

/** palette に登録するもの（「CI」の実行） */
export function ciRunAiItems(d: { ci: Pick<CiService, "lookupRuns">; project(id: number): Project | undefined }): PaletteAiItems {
  return {
    view: GITHUB_VIEW_NAMES.ci.id,
    help: "実行の ID（gh run list の ID か、実行の URL）。その実行の中身を開く",
    async resolve(place, item) {
      const id = ciRunIdIn(item);
      if (id === null) throw new Error(`CI の実行の ID「${item}」が読めません（gh run list の ID か、実行の URL で指す）`);
      const [run] = await d.ci.lookupRuns(projectOf(d.project, place), [id]);
      if (!run) throw new Error(`CI の実行 ${id} が見つかりません（このプロジェクトの GitHub の連携先にないか、GitHub と連携していない）`);
      return { item: { kind: "ci_run", run_id: run.id }, label: `CI の実行「${run.workflow} #${run.number}」` };
    },
  };
}
