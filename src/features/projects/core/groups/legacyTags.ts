// 画面に覚えていたタグの並び順を、タグから作ったグループに当てる（DB の移行からは画面の保存を読めないので、起動した画面が送ってくる）
import { reorderProjectGroups, type ProjectGroupsCtx } from "./service";

/** まだ受け取っておらず、利用者も並べていないときだけ当てる（起動のたびに届くので、あとから並べた順を上書きしない） */
export function applyLegacyTagOrder(ctx: ProjectGroupsCtx, order: readonly number[]): void {
  if (ctx.groups.tagOrderPending()) reorderProjectGroups(ctx, [...order, null]);
}
