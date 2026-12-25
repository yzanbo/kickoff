// タスク候補の AI ツール書き込み（edit_candidate: add・move・trash・フォルダ操作）
import path from "node:path";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { TASK_TOOLS, type CandidateEditKind } from "@shared/tasks/tools";
import type { AiTurn } from "@/foundation/core/aiTools/tool";
import { approveTaskWrite, need, writeTarget, type TaskToolDeps } from "./aiTaskBase";

type Turn = Pick<AiTurn, "chatId" | "ask" | "workdir">;
type ProjectRef = string | number;

export interface CandidateToolInput {
  kind: CandidateEditKind;
  project?: ProjectRef;
  title?: string;
  heading?: string | null;
  name?: string;
  content?: string;
  path?: string;
}

/** タスク候補を足す・動かす・ゴミ箱へ入れる（ノートの操作の道なので、ノートのチャット・状態・確かめが付いていく） */
export async function runCandidateTool(d: TaskToolDeps, input: CandidateToolInput, turn: Turn): Promise<string> {
  const { self, project }: { self: Chat; project: Project } = writeTarget(d, turn, input.project);
  const approve = (what: string) => approveTaskWrite(d, turn, self, project, TASK_TOOLS.candidate, input as unknown as Record<string, unknown>, what);
  const candidateDir = d.service.candidateDirOf(project);
  switch (input.kind) {
    case "add": {
      const title = need(input.title, "title", input.kind);
      await approve(`タスク候補「${title}」を足す`);
      const item = await d.structure.addCandidate(project, { title, heading: input.heading ?? null, content: input.content }, "ai");
      return `タスク候補「${item.path}」を足しました（ファイル: \`${path.join(candidateDir, item.path)}\`）。`;
    }
    case "move": {
      const rel = need(input.path, "path", input.kind);
      if (input.title === undefined && input.heading === undefined) throw new Error("kind: move には title か heading が要ります");
      await d.service.candidateItem(project, rel);
      await approve(`タスク候補「${rel}」を動かす`);
      const item = await d.structure.moveCandidate(project, rel, { title: input.title, heading: input.heading }, "ai");
      return item.path === rel ? `タスク候補「${rel}」は、もともとその名前です。` : `タスク候補「${rel}」を「${item.path}」に動かしました（ノートのチャットと確かめも付いていきます）。`;
    }
    case "trash": {
      const rel = need(input.path, "path", input.kind);
      await d.service.candidateItem(project, rel);
      await approve(`タスク候補「${rel}」をゴミ箱へ入れる`);
      await d.structure.trashCandidate(project, rel);
      return `タスク候補「${rel}」を Kickoff のゴミ箱へ入れました（3 日は戻せます）。`;
    }
    case "add_folder": {
      const heading = need(input.heading, "heading", input.kind);
      await approve(`タスク候補のフォルダ「${heading}」を作る`);
      const made = await d.structure.folders.add(project, heading, "ai");
      return `タスク候補のフォルダ「${made}」を作りました（候補は edit_candidate の add・move の heading で入れます）。`;
    }
    case "rename_folder": {
      const heading = need(input.heading, "heading", input.kind);
      const name = need(input.name, "name", input.kind);
      await d.structure.folders.existing(project, heading);
      await approve(`タスク候補のフォルダ「${heading}」の名前を「${name}」に変える`);
      const next = await d.structure.folders.rename(project, heading, name, "ai");
      return next === heading ? `タスク候補のフォルダ「${heading}」は、もともとその名前です。` : `タスク候補のフォルダ「${heading}」を「${next}」に変えました（中の候補・ノートのチャット・確かめも付いていきます）。`;
    }
    case "trash_folder": {
      const heading = need(input.heading, "heading", input.kind);
      await d.structure.folders.existing(project, heading);
      await approve(`タスク候補のフォルダ「${heading}」を中の候補ごとゴミ箱へ入れる`);
      const rel = await d.structure.folders.trash(project, heading);
      return `タスク候補のフォルダ「${rel}」を中の候補ごと Kickoff のゴミ箱へ入れました（3 日は戻せます）。`;
    }
  }
}
