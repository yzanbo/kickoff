// 別ウィンドウ（ツールパネルの別ウィンドウ・画面だけの別ウィンドウ）の画面へ、1 件を開く頼みを知らせで届ける。
// 開いたばかりのウィンドウは読み込みが済むまで知らせを受けられないので、受けられるようになったら（toolViewReady）送った側が送り直す
import { useEffect } from "react";
import { parsePopout } from "@/foundation/ui/navigation/popout";
import { onWindowMessage, postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import type { AppHost } from "@/foundation/ui/shell/points";
import type { ToolViewOpenRequest } from "./toolViewRequest";

/** 頼みを受ける別ウィンドウ: ツールパネルの別ウィンドウ（アプリに 1 つ） */
export const SIDE_WINDOW = "side";
/** 頼みを受ける別ウィンドウ: 画面だけの別ウィンドウ（プロジェクトと画面ごとに 1 つ） */
export const viewWindowTarget = (projectId: number, view: string): string => `view:${projectId}:${view}`;

/** 届ける頼み（target は受けるウィンドウ。at は頼んだ時刻で、受ける側は前に受けたものより古い頼みを捨てる） */
interface WindowRequest {
  target: string;
  projectId: number;
  view: string;
  request: ToolViewOpenRequest;
  at: number;
}

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** 別ウィンドウの画面で 1 件を開く（target のウィンドウだけが受ける） */
    toolViewOpenRequest: WindowRequest;
    /** 別ウィンドウが頼みを受けられるようになった（読み込みが済んだ。まだ届いていない頼みを送った側が送り直す） */
    toolViewReady: { target: string };
  }
}

/** 送り直すのを待つ時間（ウィンドウを開いてから読み込みが済むまでの分。過ぎたら捨てる） */
const RESEND_WAIT_MS = 20_000;

/** このウィンドウが送った、まだ届いたか分からない頼み（受けるウィンドウごとに最後の 1 つ） */
const unsent = new Map<string, { message: WindowRequest; until: number }>();

/** 別ウィンドウの画面へ頼みを送る（開いていればすぐ届き、開きかけなら受けられるようになったときに送り直す） */
export function sendToWindow(message: Omit<WindowRequest, "at">): void {
  const full: WindowRequest = { ...message, at: Date.now() };
  postWindowMessage("toolViewOpenRequest", full);
  unsent.set(full.target, { message: full, until: full.at + RESEND_WAIT_MS });
}

/** このウィンドウが受ける頼みの宛先（ツールパネルの別ウィンドウ・画面だけの別ウィンドウ。ほかは null） */
function ownTarget(): string | null {
  const popout = parsePopout(location.hash);
  if (popout?.kind === SIDE_WINDOW) return SIDE_WINDOW;
  if (popout?.kind === "view") return viewWindowTarget(popout.projectId, popout.view);
  return null;
}

/**
 * 受け手と送り直す所（take は受けた頼みをこのウィンドウの画面に渡す関数）。受ける別ウィンドウは読み込みが済んだら受けられると知らせ、
 * どのウィンドウも、知らせてきたウィンドウ宛ての頼みが残っていれば送り直す
 */
export function windowDeliveryHosts(take: (projectId: number, view: string, request: ToolViewOpenRequest) => void): AppHost[] {
  return [
    {
      id: "projects.toolViewDeliveryTake",
      windows: "popout",
      useEffect: () =>
        useEffect(() => {
          const target = ownTarget();
          if (target === null) return;
          // 送り直しと元の知らせが両方届くことがあるので、前に受けたものより新しい頼みだけを受ける
          let last = 0;
          const off = onWindowMessage("toolViewOpenRequest", (m) => {
            if (m.target !== target || m.at <= last) return;
            last = m.at;
            take(m.projectId, m.view, m.request);
          });
          postWindowMessage("toolViewReady", { target });
          return off;
        }, []),
    },
    {
      id: "projects.toolViewDeliveryResend",
      windows: "both",
      useEffect: () =>
        useEffect(
          () =>
            onWindowMessage("toolViewReady", ({ target }) => {
              const waiting = unsent.get(target);
              if (!waiting) return;
              unsent.delete(target);
              if (waiting.until > Date.now()) postWindowMessage("toolViewOpenRequest", waiting.message);
            }),
          [],
        ),
    },
  ];
}
