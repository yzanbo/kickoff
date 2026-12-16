// タスクの AI ツール（edit_task）のうち、GitHub の PR・Issue の紐づけ（add_github・remove_github。aiTaskWrites.ts から呼ぶ）。
// 「#45」とだけ渡されたら、連携先のリポジトリで番号を引いて PR か Issue かを決める（AI の gh が見るリポジトリは連携先とずれうるため、Kickoff が引く）。
// 承認を聞く前に全部確かめる（URL の形・同じものがもう紐づいていないか・番号を引けるか）。聞いたあとで断らないため
import type { Project } from "@shared/projects/types";
import { taskGitHubLinkLabel } from "@shared/tasks/githubLinks";
import { githubLinkLine } from "./aiGitHubText";
import { need, type TaskToolDeps } from "./aiTaskBase";
import type { TaskRow } from "./db/tasks";
import { GITHUB_WAIT_READ_MS } from "./githubStates";

export interface GitHubLinkToolInput {
  kind: "add_github" | "remove_github";
  url?: string;
  github_link_id?: number;
}

/** 連携先の番号だけの書き方（「#45」「45」） */
const NUMBER_ONLY = /^#?(\d+)$/;

export async function runGitHubLinkTool(
  d: TaskToolDeps,
  project: Project,
  row: TaskRow,
  label: string,
  input: GitHubLinkToolInput,
  approve: (what: string) => Promise<void>,
): Promise<string> {
  if (input.kind === "remove_github") {
    const id = need(input.github_link_id, "github_link_id", input.kind);
    const link = d.service.githubLinks.get(row.id, id);
    if (!link) throw new Error(`${label}に GitHub の紐づけ ID ${id} はありません（read_task で ID を確かめてください）`);
    await approve(`紐づけ ID ${id}（GitHub の ${taskGitHubLinkLabel(link)}）を外す`);
    await d.edits.githubLinks.remove(project, row.number, id, "ai");
    return `${label}から GitHub の紐づけ ID ${id}（${taskGitHubLinkLabel(link)}）を外しました。`;
  }
  const given = need(input.url, "url", input.kind).trim();
  const numberOnly = NUMBER_ONLY.exec(given);
  const number = numberOnly ? Number(numberOnly[1]) : null;
  if (number !== null && !(Number.isSafeInteger(number) && number > 0)) throw new Error(`番号「${given}」は PR・Issue の番号ではありません`);
  const resolved = number === null ? null : await d.github.resolveNumber(project, number, GITHUB_WAIT_READ_MS);
  const url = resolved?.url ?? given;
  const parsed = d.edits.githubLinks.prepare(project, row.number, url);
  await approve(`紐づけに GitHub の ${taskGitHubLinkLabel(parsed)} を足す`);
  const link = await d.edits.githubLinks.add(project, row.number, url, "ai");
  // 番号から引いたものは、いま聞いた答えをそのまま使う（同じ番号をもう一度聞かない）
  const [state] = resolved ? [{ id: link.id, item: resolved, problem: null }] : await d.github.read(project, [link], GITHUB_WAIT_READ_MS);
  return `${label}に GitHub の PR・Issue を紐づけました: ${githubLinkLine(link, state, { reasons: true })}`;
}
