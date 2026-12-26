import { EyeOff, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { FOLD_ROW, FoldHead } from "@/foundation/ui/kit/FoldHead";
import { clearPicksOnKey } from "@/foundation/ui/kit/list/itemKeyActions";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { canOpenExternal } from "@/foundation/ui/external/native";
import { MissingFolderNotice } from "@/features/notes/ui/MissingFolderNotice";
import { NoteFoundList } from "./NoteFoundList";
import { NoteListMenu } from "./NoteListMenu";
import { NotePlanDialog } from "./NotePlanDialog";
import { NoteSectionTools } from "./NoteSectionTools";
import { NoteTrashDialog } from "./NoteTrashDialog";
import { NoteTree } from "./NoteTree";
import { toggleHiddenFiles } from "./hiddenFiles";
import { AI_HIDDEN_NOTES_LABEL, showAiHiddenHelp, showAiHiddenUnavailable } from "@/features/notes/ui/aiHiddenNotes";
import { notesKeys } from "@/features/notes/ui/keys";
import { noteListDropProps, useSpringOpenHead } from "./noteDrag";
import type { NoteSectionFold } from "./noteSectionFold";
import { useNoteSection, type NoteSectionProps } from "./useNoteSection";
import { noteAddonImpl } from "@/features/notes/ui/noteAddons";

/**
 * ノートの欄 1 つ（見出し = 名前・開閉・作る操作と、1 つのプロジェクトのノートのフォルダの木）。持ち主（共通のノート・プロジェクト）ごとにふつうのノートの欄が見出しになり、
 * その中の先頭（children）に、同じ持ち主の「AI に見せないノート」の欄を行の形（asRow）で置く。ノートのタブ・ツールパネルのノートでは共通のノートといまのプロジェクトの 2 つ、
 * 全ノートの画面ではプロジェクトの数だけ並べる（どの画面かは持たず、開く先・選んでいる欄・行き先の欄を受け取る）。
 * 行を押すとノートを開き、⌘ / Shift ＋クリックでいくつも選べ（まとめてドラッグ・右クリック）、ダブルクリックで名前を変える。
 * 見出し・空いている所へ落とすと欄の根へ、フォルダの行へ落とすとその中へ動かす（ほかの欄から運んできたら、ノートのチャットごと移す。Finder のファイル・フォルダは入れる）
 */
export function NoteSection(props: NoteSectionProps & { children?: ReactNode }) {
  const { projectId, title, icon, query, onActivate, moveTargets } = props;
  // AI に見せないノートは AI に関わる操作（AI でフォルダを整理）を出さず、見出しに説明の「？」を出す
  const s = useNoteSection(props);
  const { list, multi, menu, tree, found } = s;
  const drop = noteListDropProps({ section: s.section, onDropInto: s.dropInto, onDropTarget: s.setDropTarget, onImport: s.importFiles });
  // 閉じた行にドラッグを重ねて待つと開く（行の形のときだけ。説明は作る・入れる前の確かめに任せ、ここでは出さない）
  const spring = useSpringOpenHead(s.section, s.fold.open, () => s.fold.set(true));
  const { SectionTool } = noteAddonImpl();
  return (
    <section
      className={cx("note-section", s.asRow && "note-section-row", s.dropTarget === "" && "drop-target")}
      aria-label={title}
      // 押した・ピントが入った欄を、選んでいる欄にする（ほかの欄で選んだ行は外れる）
      onPointerDownCapture={onActivate}
      onFocusCapture={onActivate}
      // 空いている所・見出しの右クリックは、選んでいる行を外す（メニューの「新しいノート」などは欄の根に作る）
      // 行の形の欄は持ち主の欄の中にあるので、右クリック・クリックを持ち主の欄へ伝えない（持ち主のメニューが重ねて開かないように）
      onContextMenu={(e) => {
        if (s.asRow) e.stopPropagation();
        s.clearPicks();
        menu.open(e, { node: null, many: null });
      }}
      // 行・探す欄・ボタンの外（欄の下の空いている所など）を押したら、選んでいる行を外す（そのまま作ると、欄の根に作る）
      onClick={(e) => {
        if (s.asRow) e.stopPropagation();
        if (e.target instanceof Element && e.target.closest(".tree-row, button, input")) return;
        s.clearPicks();
      }}
      // 選ぶのをやめるキー（既定 Esc）で、⌘ / Shift ＋クリックで選んだものを外す
      onKeyDown={(e) => clearPicksOnKey(e, notesKeys.clearSelection, multi)}
      {...drop}
      // 中の行の形の欄へ移ったら、この欄の落とす先の印を外す（中の欄が自分の印を付け、ドラッグの知らせをこの欄へ伝えないため）
      onDragLeave={(e) => {
        const to = e.relatedTarget instanceof Element ? e.relatedTarget.closest(".note-section") : null;
        if (to && to !== e.currentTarget && e.currentTarget.contains(to)) s.setDropTarget(null);
        else drop.onDragLeave?.(e);
      }}
    >
      <FoldHead
        look={FOLD_ROW}
        className={cx("note-section-head", s.hidden && "note-section-hidden", s.asRow && "note-hidden-row", s.asRow && props.active && "picked")}
        open={s.fold.open}
        onToggle={s.toggleFold}
        icon={icon}
        label={title}
        // AI に見せないノートは乗せると操作が出て名前が切れるので、名前の全文も添える（一覧が届くまでは場所は空）
        title={s.hidden ? [title, s.dir].filter(Boolean).join("\n") : s.dir}
        {...(s.asRow ? spring : {})}
        actions={
          <>
            {/* 登録先（会議の録音）の操作。この欄に録る */}
            <SectionTool projectId={projectId} area={props.area} title={title} />
            <NoteSectionTools
              title={title}
              hasNotes={s.hasNotes}
              folds={{
                hasFolders: s.dirs.length > 0,
                anyOpen: s.dirs.some((d) => s.folders.open.has(d)),
                // 開いているものがあればすべて閉じ（もうないフォルダの覚えも外す）、すべて閉じていればすべて開く
                toggle: () => (s.dirs.some((d) => s.folders.open.has(d)) ? s.folders.closeAll() : s.folders.expand(s.dirs)),
              }}
              hiddenFiles={{ shown: s.showHidden, toggle: toggleHiddenFiles }}
              onCreate={(kind) => s.createNote(null, kind)}
              onCreateFolder={() => s.createFolder(null)}
              onPlan={s.hidden ? null : () => s.setPlanning(true)}
              onHelp={s.hidden ? () => void showAiHiddenHelp() : null}
              onReveal={canOpenExternal() && list.data?.exists ? () => void s.reveal("") : null}
              onOpenTrash={props.showTrash ? () => s.setTrashOpen(true) : null}
            />
            {/* 行の件数（探している間は当てはまる数）。一覧が届くまでは出さない（0 と見分ける） */}
            {s.count !== null && (
              <span className="tag note-hidden-count" aria-label={`${s.count} 件`}>
                {s.count}
              </span>
            )}
          </>
        }
      />
      <MissingFolderNotice projectId={projectId} area={s.section.area} list={list.data} />
      <Collapse open={s.fold.open}>
        {props.children}
        <ErrorText message={list.error} />
        {!list.data ? (
          !list.error && <p className="muted small changes-empty">読み込み中…</p>
        ) : found ? (
          found.length === 0 ? (
            <p className="muted small changes-empty">「{query.trim()}」に合うノートはありません。</p>
          ) : (
            <NoteFoundList area={s.section.area} found={found} isSelected={s.isSelected} onRowClick={(path, e) => s.rowClick(path, false, e)} onMenu={s.rowMenu} />
          )
        ) : tree.length === 0 ? (
          <p className="muted small changes-empty">{props.emptyHint}</p>
        ) : (
          <NoteTree
            section={s.section}
            nodes={tree}
            open={s.folders.open}
            onToggle={s.folders.toggle}
            isSelected={s.isSelected}
            onRowClick={(node, e) => s.rowClick(node.path, node.dir, e)}
            onMenu={s.rowMenu}
            onExpand={(path) => s.folders.expand([path])}
            onDropInto={s.dropInto}
            onImport={s.importFiles}
            dragPaths={s.dragPaths}
            fixedOf={s.fixedOf}
            dropTarget={s.dropTarget}
            onDropTarget={s.setDropTarget}
            renaming={s.renaming}
            badgeOf={s.badgeOf}
            marks={s.marks}
            onStartRename={(node) => s.startRename(node.path)}
            onRename={(node, name) => void s.rename(node, name)}
            onRenameEnd={s.endRename}
          />
        )}
        {list.data?.truncated && <p className="muted small changes-empty">ノートが多いため、途中までを表示しています。</p>}
      </Collapse>
      {menu.menu && (
        <NoteListMenu
          at={menu.menu.at}
          target={menu.menu.value}
          fixedOf={s.fixedOf}
          dir={s.dir}
          onClose={menu.close}
          onCreate={(node, kind) => (kind === "folder" ? s.createFolder(node) : s.createNote(node, kind))}
          onRename={s.startRename}
          onReveal={canOpenExternal() ? (path) => void s.reveal(path) : null}
          onOpenInNewTabs={(paths) => void s.openInNewTabs(paths)}
          onTrash={(nodes) => {
            multi.clear();
            void s.actions.trashMany(nodes);
          }}
          moveTargets={moveTargets}
          onMoveTo={s.moveTo}
          help={s.hidden ? { label: `${title}とは`, onSelect: () => void showAiHiddenHelp() } : null}
        />
      )}
      {s.trashOpen && <NoteTrashDialog projectId={projectId} dir={s.dir} title={title} onClose={() => s.setTrashOpen(false)} />}
      {s.planning && <NotePlanDialog projectId={projectId} onApply={s.actions.moveMany} onClose={() => s.setPlanning(false)} />}
    </section>
  );
}

/**
 * AI に見せないノートを使えないとき（フォルダが作業フォルダ・ノートのフォルダと重なった）の、持ち主の見出しの中の先頭の行。
 * いつもの場所に薄く残して ⚠ を添え（中のノートが消えたと驚かないように）、開けない代わりに押すと理由の文を出す
 */
export function NoteHiddenUnavailableRow({ message }: { message: string }) {
  return (
    <button type="button" className="custom-group-head ungrouped note-section-head note-hidden-row unavailable" onClick={() => void showAiHiddenUnavailable(message)}>
      <span className="fold-toggle" aria-hidden />
      <EyeOff size={12} className="custom-group-icon" aria-hidden />
      <span className="custom-group-name ungrouped-name">{AI_HIDDEN_NOTES_LABEL}</span>
      <TriangleAlert size={13} className="note-hidden-warn" aria-label="使えません（押すと理由）" />
    </button>
  );
}

/** 欄を使えないとき（共通のノートのフォルダが重なったなど）の欄: 見出しと理由の文だけ（操作は出さない） */
export function NoteSectionNotice({ title, icon, fold, message }: { title: string; icon: LucideIcon; fold: NoteSectionFold; message: string }) {
  const { open, toggle } = useFold(fold.place, fold.key, { defaultOpen: fold.defaultOpen });
  return (
    <section className="note-section" aria-label={title}>
      <FoldHead look={FOLD_ROW} className="note-section-head" open={open} onToggle={toggle} icon={icon} label={title} />
      <Collapse open={open}>
        <p className="muted small changes-empty">{message}</p>
      </Collapse>
    </section>
  );
}
