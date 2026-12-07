import { Ellipsis, ExternalLink, Eye, FolderOpen, Pencil, StickyNote } from "lucide-react";
import { canOpenExternal, canQuickLook } from "@/foundation/ui/external/native";
import { useOverflowLevel } from "@/foundation/ui/hooks/useOverflowCompact";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { AddToChat } from "@/foundation/ui/kit/icons";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { cx } from "@/foundation/ui/lib/cx";
import { noteViewOptions, type NoteViewKind } from "./NoteHeadTools";
import { openInApp, quickLook, reveal } from "./viewers/NoteOutsideButtons";

/** 見出しが 1 行に入らないときの詰め方（段の順。段は重ねて付ける。CSS の .note-head の fit-… と同じ順） */
const FIT_STEPS = ["fit-more", "fit-all"] as const;

/** 詰めても残す題名の幅（px。題名は省略して縮むので、まるごとの幅でなくこの幅で数える） */
const TITLE_MIN = 80;

/** 中身の幅に足すゆとり（px。useOverflowCompact の既定と同じ） */
const SLACK = 16;

/** 見出しが 1 行に入る幅（px）: 題名は TITLE_MIN で数え、ほかの中身の幅・間・余白と足す（題名は余った幅まで伸びているので、伸びた幅は数えない） */
function neededWidth(el: HTMLElement): number {
  const style = getComputedStyle(el);
  const gap = parseFloat(style.columnGap) || 0;
  const kids = [...el.children].filter((kid) => kid.getClientRects().length > 0);
  let width = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + gap * Math.max(0, kids.length - 1);
  for (const kid of kids) width += kid.classList.contains("note-head-title") ? TITLE_MIN : Math.max(kid.scrollWidth, kid.getBoundingClientRect().width);
  return width + SLACK;
}

/**
 * 開いたノート・ファイルの見出しを、幅に合わせて段ごとに詰める（useOverflowLevel。実際に入るかを測り、決め打ちの幅では切り替えない）:
 * Finder で表示などの外へ開く操作を「…」のメニューへ（moveOutside）→ 表示の切り替え・図の編集・チャットに追加も「…」へ（moveAll）。
 * contentKey は見出しの中身（出すボタン・保存の様子の文）が変わったら変わる値（ふつうの表示の幅が変わるので測り直す）
 */
export function useNoteHeadFit(contentKey: string) {
  const fit = useOverflowLevel<HTMLElement>(FIT_STEPS.length, contentKey, { measure: neededWidth });
  return { ref: fit.ref, className: cx(...FIT_STEPS.map((step, i) => fit.level > i && step)), moveOutside: fit.level >= 1, moveAll: fit.level >= 2 };
}

interface Props {
  /** 外へ開く操作（ファイルの絶対パス。quickLook なら「クイックルックで見る」も）を入れるか（null なら入れない） */
  outside: { file: string; quickLook: boolean } | null;
  /** 「ツールパネルのノートで開く」（なければ入れない） */
  onOpenInToolPanel?: () => void;
  /** moveAll のときだけ入れるもの: 表示の切り替え・draw.io の図の「図を編集」・開いたチャットに追加（なければ入れない） */
  view?: { kind: NoteViewKind; value: "preview" | "edit"; onChange: (next: "preview" | "edit") => void } | null;
  drawioEdit?: { editing: boolean; set: (editing: boolean) => void } | null;
  addToChat?: { label: string; title: string; run: () => void } | null;
  moveAll: boolean;
}

/**
 * 狭くて見出しに入らない操作の「…」のメニュー（useNoteHeadFit が詰めた段で出す）。見出しのボタンと同じ名前・同じ操作にする。
 * 入れる項目がなければ何も出さない
 */
export function NoteHeadMore({ outside, onOpenInToolPanel, view, drawioEdit, addToChat, moveAll }: Props) {
  const menu = useContextMenu({ align: "end" });
  // 外へ開く操作は Mac のアプリのときだけ（ブラウザで開いた画面では開けない）
  const external = canOpenExternal() ? outside : null;
  const primary = moveAll && Boolean(view || drawioEdit || addToChat);
  if (!primary && !external && !onOpenInToolPanel) return null;
  return (
    <>
      <IconButton icon={Ellipsis} className="note-head-more" label="ほかの操作" aria-haspopup="menu" aria-expanded={menu.isOpen} onClick={(e) => menu.toggle(e)} />
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="ノートの操作" ignore=".note-head-more" onClose={menu.close}>
          {moveAll &&
            view &&
            noteViewOptions(view.kind).map(({ value, label, name, icon: Icon }) => (
              <MenuItem key={value} checked={view.value === value} radio title={label} onSelect={() => view.onChange(value)}>
                <Icon size={14} aria-hidden /> {name}
              </MenuItem>
            ))}
          {moveAll && drawioEdit && (
            <MenuItem checked={drawioEdit.editing} onSelect={() => drawioEdit.set(!drawioEdit.editing)}>
              <Pencil size={14} aria-hidden /> 図を編集
            </MenuItem>
          )}
          {moveAll && addToChat && (
            <MenuItem title={addToChat.title} onSelect={addToChat.run}>
              <AddToChat size={14} aria-hidden /> {addToChat.label}
            </MenuItem>
          )}
          {primary && (external || onOpenInToolPanel) && <div className="menu-separator" role="separator" />}
          {external?.quickLook && canQuickLook() && (
            <MenuItem onSelect={() => quickLook(external.file)}>
              <Eye size={14} aria-hidden /> クイックルックで見る
            </MenuItem>
          )}
          {external && (
            <>
              <MenuItem onSelect={() => reveal(external.file)}>
                <FolderOpen size={14} aria-hidden /> Finder で表示
              </MenuItem>
              <MenuItem onSelect={() => openInApp(external.file)}>
                <ExternalLink size={14} aria-hidden /> 既定のアプリで開く
              </MenuItem>
            </>
          )}
          {onOpenInToolPanel && (
            <MenuItem onSelect={onOpenInToolPanel}>
              <StickyNote size={14} aria-hidden /> ツールパネルのノートで開く
            </MenuItem>
          )}
        </PopupMenu>
      )}
    </>
  );
}
