// 1 件の画面の参考資料の欄へ落としたもの（ノート・ファイル・フォルダ・チャット・タスク・URL）を、足すものと足さないもの（理由つき）に分ける（純粋。落とし先は detail/useRefDrop.ts）
import { webLinkOf } from "@shared/foundation/linkTarget";
import type { NoteArea } from "@shared/notes/areas";
import { taskRefTarget } from "@shared/tasks/refs";
import type { TaskRef } from "@shared/tasks/types";

/** 落としたもの（どの機能のドラッグかを読んだあと）。URL は外のアプリ・Kickoff のブラウザのタブ・リンクから */
export type DroppedRefs =
  | { kind: "note"; projectId: number; area: NoteArea; paths: readonly string[] }
  | { kind: "file"; projectId: number; paths: readonly string[] }
  | { kind: "chat"; ids: readonly number[] }
  | { kind: "task"; projectId: number; number: number }
  | { kind: "url"; urls: readonly string[] };

/** 足す先 1 つ（コアへ送る種類と先） */
export type RefCandidate = Pick<TaskRef, "kind" | "target">;

/** 足さないもの 1 つ（reason は画面に出す理由） */
export interface RefRefusal extends RefCandidate {
  reason: string;
}

export interface RefDropPlan {
  add: RefCandidate[];
  refused: RefRefusal[];
}

/** 足さない理由（ノート・ファイルの先はタスクのプロジェクトのフォルダからの相対パスで持つので、ほかのプロジェクトのものは指せない） */
export const REF_DROP_REFUSALS = {
  aiHidden: "AI に見せないノートは参考資料にできません",
  otherNotes: "ほかのプロジェクト・共通のノートは参考資料にできません",
  otherFiles: "ほかのプロジェクトのファイルは参考資料にできません",
  self: "タスク自身は参考資料にできません",
  notWeb: "http か https の URL だけ足せます",
  app: "Kickoff の中のリンクは参考資料にできません",
  already: "もう参考資料にあります",
} as const;

/** 同じ先か比べる名前（URL はコアと同じく形をそろえて（URL の href）比べる） */
const keyOf = (c: RefCandidate): string => `${c.kind}\n${c.kind === "url" ? (webLinkOf(c.target) ?? c.target) : c.target}`;

/**
 * 落としたものを、このタスク（own）に足すものと足さないものに分ける。足さないのは: AI に見せないノート・ほかのプロジェクト（共通を含む）のノートとファイル・
 * タスク自身・http / https でない URL・Kickoff の画面の出どころ（appOrigin）の URL（画面の中のリンク・添付。この Mac のいまのポートでしか開けない）・
 * もうある先（落としたものの中で重なるものも）。チャットとタスクはどのプロジェクトのものも足せる
 */
export function planRefDrop(dropped: DroppedRefs, own: { projectId: number; number: number }, existing: readonly RefCandidate[], appOrigin: string): RefDropPlan {
  const plan: RefDropPlan = { add: [], refused: [] };
  const seen = new Set(existing.map(keyOf));
  const put = (c: RefCandidate, refusal: string | null) => {
    const reason = refusal ?? (seen.has(keyOf(c)) ? REF_DROP_REFUSALS.already : null);
    if (reason !== null) return void plan.refused.push({ ...c, reason });
    seen.add(keyOf(c));
    plan.add.push(c);
  };
  switch (dropped.kind) {
    case "note": {
      const refusal = dropped.area === "ai_hidden" ? REF_DROP_REFUSALS.aiHidden : dropped.projectId !== own.projectId ? REF_DROP_REFUSALS.otherNotes : null;
      for (const path of dropped.paths) put({ kind: "note", target: path }, refusal);
      break;
    }
    case "file": {
      const refusal = dropped.projectId !== own.projectId ? REF_DROP_REFUSALS.otherFiles : null;
      for (const path of dropped.paths) put({ kind: "file", target: path }, refusal);
      break;
    }
    case "chat":
      for (const id of dropped.ids) put({ kind: "chat", target: String(id) }, null);
      break;
    case "task": {
      const self = dropped.projectId === own.projectId && dropped.number === own.number;
      put({ kind: "task", target: taskRefTarget(dropped.projectId, dropped.number, own.projectId) }, self ? REF_DROP_REFUSALS.self : null);
      break;
    }
    case "url":
      for (const url of dropped.urls) {
        const href = webLinkOf(url);
        put({ kind: "url", target: href ?? url }, href === null ? REF_DROP_REFUSALS.notWeb : new URL(href).origin === appOrigin ? REF_DROP_REFUSALS.app : null);
      }
      break;
  }
  return plan;
}

/** text/uri-list の中身を URL の並びに（「#」で始まる行は注釈。空の行と重なりは除く） */
export function urlsOf(uriList: string): string[] {
  const lines = uriList
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
  return [...new Set(lines)];
}

/** 足さない理由を短く（カーソルの横に出す。理由が何種類もあれば最初のものに「など」。なければ null） */
export function refusalHint(refused: readonly Pick<RefRefusal, "reason">[]): string | null {
  const reasons = [...new Set(refused.map((r) => r.reason))];
  return reasons.length === 0 ? null : reasons.length === 1 ? reasons[0] : `${reasons[0]}など`;
}

/**
 * 重ねている間のカーソルの横の表示（blocked: 1 つも足せない = 落とせない理由 / note: 一部を足さないときの知らせ）。
 * 中身がまだ分からない（ほかのアプリの URL・タブ）ときは plan が null で、何も出さない
 */
export function refDropHint(plan: RefDropPlan | null): { tone: "blocked" | "note"; text: string } | null {
  const reason = plan ? refusalHint(plan.refused) : null;
  if (!plan || reason === null) return null;
  return plan.add.length === 0 ? { tone: "blocked", text: reason } : { tone: "note", text: `${plan.refused.length} 件は足しません（${reason}）` };
}

/** 落とすときの見た目の扱い（運ぶ側が許すものから選ぶ。Kickoff の中の物は move だけを許すので move、外のアプリのリンクは copy か link） */
export function dropEffectFor(effectAllowed: string): "copy" | "move" | "link" {
  if (effectAllowed === "move") return "move";
  if (effectAllowed === "link" || effectAllowed === "linkMove") return "link";
  return "copy";
}

/** タスクの一覧の行のドラッグの中身（どのプロジェクトのどの番号） */
export interface TaskDragData {
  projectId: number;
  number: number;
}

/** ドラッグの中身（JSON を読んだもの）をタスクとして読む（形が合わなければ undefined） */
export function taskDragOf(value: unknown): TaskDragData | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { projectId, number } = value as Record<string, unknown>;
  return typeof projectId === "number" && typeof number === "number" && Number.isSafeInteger(number) && number > 0 ? { projectId, number } : undefined;
}
