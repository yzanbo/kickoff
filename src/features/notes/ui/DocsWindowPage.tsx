import { useEffect, useState } from "react";
import { useDeclareWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { Panel, usePanel, type PanelFrame } from "@/features/panel/ui";
import { docsScope, startDocsWindow } from "./docsWindow";

/** 欄はウィンドウそのものなので、閉じる・幅を変えるなどの道具を出さない（ノートの画面の右と同じ） */
const FIXED_FRAME: PanelFrame = { fixed: true };

/** 資料のウィンドウの中身（ノートの画面の右と同じタブの欄。頼みを受け始めてから描く） */
export function DocsWindowPage({ route }: { route: { projectId: number } }) {
  const { projectId } = route;
  // このウィンドウの ⌘K は、このプロジェクトのものを探す（作業場所はツールパネルのもの）
  useDeclareWindowPlace({ projectId });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const stop = startDocsWindow(projectId);
    setReady(true);
    return stop;
  }, [projectId]);
  if (!ready) return <div className="popout-body page muted">読み込み中…</div>;
  return (
    <div className="popout-body">
      <DocsPanel projectId={projectId} />
    </div>
  );
}

function DocsPanel({ projectId }: { projectId: number }) {
  const panel = usePanel("notes", docsScope(projectId));
  // 開いたばかりで頼みがまだ届いていない間は、ノートの画面向けの空の案内（左の一覧から開く）を出さない
  if (panel.tabs.length === 0) return <div className="page muted">読み込み中…</div>;
  return <Panel panel={panel} frame={FIXED_FRAME} />;
}
