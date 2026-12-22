// 片付けられていない AI の会話の知らせの文（純粋な関数）
import { PROVIDER_LABELS } from "@shared/settings/types";
import { SESSION_KEPT_REASON_LABELS, type SessionCleanupTroubles } from "@shared/trash/types";

/** 知らせの文（1 つの理由に 1 行。なければ空） */
export function cleanupTroubleLines({ stuck, background, sibling_since }: SessionCleanupTroubles): string[] {
  return [
    ...(sibling_since ? ["もう片方の Kickoff（製品版か開発版）のデータを読めないため、AI の会話を片付けられません。"] : []),
    ...stuck.map(
      ({ provider, reason, count }) =>
        `${PROVIDER_LABELS[provider]} の会話を ${count} 件片付けられていません（${SESSION_KEPT_REASON_LABELS[reason]}）。Kickoff か ${PROVIDER_LABELS[provider]} の更新が要るかもしれません。`,
    ),
    ...background.map(
      ({ provider, count }) =>
        `Kickoff が裏で使った ${PROVIDER_LABELS[provider]} の会話（チャット名の案・ログインの確かめなど）を ${count} 件片付けられていません。Kickoff か ${PROVIDER_LABELS[provider]} の更新が要るかもしれません。`,
    ),
  ];
}
