// 写す元の AI の会話がもうないときの失敗。CLI の失敗の文は AI ごとに違うので、見分けるのは各プロバイダーで、受ける側（chat・childChats）はこの型だけを見る
import { Invalid } from "@/foundation/core/errors";

/**
 * 写す元の会話が、AI の側にもうない（fork・copySession が投げる。受けた側は会話の記録で引き継ぐ）。
 * 受けない所では、ほかの写せない失敗と同じ 400 になる
 */
export class SessionMissingError extends Invalid {
  constructor(label: string) {
    super(`${label} の以前の会話が見つかりません`);
  }
}
