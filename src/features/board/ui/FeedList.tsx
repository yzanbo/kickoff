import "./FeedList.css";
import type { ReactNode } from "react";
import { MessageSquare } from "lucide-react";
import type { Chat, FeedItem } from "@shared/chat/types";
import { ArchivableItems } from "@/features/chatList/ui";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import type { FeedModel } from "./boardModel";

/**
 * フィード（全プロジェクトの画面）: チャットごとのメインエージェントの最新の返答を、返答の新しい順に 1 列に並べる。
 * 出すのは、ボードの絞り込み（名前・アーカイブ・作業場所・しまったプロジェクト）を通ったチャットの分だけ（モデルの FeedModel）。アーカイブ済みは下の閉じたまとまり「アーカイブ済み n」へ。
 * 幅は画面いっぱいに使う。カードは useBoardCards の feedCard
 */
export function FeedList({
  model,
  loaded,
  foldPlace,
  render,
}: {
  model: FeedModel;
  loaded: boolean;
  /** アーカイブ済みのまとまりの開閉を覚える場所（ボードのほかのまとまりと同じ） */
  foldPlace: string;
  render: (chat: Chat, item: FeedItem) => ReactNode;
}) {
  if (!loaded) return <p className="muted small board-loading">読み込み中…</p>;
  return (
    <div className="board-feed">
      {model.active.length + model.archived.items.length === 0 ? (
        <EmptyState icon={MessageSquare} title="返答はまだありません">
          AI が返答すると、チャットごとに最新の返答がここに新しい順で並びます（絞り込み中なら、合うチャットのものだけ）。
        </EmptyState>
      ) : (
        // アーカイブ済みは、ほかのボードと同じく下の閉じたまとまり「アーカイブ済み n」へ（中は新しい順のまま）
        <ArchivableItems active={model.active} archived={model.archived} render={({ item, chat }) => render(chat, item)} wrap="board-feed-list" foldPlace={foldPlace} foldClass="archived-fold board-feed-list" />
      )}
    </div>
  );
}
