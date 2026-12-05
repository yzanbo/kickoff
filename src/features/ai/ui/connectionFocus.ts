// 設定の「接続」を、その AI のカードを見せて開く（使用状況の「接続を開く」が使う）
import type { ProviderId } from "@shared/settings/types";
import { openSettings } from "@/features/settings/ui";

/**
 * 次に開く「接続」で見せる AI（なければ null）。設定のダイアログは節の id だけを受けるので、カードはここで渡す。
 * 読む側（ConnectionSettings）が見せたら消す（開発のときの二度描きでも 2 回目に読めるよう、読むだけでは消さない）
 */
let pending: ProviderId | null = null;

/** 設定の「接続」を開き、その AI のカードまでスクロールして少しの間だけ目立たせる（設定を開いていれば「接続」に切り替える） */
export function openConnectionFor(provider: ProviderId): void {
  pending = provider;
  openSettings("connection");
}

/** 見せる AI（開いたときに読む） */
export const pendingConnectionFocus = (): ProviderId | null => pending;

/** 見せ終わったら消す（次にほかから「接続」を開いたときに、同じカードを見せ直さない） */
export function clearConnectionFocus(): void {
  pending = null;
}
