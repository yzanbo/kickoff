import { Paperclip, SquarePen } from "lucide-react";
import { useMemo } from "react";
import { startDraftDrag } from "@/features/chatList/ui";
import { useRoute } from "@/foundation/ui/navigation/router";
import { draftRowClass } from "./chatRowClass";
import { panelKey } from "@/features/panel/ui";
import { draftTitleOf, hasDraftAttachments, openDraft, useAllDrafts, useDraftMenu, type PlacedDraft } from "@/features/chatPanel/ui";
import { ChatRowFace } from "./ChatRowFace";

/**
 * 下書きのタブを、いまの画面のプロジェクトのチャットのパネルで表示しているか（サイドバーの行を選択中に見せる。チャットの行が URL で
 * 選択中になるのと同じく、タブで選んでいるものがサイドバーで分かるように）。チャットのパネルが出ているのはチャットタブ
 */
function useDraftSelected(draft: PlacedDraft): boolean {
  const route = useRoute();
  if (!draft.showing || draft.panel !== panelKey("kanban", draft.projectId)) return false;
  if (route.name !== "project" || route.id !== draft.projectId) return false;
  return route.tab === "chats";
}

/** プロジェクトの下書き（すべてのボード・チャット欄の分。どのグループに置くかは bucketChats で分ける。下書きが変わるまでは同じ配列） */
export function useProjectDrafts(projectId: number): PlacedDraft[] {
  const all = useAllDrafts();
  return useMemo(() => all.filter((d) => d.projectId === projectId), [all, projectId]);
}

/**
 * サイドバーのプロジェクトの、送る前の新しいチャット（チャットタブ・プロジェクトのチャット欄で書いている途中）。
 * ボードの「下書き」の列と同じもの。押すとそのパネルで開き（別の画面のものは、その画面へ移ってから）、右クリックはチャットの行と同じ並びのメニュー（useDraftMenu。ピン留めしたものは「固定」に出す）。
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

/** 下書きの 1 行（チャットの行の並びの中にも置ける。手動の並びでタブの位置に合わせるとき） */
export function DraftRow({ draft }: { draft: PlacedDraft }) {
  const { open, nameInput, menu } = useDraftMenu(draft);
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
        type="button"
        className={draftRowClass({ pinned: draft.pinned, selected })}
        aria-current={selected || undefined}
        title="下書き（ドラッグでグループへ移す・右クリックで名前の変更・ピン留め・グループやプロジェクトの変更・削除）"
        draggable
        onDragStart={(e) => startDraftDrag(e, draft)}
        onClick={() => openDraft(draft)}
        onContextMenu={open}
      >
        {/* チャットの行と同じ中身（状態の印の代わりに鉛筆） */}
        <ChatRowFace
          mark={slot}
          title={draftTitleOf(draft)}
          after={hasDraftAttachments(draft) && !draft.text.trim() && <Paperclip size={12} aria-label="添付あり" />}
          pinned={draft.pinned}
          time={<span className="chat-row-time">下書き</span>}
        />
      </button>
      {menu}
    </li>
  );
}
