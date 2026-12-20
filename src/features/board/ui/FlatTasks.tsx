import "./FlatTasks.css";
import type { ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { ArchivableItems } from "@/features/chatList/ui";
import { DraftCards } from "./DraftCards";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { BoardPart } from "./boardModel";

/**
 * 状態で分けない並び（全プロジェクトのボードの「列: 分けない」。レーンに分けたときはレーンごと）。
 * 下書き → チャット（最後に動いた順。モデルの並びのまま）を、作業中・回答待ち・未読・既読・失敗で分けずに 1 つに並べ、
 * アーカイブ済みはいちばん下の閉じたまとまりにする（開閉のキーはモデルの。レーンごと）。list でなければカードを幅に合わせて何列にも折り返し、list なら 1 列の行
 */
export function FlatTasks({
  part,
  list,
  showDraftProject,
  foldPlace,
  render,
}: {
  part: Extract<BoardPart<PlacedDraft>, { kind: "flat" }>;
  list: boolean;
  /** 下書きにプロジェクトのバッジを付ける（全プロジェクトのボード） */
  showDraftProject?: boolean;
  /** アーカイブ済みのまとまりの開閉を覚える場所（ボード） */
  foldPlace: string;
  /** カード（ボード）・行（リスト）の描き方 */
  render: (chat: Chat) => ReactNode;
}) {
  const items = list ? "flat-tasks-items" : "flat-tasks-items flat-tasks-grid";
  return (
    <section className={list ? "flat-tasks list-group" : "flat-tasks"}>
      <ArchivableItems
        active={part.active}
        archived={part.archived}
        render={render}
        lead={<DraftCards drafts={part.drafts} showProject={showDraftProject} />}
        leadCount={part.drafts.length}
        empty={<p className="empty-note column-empty">なし</p>}
        wrap={items}
        foldPlace={foldPlace}
        foldClass={`archived-fold ${items}`}
      />
    </section>
  );
}
