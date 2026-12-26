import { Paperclip, SquarePen } from "lucide-react";
import { useMemo } from "react";
import { DraftLabel } from "@/features/chat/ui";
import { itemProps, startDraftDrag } from "@/features/chatList/ui";
import { draftRowClass } from "./chatRowClass";
import { draftTitleOf, hasDraftAttachments, openDraft, useAllDrafts, useDraftMenu, useDraftSelected, type PlacedDraft } from "@/features/chatPanel/ui";
import { ChatRowFace } from "./ChatRowFace";

/** プロジェクトの下書き（すべてのボード・チャット欄の分。どのグループに置くかは bucketChats で分ける。下書きが変わるまでは同じ配列） */
export function useProjectDrafts(projectId: number): PlacedDraft[] {
  const all = useAllDrafts();
  return useMemo(() => all.filter((d) => d.projectId === projectId), [all, projectId]);
}

/**
 * サイドバーのプロジェクトの、送る前の新しいチャット（チャットタブ・プロジェクトのチャット欄で書いている途中）。
 * ボードの「下書き」の列と同じもの。押す・Space でそのパネルで開き（別の画面のものは、その画面へ移ってから）、Enter・ダブルクリックで名前を変え、右クリックはチャットの行と同じ並びのメニュー（useDraftMenu。ピン留めしたものは「固定」に出す）。
 * ドラッグしてグループ（・グループなし）へ落とすと、作成先のグループを変える（送ったときにそのグループに入る。落とし先はまとまりを包む要素）
 */
export function DraftRows({ drafts }: { drafts: readonly PlacedDraft[] }) {
  if (drafts.length === 0) return null;
  return (
    <ul className="chat-rows draft-rows">
      {drafts.map((d) => (
        <DraftRow key={`${d.panel}:${d.key}`} draft={d} />
      ))}
    </ul>
  );
}

/** 下書きの 1 行（タスクから始めたものは、名前の前にタスクの番号。チャットの行の並びの中にも置ける。手動の並びでタブの位置に合わせるとき） */
export function DraftRow({ draft }: { draft: PlacedDraft }) {
  const { open: openMenu, rename, nameInput, item, menu } = useDraftMenu(draft);
  const selected = useDraftSelected(draft);
  const slot = (
    <span className="status-slot draft-slot" aria-hidden>
      <SquarePen size={12} />
    </span>
  );
  // 名前を変えている間は、チャットの行と同じく押しても開かず、ドラッグもしない（入力欄の文字を選べるように）
  if (nameInput)
    return (
      <li className="chat-row-item">
        <div className={draftRowClass({ pinned: draft.pinned, selected, renaming: true })}>
          <ChatRowFace mark={slot} editor={nameInput} />
        </div>
      </li>
    );
  return (
    <li className="chat-row-item">
      <button
        ref={item}
        type="button"
        className={draftRowClass({ pinned: draft.pinned, selected })}
        aria-current={selected || undefined}
        title="下書き（ドラッグでグループへ移す・右クリックで名前の変更・ピン留め・グループやプロジェクトの変更・削除）"
        draggable
        onDragStart={(e) => startDraftDrag(e, draft)}
        {...itemProps({ open: () => openDraft(draft), rename, row: true })}
        onContextMenu={openMenu}
      >
        {/* チャットの行と同じ中身（状態の印の代わりに鉛筆） */}
        <ChatRowFace
          mark={slot}
          title={<DraftLabel name={draftTitleOf(draft)} task={draft.task ?? null} />}
          after={hasDraftAttachments(draft) && !draft.text.trim() && <Paperclip size={12} aria-label="添付あり" />}
          pinned={draft.pinned}
          time={<span className="chat-row-time">下書き</span>}
        />
      </button>
      {menu}
    </li>
  );
}
