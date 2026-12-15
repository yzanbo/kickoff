// チャットの制限状態を AI へ伝える文脈の組み立て（standingContext と、オフ→オン復旧時の一度だけの知らせ）
import { standingContextHead } from "@shared/chat/prompts";

/** 制限が変更されて両方オンへ戻ったときに 1 回だけ添える知らせ（wrapped_sandbox の有無によらず矛盾しない表現） */
export const RESTRICTION_RESTORED_NOTICE =
  "Kickoff からの制限の知らせ（利用者の発言ではありません）: このチャットの制限が変更され、コマンドのサンドボックスと編集先の制限はどちらもオンになりました。";

/**
 * いまのチャットの制限が通常（両方オン）と異なるときに添える様子の文脈。
 * wrapped（CLI ごと砂場で包む AI）で砂場オン・編集先確認オフのときは、bashSandbox.ts の説明と矛盾しないよう砂場による書き込み範囲の制約を明記する
 */
export function restrictionStandingText({
  useSandbox,
  editScope,
  planForcedSandbox,
  wrapped,
}: {
  useSandbox: boolean;
  editScope: boolean;
  planForcedSandbox: boolean;
  wrapped: boolean;
}): string {
  const lines = [standingContextHead("制限")];
  if (planForcedSandbox) {
    lines.push("- このチャットのコマンドのサンドボックス設定はオフですが、計画モードの間は一時的にコマンドのサンドボックスがオンになっています。");
    if (!editScope) {
      lines.push(
        wrapped
          ? "- ファイル編集ツールの編集先確認はオフですが、この AI はコマンドもファイル編集ツールも砂場の中で動くため、作業フォルダ・ノートフォルダ・一時フォルダ等の外には書き込めません。"
          : "- ファイル編集ツールの編集先を確認する Kickoff の制限はオフです。",
      );
    }
    return lines.join("\n");
  }
  if (!useSandbox && !editScope) {
    lines.push("- コマンドのサンドボックスと編集先の制限はどちらもオフです（作業場所の外にもコマンド・ファイル編集ツールで書き込めます）。");
  } else if (!useSandbox) {
    lines.push("- コマンドのサンドボックスはオフ、編集先の制限はオンです（ファイル編集ツールで作業場所の外を変更するときは Kickoff が利用者に確認します）。");
  } else if (!editScope) {
    lines.push(
      wrapped
        ? "- ファイル編集ツールの編集先確認はオフですが、この AI はコマンドもファイル編集ツールも Kickoff の砂場の中で動くため、作業フォルダ・ノートフォルダ・一時フォルダ等の外には書き込めません。"
        : "- コマンドのサンドボックスはオン、ファイル編集ツールの編集先確認はオフです（作業場所の外のファイルも確認なしで編集できますが、コマンドの書き込みは砂場の範囲内に制限されます）。",
    );
  }
  return lines.join("\n");
}
