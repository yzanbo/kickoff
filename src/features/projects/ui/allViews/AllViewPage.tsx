import "./AllViewPage.css";
import type { ReactNode } from "react";
import { ArrowLeft, type LucideIcon } from "lucide-react";
import { UnsavedSurfaceContext } from "@/foundation/ui/document/unsaved";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { cx } from "@/foundation/ui/lib/cx";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { FOLD_ROW, FoldHead } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { ListDetail } from "@/foundation/ui/kit/layout/ListDetail";
import type { ListDetailState } from "@/foundation/ui/kit/layout/useListDetail";
import { ListHideButton } from "@/foundation/ui/kit/ListRail";
import { refreshScopeProps } from "@/foundation/ui/kit/refreshKey";
import { HoistableHeader } from "@/foundation/ui/shell/WindowHeaderContent";
import { ProjectMark } from "@/features/projects/ui/ProjectMark";
import { useAllView } from "./allViews";
import type { AllViewSectionBase } from "./allViewModel";

/**
 * 「全」の画面の枠: 見出し（表の呼び名とアイコン。プロジェクトの画面と同じ見出しの行）と、その下を縦いっぱいに使う中身。
 * 書きかけを持つ画面（unsavedSurface）は、中の部品にその置き場所の名前を配る（離れる前に allViewLeave が聞く）
 */
export function AllViewPage({ tools, children }: { tools?: ReactNode; children: ReactNode }) {
  const view = useAllView();
  const Icon = view.icon;
  const body = <div className="all-view-body">{children}</div>;
  return (
    // ⌘R で取り直すボタンを探す範囲（kit/refreshKey）
    <div className="page page-wide page-board" {...refreshScopeProps}>
      <HoistableHeader className="page-header project-header">
        <div className="project-title-row">
          <h1 className="all-view-title">
            <Icon size={16} aria-hidden /> {view.label}
          </h1>
          {tools}
        </div>
      </HoistableHeader>
      {view.unsavedSurface ? <UnsavedSurfaceContext value={view.unsavedSurface}>{body}</UnsavedSurfaceContext> : body}
    </div>
  );
}

/**
 * 左に欄の並び・右に選んだものの中身の 2 欄（道具の画面と同じ枠）。欄の並びのいちばん上に、何の並びかの文と隠すボタン、
 * その下に欄の並び全体の知らせ（読めなかった理由など）、欄だけを流す。empty なら欄の下に「プロジェクトがありません。」
 */
export function AllViewSplit({ layout, caption, notice, empty, detail, children }: { layout: ListDetailState; caption: ReactNode; notice?: ReactNode; empty: boolean; detail: ReactNode; children: ReactNode }) {
  return (
    <ListDetail
      state={layout}
      className="all-view-frame"
      listLabel="欄の並びを表示"
      list={
        <>
          <div className="all-view-list-head small">
            <span className="muted">{caption}</span>
            <span className="spacer" />
            {!layout.narrow && <ListHideButton size={13} label="欄の並びを隠す" onHide={layout.hide} />}
          </div>
          {notice}
          <div className="all-view-sections">
            {children}
            {empty && <AllViewNote>プロジェクトがありません。</AllViewNote>}
          </div>
        </>
      }
      detail={detail}
    />
  );
}

/** 欄の中の文（読み込み中・空など。見出しの矢印の右からそろえる） */
export function AllViewNote({ children }: { children: ReactNode }) {
  return <p className="muted small all-view-note">{children}</p>;
}

/** 欄の中・欄の並びの上に出す、読めなかった理由（文がなければ何も出さない。onRetry を渡せばやり直すボタンも） */
export function AllViewError({ message, onRetry }: { message: string | null | undefined; onRetry?: () => void }) {
  return <ErrorText className="all-view-note" message={message ?? undefined} onRetry={onRetry} />;
}

/** 欄の見出しのプロジェクト（印と名前。長い名前は切る。共通は灰色の印） */
export function AllViewOwner({ project }: { project: { id: number; name: string } }) {
  return (
    <span className="all-view-owner">
      <ProjectMark project={project} /> <span className="all-view-owner-name">{project.name}</span>
    </span>
  );
}

/**
 * 欄 1 つ（見出し = 名前と開閉と右の添え物。開閉は画面ごとの place の中に覚える）。中身は開いている間だけ描く
 * = 閉じた欄は読みに行かない（プロジェクトの数だけ並ぶため）。owner（持ち主のプロジェクトの ID）を渡せば見出しはその印と名前、
 * label を渡せばその中身、どちらも省けば名前だけ
 */
export function AllViewSection({
  place,
  section,
  icon,
  owner,
  label,
  actions,
  className,
  children,
}: {
  place: string;
  section: AllViewSectionBase;
  icon?: LucideIcon;
  owner?: number;
  label?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const fold = useFold(place, section.foldKey, { defaultOpen: section.defaultOpen });
  const head = label ?? (owner === undefined ? section.title : <AllViewOwner project={{ id: owner, name: section.title }} />);
  return (
    <section className={cx("all-view-section", className)} aria-label={section.title}>
      <FoldHead look={FOLD_ROW} className="all-view-section-head" open={fold.open} onToggle={fold.toggle} icon={icon} label={head} actions={actions} />
      <Collapse open={fold.open}>{children}</Collapse>
    </section>
  );
}

/** 右の中身の枠: 上に持ち主のプロジェクト（狭い所では一覧へ戻るボタンも）と右の添え物、その下を中身が埋める */
export function AllViewDetail({ owner, onBack, tools, children }: { owner: { id: number; name: string }; onBack?: () => void; tools?: ReactNode; children: ReactNode }) {
  return (
    <div className="all-view-detail">
      <header className="all-view-detail-head bar">
        {onBack && <IconButton icon={ArrowLeft} label="一覧へ戻る" onClick={onBack} />}
        <AllViewOwner project={owner} />
        {tools && (
          <>
            <span className="spacer" />
            {tools}
          </>
        )}
      </header>
      {children}
    </div>
  );
}
