import type { Placement } from "@/foundation/ui/lib/floating";
import { itemKeys } from "@/foundation/ui/kit/keys";
import type { TreeNode } from "@/foundation/ui/kit/list/treeModel";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { MenuSub } from "@/foundation/ui/kit/MenuFlyout";
import type { NoteArea } from "@shared/notes/areas";
import { NOTE_ITEM_LABELS } from "@shared/notes/itemLabels";
import type { NewNoteKind } from "@shared/notes/kinds";
import { newNoteCommand } from "@/features/notes/ui/newNote";
import { noteMenuPlan, type FixedReasonOf, type NoteMenuTarget } from "./noteRowModel";

/** 右クリックの「〜へ移す」の行き先の欄（ドラッグできない場面のため。動かす先は欄の根） */
export interface NoteMoveTarget {
  projectId: number;
  area: NoteArea;
  /** 欄の名前（行き先が多くて「ほかの欄へ移す」の横に並べるときの文） */
  name: string;
  /** メニューにそのまま並べるときの文（「共通のノートへ移す」など） */
  label: string;
  /** 押せない形で出す（AI に見せないノートが使えない間。いつもの項目が消えないように） */
  disabled?: boolean;
}

/** 行き先がこれより多ければ、「ほかの欄へ移す」の横に開く子のメニューにまとめる（全ノートの画面ではプロジェクトの数だけ並ぶため） */
const FLAT_MOVE_TARGETS = 2;

interface Props {
  at: Placement;
  target: NoteMenuTarget;
  /** 守るフォルダの理由（名前の変更・移動・ゴミ箱を選べない形で出す） */
  fixedOf: FixedReasonOf;
  /** ノートのフォルダ（パスをコピーの頭） */
  dir: string;
  onClose: () => void;
  /** 新しいノート・HTML ノート・draw.io の図・フォルダ（右クリックした所に作る） */
  onCreate: (node: TreeNode | null, kind: NewNoteKind | "folder") => void;
  onRename: (path: string) => void;
  /** Finder で表示（"" はノートのフォルダ）。Mac のアプリでなければ出さない */
  onReveal: ((path: string) => void) | null;
  /** ノートを新しいタブで開く（いくつもなら順に） */
  onOpenInNewTabs: (paths: string[]) => void;
  onTrash: (nodes: readonly { path: string; dir: boolean }[]) => void;
  /** ほかの欄へ移す行き先（ノートのチャットも一緒に移る） */
  moveTargets: readonly NoteMoveTarget[];
  onMoveTo: (target: NoteMoveTarget, nodes: readonly { path: string; dir: boolean }[]) => void;
  /** 空いている所・見出しの右クリックに欄の説明を出す（AI に見せないノートの行。文は「〜とは」） */
  help?: { label: string; onSelect: () => void } | null;
}

/**
 * ノートのタブの一覧の右クリックのメニュー。空いている所・フォルダは新しいノート・フォルダを作る組、行は名前の変更・Finder・パスのコピー・ゴミ箱。
 * ⌘ / Shift ＋クリックで選んだ行の 1 つを右クリックしたら、選んでいるものすべてに効く組（新しいタブで開く・パスをコピー・ほかの欄へ移す・ゴミ箱に入れる）。
 * 行には、ほかの欄（共通のノート・プロジェクト・AI に見せないノート）の根へ移す項目も出す。隠しファイルは見るだけ（出す項目は noteMenuPlan）
 */
export function NoteListMenu({ at, target, fixedOf, dir, onClose, onCreate, onRename, onReveal, onOpenInNewTabs, onTrash, moveTargets, onMoveTo, help }: Props) {
  const { node, many } = target;
  const plan = noteMenuPlan(target, fixedOf);
  // 守るフォルダでは、いつもの項目を消さずに選べない形で出し、理由を添える
  const locked = plan.fixed === null ? {} : { disabled: true, title: plan.fixed };
  const fullPath = (path: string) => `${dir}/${path}`;
  const moveItems = (nodes: readonly { path: string; dir: boolean }[]) => {
    const count = nodes.length > 1 ? `（${nodes.length} 件）` : "";
    if (moveTargets.length <= FLAT_MOVE_TARGETS || plan.fixed !== null)
      return moveTargets.map((t) => (
        <MenuItem key={`${t.projectId}:${t.area}`} disabled={t.disabled} {...locked} onSelect={() => onMoveTo(t, nodes)}>
          {t.label}
          {count}
        </MenuItem>
      ));
    return (
      <MenuSub label={`ほかの欄へ移す${count}`} menuLabel="移す先の欄">
        {moveTargets.map((t) => (
          <MenuItem key={`${t.projectId}:${t.area}`} disabled={t.disabled} onSelect={() => onMoveTo(t, nodes)}>
            {t.name}
          </MenuItem>
        ))}
      </MenuSub>
    );
  };
  if (many) {
    return (
      <PopupMenu at={at} label={`選んだ ${many.length} 件の操作`} onClose={onClose}>
        {plan.open.length > 0 && <MenuItem onSelect={() => onOpenInNewTabs(plan.open)}>新しいタブで開く（{plan.open.length} 件）</MenuItem>}
        <MenuItem onSelect={() => void navigator.clipboard.writeText(many.map((n) => fullPath(n.path)).join("\n"))}>パスをコピー（{many.length} 件）</MenuItem>
        {/* 動かす・ゴミ箱に入れるのは隠しファイルと守るフォルダを除いたもの（件数もそれだけを数える） */}
        {plan.edit.length > 0 && moveItems(plan.edit)}
        {plan.edit.length > 0 && (
          <MenuItem danger onSelect={() => onTrash(plan.edit)}>
            {NOTE_ITEM_LABELS.trash}（{plan.edit.length} 件）
          </MenuItem>
        )}
      </PopupMenu>
    );
  }
  return (
    <PopupMenu at={at} label="ノートの操作" onClose={onClose}>
      {plan.open.length > 0 && <MenuItem onSelect={() => onOpenInNewTabs(plan.open)}>新しいタブで開く</MenuItem>}
      {plan.create && (
        <>
          <MenuItem command={newNoteCommand.value} onSelect={() => onCreate(node, "markdown")}>
            新しいノート
          </MenuItem>
          <MenuItem onSelect={() => onCreate(node, "html")}>新しい HTML ノート</MenuItem>
          <MenuItem onSelect={() => onCreate(node, "drawio")}>新しい draw.io の図</MenuItem>
          <MenuItem onSelect={() => onCreate(node, "folder")}>{NOTE_ITEM_LABELS.newFolder}</MenuItem>
        </>
      )}
      {node && plan.rename && (
        <MenuItem command={itemKeys.rename} {...locked} onSelect={() => onRename(node.path)}>
          {NOTE_ITEM_LABELS.rename}
        </MenuItem>
      )}
      {onReveal && <MenuItem onSelect={() => onReveal(node?.path ?? "")}>Finder で表示</MenuItem>}
      {!node && help && <MenuItem onSelect={help.onSelect}>{help.label}</MenuItem>}
      {node && <MenuItem onSelect={() => void navigator.clipboard.writeText(fullPath(node.path))}>パスをコピー</MenuItem>}
      {plan.edit.length > 0 && moveItems(plan.edit)}
      {plan.edit.length > 0 && (
        <MenuItem danger {...locked} onSelect={() => onTrash(plan.edit)}>
          {NOTE_ITEM_LABELS.trash}
        </MenuItem>
      )}
    </PopupMenu>
  );
}
