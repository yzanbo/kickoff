// メインのウィンドウ: サイドバー・ツールパネル・ツールパネルの画面だけの別ウィンドウの受け手。開いている間、いまの画面を写して送り（どれも、開いているプロジェクト・チャットに合わせるため）、
// サイドバーには種類の follow の写し（下書き・子チャットの行に要るパネルの値。chatPanel の panelFollow.ts）を、ツールパネルにはツールパネルの状態そのものを渡す（panel の state/panelHandOff.ts）。
// ツールパネルの別ウィンドウ・画面だけの別ウィンドウには、右の欄で見えている子チャットも送る（chatPanel の childChatsRelay.ts）
import { useEffect, useState } from "react";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { handSidePanelsOut, ownSidePanelsAgain, panelKey, setPanelOpen, takeSidePanelsBack } from "@/features/panel/ui";
import { holdChatsElsewhere, publishVisibleChildChats } from "@/features/chatPanel/ui";
import { useChatsSettled } from "@/features/chat/ui";
import { receiveMainRequests } from "@/foundation/ui/navigation/mainWindow";
import { popoutKey, popoutPath } from "@/foundation/ui/navigation/popout";
import { onPopoutClosed } from "@/foundation/ui/navigation/popoutDock";
import { href, routeProjectId, type Route } from "@/foundation/ui/navigation/router";
import { onWindowMessage, postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { publishFollow } from "./popoutFollow";

/** 別ウィンドウが開いた回数（開くたびの番号。effect を作り直しても前の番号と重ねない） */
let openedCount = 0;
/** 次の番号（hook の中でモジュールの変数を直に書き換えない。React Compiler が扱えないため） */
const nextOpened = () => ++openedCount;

/**
 * 返すのは、ツールパネルを別ウィンドウへ移しているか（このウィンドウのツールパネルは描かない）。
 * 開くたびの番号（0 = 開いていない）が変わったら、いまの状態を送り直す（「閉じた → 開いた」が続けて届き、まとめて描かれても前と同じ値にならないよう、番号は重ねない）
 */
export function usePopoutHosts(route: Route): { sideHeld: boolean } {
  const [sidebar, setSidebar] = useState(0);
  const [side, setSide] = useState(0);
  // 開いているツールパネルの画面だけの別ウィンドウ（行き先。いまの画面を送るため）
  const [views, setViews] = useState<ReadonlySet<string>>(() => new Set());
  const putView = (key: string, open: boolean) =>
    setViews((prev) => {
      if (prev.has(key) === open) return prev;
      const next = new Set(prev);
      if (open) next.add(key);
      else next.delete(key);
      return next;
    });
  // 戻されたときに開くツールパネルのプロジェクト（知らせを受けたときのいまの画面）
  const latestRoute = useLatest(route);
  useEffect(() => {
    const offs = [
      onWindowMessage("sidebarWindow", (m) => setSidebar(m.open ? nextOpened() : 0)),
      // チャットの別ウィンドウにあるチャットは、チャットのパネルに出し直さない
      onWindowMessage("chatWindowTabs", (m) => holdChatsElsewhere(m.chats)),
      onWindowMessage("viewWindow", (m) => putView(m.key, m.open)),
      onWindowMessage("sideWindow", (m) => {
        if (m.open) handSidePanelsOut(m.holding);
        else ownSidePanelsAgain();
        setSide(m.open ? nextOpened() : 0);
      }),
      onWindowMessage("returnSidePanels", (m) => {
        // 戻されたツールパネルを受け取り（シェルの持ち主をこのウィンドウに）、開くなら開いてから、別ウィンドウに閉じてよいと知らせる
        const projectId = routeProjectId(latestRoute.current);
        void takeSidePanelsBack(m.panels).finally(() => {
          // 「ツールパネルに戻す」はいまのプロジェクトの欄を開き、✕ は閉じたまま戻す（別ウィンドウではいつも開いていたので、どの欄も閉じる）
          for (const [key] of m.panels) setPanelOpen(key, false);
          if (m.open && projectId !== null) setPanelOpen(panelKey("side", projectId), true);
          setSide(0);
          postWindowMessage("docked", { key: popoutKey({ kind: "side" }) });
        });
      }),
    ];
    // 別ウィンドウが閉じた（メインプロセスから。落ちた・画面が知らせられずに閉じたときも）: 移したままにしない。ツールパネルは、戻されずに閉じたなら
    // 状態はなくなっているので、このウィンドウでまた持つ（✕ はメインプロセスが止めて、戻してから閉じる）
    const offClosed = onPopoutClosed((closed) => {
      putView(closed, false);
      if (closed === popoutPath({ kind: "sidebar" })) setSidebar(0);
      else if (closed === popoutPath({ kind: "side" })) {
        ownSidePanelsAgain();
        setSide(0);
      }
    });
    // 先に開いていた別ウィンドウに、このウィンドウが起動した（読み込み直した）ことを知らせる（開いていると知らせ直してもらう）
    postWindowMessage("mainWindowReady", null);
    return () => {
      for (const off of offs) off();
      offClosed?.();
    };
  }, []);
  // 別ウィンドウからの頼みは、チャットの一覧が届いてから受け始める（開いたばかりだと、子チャットを開く頼みなどが相手のチャットを引けずに終わる。
  // 読み込みに失敗しても受ける。設定を開くなど、一覧の要らない頼みまで止めない）。
  // 上の effect が受け手を付けたあとに流れるよう、ここに置く
  const chatsSettled = useChatsSettled();
  // 一度受け始めたら、取り直しの間も受け続ける
  const [receiving, setReceiving] = useState(false);
  if (chatsSettled && !receiving) setReceiving(true);
  useEffect(() => {
    if (receiving) return receiveMainRequests();
  }, [receiving]);
  useEffect(() => {
    if (sidebar > 0) return publishFollow("sidebar");
  }, [sidebar]);
  // ツールパネルの別ウィンドウ・画面だけの別ウィンドウには、右の欄で見えている子チャットだけを送る（タスクの一覧で目立たせる行に使う。
  // パネルを自分で持つウィンドウなので panelFollow は付けない）。ウィンドウが開くたびに番号・行き先が変わり、送り直しで開いた直後の今の値も届く
  useEffect(() => {
    if (side > 0 || views.size > 0) return publishVisibleChildChats();
  }, [side, views]);
  useEffect(() => {
    if (sidebar > 0 || side > 0 || views.size > 0) postWindowMessage("mainRoute", { hash: href(route) });
  }, [sidebar, side, views, route]);
  return { sideHeld: side > 0 };
}
