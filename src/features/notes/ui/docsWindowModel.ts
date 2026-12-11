// 資料のウィンドウ（タスクの資料のノートをタブで並べる、プロジェクトごとの別ウィンドウ）へ開く頼みの受け渡し（純粋）。
// 開いたばかりのウィンドウは、受け始める前に送った知らせを落とすので、頼んだウィンドウは「受け取った」が返るまで頼みを持ち、
// ウィンドウが「受け取れる」と知らせたら送り直す（届き方は docsWindow.ts）
import type { NoteArea } from "@shared/notes/areas";

/** 資料のウィンドウで開くノート（id は頼みごとの印。送り直しで同じ頼みが 2 回届いても 1 回だけ開く） */
export interface DocsOpen {
  id: string;
  projectId: number;
  area: NoteArea;
  path: string;
}

/** 頼んだウィンドウ: 「受け取った」が返っていない頼み */
export interface DocsRequests {
  add(request: DocsOpen): void;
  /** そのプロジェクトの資料のウィンドウが受け取れるようになった: 送り直す頼み（頼んだ順） */
  resendFor(projectId: number): DocsOpen[];
  /** 受け取った・開けなかった頼みを外す */
  settle(id: string): void;
}

export function createDocsRequests(): DocsRequests {
  const pending = new Map<string, DocsOpen>();
  return {
    add: (request) => void pending.set(request.id, request),
    resendFor: (projectId) => [...pending.values()].filter((r) => r.projectId === projectId),
    settle: (id) => void pending.delete(id),
  };
}

/** 資料のウィンドウが届いた頼みにすること: open = 開いて受け取ったと返す・ack = もう開いたので返すだけ・skip = ほかのプロジェクトのもの */
export type DocsReceipt = "open" | "ack" | "skip";

/** 資料のウィンドウ: 届いた頼みの扱いを決める関数（開いた頼みの印を覚える） */
export function createDocsReceiver(projectId: number): (request: DocsOpen) => DocsReceipt {
  const opened = new Set<string>();
  return (request) => {
    if (request.projectId !== projectId) return "skip";
    if (opened.has(request.id)) return "ack";
    opened.add(request.id);
    return "open";
  };
}

/** タブがあった欄が空になったか（最後のタブを閉じたらウィンドウごと閉じる。開いたばかりでまだタブが届いていない間は閉じない） */
export const emptiedOut = (before: number, after: number): boolean => before > 0 && after === 0;

/** ウィンドウの名前（プロジェクトの名前が分からなければ「資料」だけ） */
export const docsWindowTitle = (projectName: string | undefined): string => (projectName ? `資料 — ${projectName}` : "資料");
