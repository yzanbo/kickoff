import { MessageCircle, Plus } from "lucide-react";
import { isCommonProject } from "@shared/projects/kinds";
import { Fragment, useEffect, useRef, type MouseEvent } from "react";
import type { Project } from "@shared/projects/types";
import { cx } from "@/foundation/ui/lib/cx";
import { useProjectChatDrops } from "./projectChatDrop";
import { useCommandKeyList } from "@/foundation/ui/commands";
import { ProjectIcon, projectTone, type ProjectDrag } from "@/features/projects/ui";
import type { CornerCounts } from "@shared/chat/stateCounts";
import { StateCornerCounts, cornerCountsSummary, targetMarkClass } from "@/features/chatList/ui";

/**
 * 横スライドの下の行の、プロジェクトの丸の列（押すとそのプロジェクトへ・ドラッグで並べ替え・ほかのプロジェクトのチャットを落とすと確かめて移す・右クリックでメニュー）。
 * 丸の角に状態ごとの件数を出す（左上 = 作業中（青）・右上 = 回答待ち（オレンジ）・左下 = 未読（緑）。Dock の隅と同じ）。選んでいるプロジェクトの丸は、スクロールして見えるところに出す。
 * 先頭の共通の丸は灰色に吹き出しの印で、並べ替えはできず、いつも先頭（ほかの丸を前に落とせない。チャットを落とすと共通へ移す）
 */
export function WorkspaceDots({
  projects,
  breaks,
  index,
  countsOf,
  isArchived,
  drag,
  axis,
  onGo,
  onMenu,
  onNewProject,
}: {
  projects: Project[];
  /** 手前に区切りの線を引く丸と、線の後ろのまとまりの名前（navSectionsModel の dotBreaks） */
  breaks: ReadonlyMap<number, string | null>;
  /** 選んでいるプロジェクトの位置 */
  index: number;
  /** プロジェクトごとの、隅に出す作業中・回答待ち・未読のチャット数（cornerCounts） */
  countsOf: (id: number) => CornerCounts;
  /** しまった（アーカイブした）プロジェクトか（薄く出す） */
  isArchived: (id: number) => boolean;
  /** ドラッグでの並べ替え（しまったもの・共通は並べ替えない） */
  drag: ProjectDrag;
  /** 丸の並ぶ向き（横スライドは x・縦スライドは y。入る位置の線の向き） */
  axis: "x" | "y";
  onGo: (index: number) => void;
  /** 右クリック（プロジェクトのメニューを開く） */
  onMenu: (e: MouseEvent, project: Project) => void;
  onNewProject: () => void;
}) {
  const dotsRef = useRef<HTMLDivElement>(null);
  // n 番目のプロジェクトへ移るキー（⌃1〜⌃9）
  const dotKeys = useCommandKeyList("sidebar.projectN");
  // ほかのプロジェクトのチャットを丸へ落とすと、確かめてからそのプロジェクトへ移す（並べ替えのドラッグとは種類で分かれる。チャットはサイドバーの受け手が受ける）
  const chatDrop = useProjectChatDrops((id) => projects.find((p) => p.id === id));
  useEffect(() => {
    dotsRef.current?.querySelector(".workspace-dot.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [index]);
  // 右の並べ方の切り替えを除いた幅で、真ん中に並べる。入りきらなければ横にスクロール（マウスのホイールでも横に動く）
  return (
    <div
      ref={dotsRef}
      className="workspace-dots"
      role="tablist"
      aria-label="プロジェクトの切り替え"
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
      }}
    >
      {projects.map((p, i) => {
        const counts = countsOf(p.id);
        const common = isCommonProject(p);
        const tone = projectTone(p);
        const draggable = !isArchived(p.id) && !common;
        const summary = cornerCountsSummary(counts);
        // グループの境（グループがなければ固定の後ろ）の線。指を置くと、線の後ろのまとまりの名前が出る
        const divider = breaks.get(p.id);
        const hints = common ? "チャットを落とすと共通へ移す・右クリックでメニュー" : `${draggable ? "ドラッグで並べ替え・" : ""}チャットを落とすとこのプロジェクトへ移す・右クリックで固定・アーカイブ`;
        return (
          <Fragment key={p.id}>
          {divider !== undefined && <span className="workspace-dots-divider" role="separator" aria-label={divider ?? undefined} title={divider ?? undefined} />}
          <button
            role="tab"
            aria-selected={i === index}
            className={cx("workspace-dot", i === index && "active", p.pinned && "pinned", common && "common", tone.className, isArchived(p.id) && "archived", targetMarkClass(chatDrop.markOf(p.id), { ok: "chat-drop-over", blocked: "chat-drop-blocked" }))}
            style={tone.style}
            title={`${p.name}${summary ? `（${summary}）` : ""}${p.pinned ? "（固定）" : ""}${isArchived(p.id) ? "（アーカイブ済み）" : ""}${dotKeys[i] ? `（${dotKeys[i]}）` : ""}（${hints}）`}
            onClick={() => onGo(i)}
            onContextMenu={(e) => onMenu(e, p)}
            draggable={draggable}
            {...drag.handle(p.id)}
            {...drag.projectProps(p.id, axis)}
            {...chatDrop.propsFor(p.id)}
          >
            {common ? <MessageCircle size={14} aria-hidden /> : <ProjectIcon project={p} />}
            {/* 状態ごとの件数（色はカンバンの列と同じ）: 左上 = 作業中、右上 = 回答待ち、左下 = 未読 */}
            <StateCornerCounts counts={counts} />
          </button>
          </Fragment>
        );
      })}
      <button className="workspace-dot add" title="新しいプロジェクト" aria-label="新しいプロジェクト" onClick={onNewProject}>
        <Plus size={14} />
      </button>
    </div>
  );
}
