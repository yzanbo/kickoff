// 参考資料の 1 行の表示（名前と、乗せたときの全文）と、押したときに開く先
import { formatTaskNumber, taskNumberLabel } from "@shared/chat/chatTask";
import { webUrlOf } from "@shared/foundation/linkTarget";
import { baseName } from "@shared/foundation/path";
import { taskPathNaming } from "@shared/tasks/pathNames";
import { parseTaskRefTarget, positiveIdOf, type TaskRefTarget } from "@shared/tasks/refs";
import type { TaskRef, TaskRefKind } from "@shared/tasks/types";

/** 押したときに開く先（読めない先は null = 押せない）。タスクの projectId はほかのプロジェクトのタスクならその ID（同じプロジェクトなら null） */
export type RefOpen =
  | { kind: "note"; path: string }
  | { kind: "file"; path: string }
  | { kind: "url"; url: string }
  | { kind: "task"; projectId: number | null; number: number }
  | { kind: "chat"; chatId: number };

/** タスクの先（タスクの参考資料でなければ・読めなければ null。書き方は @shared/tasks/refs） */
export const refTaskOf = (ref: Pick<TaskRef, "kind" | "target">): TaskRefTarget | null => (ref.kind === "task" ? parseTaskRefTarget(ref.target) : null);

/**
 * 参考資料のどれかが、ほかのプロジェクトのそのタスクを指すか（number が null はそのプロジェクトのどれか）。
 * そのタスクの名前は 1 件の応答に入っているので、そのタスクの知らせ tasks で 1 件を取り直すか決める
 */
export const refsPointToTask = (refs: readonly Pick<TaskRef, "kind" | "target">[], projectId: number, number: number | null): boolean =>
  refs.some((r) => {
    const pointed = refTaskOf(r);
    return pointed?.projectId === projectId && (number === null || pointed.number === number);
  });

/** 「＋」の欄の番号を、選んだプロジェクトのタスクの先にする（同じプロジェクトなら書いたまま。形はコアが確かめる） */
export const taskTargetInput = (projectId: number, own: number, text: string): string => (projectId === own ? text.trim() : `${projectId}:${text.trim()}`);

/** チャットの ID（チャットの参考資料でなければ・読めなければ null） */
export const refChatId = (ref: TaskRef): number | null => (ref.kind === "chat" ? positiveIdOf(ref.target) : null);

export function refOpenOf(ref: TaskRef): RefOpen | null {
  switch (ref.kind) {
    case "note":
    case "file":
      return { kind: ref.kind, path: ref.target };
    case "url":
      // http・https のほかの書き方は開かない
      return webUrlOf(ref.target) ? { kind: "url", url: ref.target } : null;
    case "task": {
      const pointed = refTaskOf(ref);
      return pointed === null ? null : { kind: "task", projectId: pointed.projectId, number: pointed.number };
    }
    case "chat": {
      const chatId = refChatId(ref);
      return chatId === null ? null : { kind: "chat", chatId };
    }
  }
}

/** 行の名前に添えるもの（project: ほかのプロジェクトのタスクのプロジェクトの名前。見つからなければ null。missing: ノート・ファイルの先が見つからない） */
export interface RefLabelExtra {
  project?: string | null;
  missing?: boolean;
}

/** タスクの番号の書き方（ほかのプロジェクトは名前を前に。名前が分からなければ「ほかのプロジェクトの」） */
function taskHead(ref: Pick<TaskRef, "target">, pointed: TaskRefTarget | null, project: string | null | undefined): string {
  if (pointed === null) return ref.target;
  if (pointed.projectId === null) return formatTaskNumber(pointed.number);
  return project ? taskNumberLabel(pointed.number, project) : `ほかのプロジェクトの ${formatTaskNumber(pointed.number)}`;
}

/**
 * 行の名前と乗せたときの全文。ノート・ファイルはファイル名（全文はパス。タスクの設計とレビューのノートは「0142 設計」）、URL はホストと道（全文は URL）、
 * タスクは番号と名前（ほかのプロジェクトは番号の前にその名前）、チャットは名前。named は部品が引いたタスクの名前・チャットの名前
 * （見つからなければ null、一覧がまだ届かず分からなければ undefined）。見つからない先は名前に添え、押せなくする（missing）
 */
export function refLabelOf(ref: Pick<TaskRef, "kind" | "target">, named: string | null | undefined, extra: RefLabelExtra = {}): { label: string; tip: string; missing: boolean } {
  switch (ref.kind) {
    case "note":
    case "file": {
      const name = (ref.kind === "note" ? taskPathNaming.title(ref.target) : null) ?? (baseName(ref.target) || ref.target);
      return extra.missing ? { label: `${name}（見つかりません）`, tip: `${ref.target}（見つかりません）`, missing: true } : { label: name, tip: ref.target, missing: false };
    }
    case "url": {
      const url = webUrlOf(ref.target);
      const path = url ? `${url.host}${url.pathname === "/" ? "" : url.pathname}${url.search}` : ref.target;
      return { label: path, tip: ref.target, missing: false };
    }
    case "task": {
      const head = taskHead(ref, refTaskOf(ref), extra.project);
      const label = named === undefined ? head : named === null ? `${head}（見つかりません）` : `${head} ${named}`;
      return { label, tip: label, missing: named === null };
    }
    case "chat": {
      const label = named ?? `チャット ${ref.target}`;
      return { label, tip: label, missing: false };
    }
  }
}

/** 足す欄の「先」の書き方の例（種類ごと） */
export const REF_TARGET_HINTS: Record<TaskRefKind, string> = {
  note: "ノートのフォルダからのパス（例: 資料/画面.md）",
  task: "タスクの番号（例: 12）",
  file: "プロジェクトのフォルダからのパス（例: src/index.ts）",
  url: "https:// で始まる URL",
  chat: "チャットの ID",
};
