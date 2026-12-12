import { lazy, Suspense, useEffect } from "react";
import { type PopoutRoute } from "@/foundation/ui/navigation/popout";
import { closeSelf } from "@/foundation/ui/navigation/popoutDock";
import { useServerEvent } from "@/foundation/ui/api/events";
import { onCloseRequested } from "@/foundation/ui/lib/desktopApp";
import { open } from "@/foundation/ui/navigation/open";
import { useDeclareWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { terminalTitle } from "@/features/panel/ui";
import { useShownHere } from "@/features/palette/ui";
import { confirmStopShell } from "./confirmStop";
import { terminalRecentRef } from "./terminalPaletteModel";

const TerminalPane = lazy(() => import("./TerminalPane"));

type TerminalRoute = Extract<PopoutRoute, { kind: "terminal" }>;

/** パネルのターミナルのタブの別ウィンドウ（同じシェルにつなぎ直す。持ち主はこのウィンドウになり、閉じるとシェルも止まる） */
export function PopoutTerminal({ route }: { route: TerminalRoute }) {
  // このウィンドウの ⌘K は、このターミナルのプロジェクトのものを探す（作業場所はツールパネルのもの）
  useDeclareWindowPlace({ projectId: route.projectId });
  // コアがこのシェルを止めた（ワークツリーを消した）ら、タブと同じくこのウィンドウも閉じる
  useServerEvent("terminals_stopped", ({ keys }) => {
    if (keys.includes(route.key)) closeSelf();
  });
  // ✕・⌘W はメインプロセスが止めて知らせる。動いているコマンドがあれば、タブの × と同じに聞いてから閉じる
  const title = terminalTitle(route);
  useEffect(() => onCloseRequested(() => void confirmStopShell(route.key, title).then((ok) => ok && closeSelf())), [route.key, title]);
  // このウィンドウで見ているターミナル（このウィンドウの ⌘K の最近開いたものに、いま見ているものとして出さない）
  useShownHere(terminalRecentRef(route.projectId, route.key));
  return (
    <div className="popout-body">
      <Suspense fallback={<div className="page muted">読み込み中…</div>}>
        <TerminalPane
          termKey={route.key}
          cwd={route.cwd}
          command={route.command}
          env={route.env}
          meta={{ projectId: route.projectId, title }}
          visible
          focused
          // ⌘ を押しながら押した URL は、そのプロジェクトのツールパネルのブラウザのタブで開く（メインのウィンドウに頼む）
          onOpenUrl={(url) => open({ kind: "browser", projectId: route.projectId, url }, { surface: "side" })}
          projectId={route.projectId}
        />
      </Suspense>
    </div>
  );
}
