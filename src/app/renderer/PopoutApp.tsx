import "./PopoutApp.css";
import { useLayoutEffect, useRef, type ComponentType } from "react";
import { bootMark } from "@/foundation/ui/lib/bootMarks";
import { useServerConnection } from "@/foundation/ui/api/serverConnection";
import { refreshScopeProps } from "@/foundation/ui/kit/refreshKey";
import { usePageFind } from "@/foundation/ui/kit/usePageFind";
import { openEditorFind } from "@/foundation/ui/code/editorFind";
import { PopoutDockButton } from "@/foundation/ui/navigation/PopoutDockButton";
import { popoutKindOf, type PopoutKind, type PopoutRoute } from "@/foundation/ui/navigation/popout";
import { usePopoutForwarding } from "@/foundation/ui/navigation/popoutNavigation";
import { AppHosts, AppShell } from "@/foundation/ui/shell/AppShell";

/**
 * 別ウィンドウ（ファイル・変更・サブエージェント・子チャット・ノート・ツールパネル・画面だけの別ウィンドウ・左のサイドバーなど）の画面。メインのウィンドウの App は使わない
 * （サイドバー・通知・ステータスバーなどを 2 つ動かさないため）。殻（AppShell）は別ウィンドウにも置くと決めた物（appHosts の windows）だけを置く。
 * 表示の設定は localStorage をメインのウィンドウと共有し、書き換えは storage の知らせでそろう（lib/storage）。
 * ⌘F は、ウィンドウの中を探す（ファイル・ノートはエディタの検索、ほかは右上の検索の欄。子チャットはチャットの中の検索が先に受け取る）
 */
export function PopoutApp({ route }: { route: PopoutRoute }) {
  // 種類の項目（名前・中身・別ウィンドウの見出しを描くか・⌘F。持ち主の機能が popoutKinds に登録する）
  const kind = popoutKindOf(route.kind) as PopoutKind | undefined;
  const Page = kind?.Page as ComponentType<{ route: PopoutRoute }> | undefined;
  const BarLabel = kind?.BarLabel as ComponentType<{ route: PopoutRoute }> | undefined;
  const BarTools = kind?.BarTools as ComponentType<{ route: PopoutRoute }> | undefined;
  // 最初の描き終わり（起動の時刻の記録。app/bootMarks.ts）
  useLayoutEffect(() => bootMark("firstCommit"), []);
  useServerConnection();
  // 中で画面を移る操作（リンク・サイドバーの行）は、メインのウィンドウで開く（設定などのダイアログは openAppDialog がメインへ送る。⌘K・⇧⌘A・全文検索はこのウィンドウの上）
  usePopoutForwarding(route);
  const rootRef = useRef<HTMLDivElement>(null);
  const find = usePageFind(rootRef, { native: openEditorFind, placeholder: "このウィンドウを検索", className: "page-find", enabled: kind?.find !== false });
  return (
    // URL は別ウィンドウの行き先なので、画面の URL として購読しない（useHashRoute は見ている画面を shell:last-route に覚えるので、
    // 別ウィンドウを開くたびに「最後に見ていた画面」が全プロジェクトに上書きされる）。useRoute() は初めの値（全プロジェクト）
    <>
        {/* 外部リンクは確かめてから開く。別ウィンドウには Kickoff のブラウザのタブの置き場がないので、開き先は既定のブラウザ。
            ショートカットは、機能が commands に入れたもののうち別ウィンドウでも効くもの（⌘F = page.find・⌘⇧S = document.saveAll など） */}
        <AppShell window="popout" projectId={undefined}>
        {/* ウィンドウ全体を ⌘R で取り直すボタンを探す範囲にする（中のタブのページは、そのページが範囲。kit/refreshKey） */}
        <div ref={rootRef} className="popout" {...refreshScopeProps}>
          {find}
          {kind?.bar !== false && (
            // 別ウィンドウの見出し（子チャットは系譜の行に同じボタンを置く）
            <div className="popout-bar">
              <span className="popout-bar-label">{BarLabel ? <BarLabel route={route} /> : kind?.label}</span>
              <span className="spacer" />
              {BarTools && <BarTools route={route} />}
              <PopoutDockButton route={route} />
            </div>
          )}
          {Page && <Page route={route} />}
        </div>
        {/* 根に置く部品と、このウィンドウの上に開くダイアログ（⌘K・⇧⌘A・全文検索。メインのウィンドウと同じく殻の中） */}
        <AppHosts window="popout" />
        </AppShell>
    </>
  );
}
