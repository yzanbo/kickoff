// タスク候補の AI ツール書き込み（edit_candidate: add・move・trash・フォルダ操作）
import path from "node:path";
import type { Chat } from "@shared/chat/types";
import { baseName, parentPath } from "@shared/foundation/path";
import type { Project } from "@shared/projects/types";
import { candidateItemName } from "@shared/tasks/names";
import { TASK_TOOLS, type CandidateEditKind } from "@shared/tasks/tools";
import type { AiTurn } from "@/foundation/core/aiTools/tool";
import { Conflict } from "@/foundation/core/errors";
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
  const { folders, newCandidatePath, movedCandidatePath, refuseTaken } = d.structure;
  /**
   * 相手（変えるもの・行き先のパス）を決めてから承認を聞き、聞いたあとで引き直しても同じなら、その名前を返す。渡された名前は、使える形にそろえた別のフォルダにも当たるので、
   * 聞いている間にフォルダが動くと、承認したのと別のものを変えることになる。find は、同じ名前があるときなど断るものを、ここで断る（聞いたあとで断らないように）
   */
  const approveAt = async (find: () => Promise<string>, what: (at: string) => string): Promise<string> => {
    const at = await find();
    await approve(what(at));
    if ((await find()) !== at) throw new Conflict(`承認を待つ間に、タスク候補のフォルダ「${input.heading ?? ""}」が変わりました。いまの一覧を確かめてからやり直してください`);
    return at;
  };
  /** 新しく作る・動かした先のパスを決め、そこに別のものがあれば断る */
  const free = async (from: string | null, at: string): Promise<string> => {
    await refuseTaken(project, from, at);
    return at;
  };
  const into = (heading: string | null) => (heading === null ? "" : `フォルダ「${heading}」に`);
  switch (input.kind) {
    case "add": {
      const title = need(input.title, "title", input.kind);
      const at = await approveAt(
        async () => free(null, await newCandidatePath(project, { title, heading: input.heading })),
        (p) => `${into(parentPath(p))}タスク候補「${candidateItemName(p)}」を足す`,
      );
      const item = await d.structure.addCandidate(project, { title, heading: parentPath(at), content: input.content }, "ai");
      return `タスク候補「${item.path}」を足しました（ファイル: \`${path.join(candidateDir, item.path)}\`）。`;
    }
    case "move": {
      const rel = need(input.path, "path", input.kind);
      if (input.title === undefined && input.heading === undefined) throw new Error("kind: move には title か heading が要ります");
      const next = () => movedCandidatePath(project, rel, { title: input.title, heading: input.heading });
      if ((await next()) === rel) return `タスク候補「${rel}」は、もともとその名前です。`;
      const at = await approveAt(
        async () => free(rel, await next()),
        (p) => `タスク候補「${rel}」を「${p}」に動かす`,
      );
      const item = await d.structure.moveCandidate(project, rel, { title: input.title, heading: parentPath(at) }, "ai");
      return `タスク候補「${rel}」を「${item.path}」に動かしました（ノートのチャットと確かめも付いていきます）。`;
    }
    case "trash": {
      const rel = need(input.path, "path", input.kind);
      await d.service.candidateItem(project, rel);
      await approve(`タスク候補「${rel}」をゴミ箱へ入れる`);
      await d.structure.trashCandidate(project, rel);
      return `タスク候補「${rel}」を Kickoff のゴミ箱へ入れました（3 日は戻せます）。`;
    }
    case "add_folder": {
      const given = need(input.heading, "heading", input.kind);
      const heading = await approveAt(async () => free(null, await folders.planned(project, given)), (at) => `タスク候補のフォルダ「${at}」を作る`);
      const made = await folders.add(project, heading, "ai");
      return `タスク候補のフォルダ「${made}」を作りました（候補は edit_candidate の add・move の heading で入れます）。`;
    }
    case "rename_folder": {
      const given = need(input.heading, "heading", input.kind);
      const name = need(input.name, "name", input.kind);
      const now = await folders.existing(project, given);
      if (folders.renamed(now, name) === now) return `タスク候補のフォルダ「${now}」は、もともとその名前です。`;
      const heading = await approveAt(
        async () => {
          const at = await folders.existing(project, given);
          await refuseTaken(project, at, folders.renamed(at, name));
          return at;
        },
        (at) => `タスク候補のフォルダ「${at}」の名前を「${baseName(folders.renamed(at, name))}」に変える`,
      );
      const next = await folders.rename(project, heading, name, "ai");
      return `タスク候補のフォルダ「${heading}」を「${next}」に変えました（中の候補・ノートのチャット・確かめも付いていきます）。`;
    }
    case "trash_folder": {
      const given = need(input.heading, "heading", input.kind);
      const heading = await approveAt(() => folders.existing(project, given), (at) => `タスク候補のフォルダ「${at}」を中の候補ごとゴミ箱へ入れる`);
      const rel = await folders.trash(project, heading);
      return `タスク候補のフォルダ「${rel}」を中の候補ごと Kickoff のゴミ箱へ入れました（3 日は戻せます）。`;
    }
  }
}
