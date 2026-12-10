// 参考資料の 1 行の表示（名前と、乗せたときの全文）と、押したときに開く先
import { formatTaskNumber } from "@shared/chat/chatTask";
import { baseName } from "@shared/foundation/path";
import type { TaskRef, TaskRefKind } from "@shared/tasks/types";

/** 押したときに開く先（読めない先は null = 押せない） */
export type RefOpen =
  | { kind: "note"; path: string }
  | { kind: "file"; path: string }
  | { kind: "url"; url: string }
  | { kind: "task"; number: number }
  | { kind: "chat"; chatId: number };

/** 1 以上の整数の文字なら数（タスクの番号・チャットの ID） */
function positiveId(text: string): number | null {
  const n = Number(text);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** タスクの番号（タスクの参考資料でなければ・読めなければ null） */
export const refTaskNumber = (ref: Pick<TaskRef, "kind" | "target">): number | null => (ref.kind === "task" ? positiveId(ref.target) : null);

/** チャットの ID（チャットの参考資料でなければ・読めなければ null） */
export const refChatId = (ref: TaskRef): number | null => (ref.kind === "chat" ? positiveId(ref.target) : null);

/** http・https の URL なら URL（ほかの書き方は開かない） */
function webUrl(text: string): URL | null {
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  return url.protocol === "https:" || url.protocol === "http:" ? url : null;
}

export function refOpenOf(ref: TaskRef): RefOpen | null {
  switch (ref.kind) {
    case "note":
    case "file":
      return { kind: ref.kind, path: ref.target };
    case "url":
      return webUrl(ref.target) ? { kind: "url", url: ref.target } : null;
    case "task": {
      const number = refTaskNumber(ref);
      return number === null ? null : { kind: "task", number };
    }
    case "chat": {
      const chatId = refChatId(ref);
      return chatId === null ? null : { kind: "chat", chatId };
    }
  }
}

/**
 * 行の名前と乗せたときの全文。ノート・ファイルはファイル名（全文はパス）、URL はホストと道（全文は URL）、
 * タスクは番号と名前、チャットは名前。named は部品が引いたタスクの名前・チャットの名前（見つからなければ null、一覧がまだ届かず分からなければ undefined）
 */
export function refLabelOf(ref: Pick<TaskRef, "kind" | "target">, named: string | null | undefined): { label: string; tip: string; missing: boolean } {
  switch (ref.kind) {
    case "note":
    case "file":
      return { label: baseName(ref.target) || ref.target, tip: ref.target, missing: false };
    case "url": {
      const url = webUrl(ref.target);
      const path = url ? `${url.host}${url.pathname === "/" ? "" : url.pathname}${url.search}` : ref.target;
      return { label: path, tip: ref.target, missing: false };
    }
    case "task": {
      const number = refTaskNumber(ref);
      const head = number === null ? ref.target : formatTaskNumber(number);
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
  note: "ノートのフォルダからのパス（例: 設計/画面.md）",
  task: "タスクの番号（例: 12）",
  file: "プロジェクトのフォルダからのパス（例: src/index.ts）",
  url: "https:// で始まる URL",
  chat: "チャットの ID",
};
