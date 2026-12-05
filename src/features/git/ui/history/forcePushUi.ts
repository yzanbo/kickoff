// 強制プッシュとメッセージの書き直しの確かめ（確かめの表 BRANCH_ACTION_UI の force_push と、コミットの右クリックの「メッセージを書き直す…」）
import type { GitForcePushPreview } from "@shared/git/types";
import { errorMessage } from "@shared/foundation/errors";
import { alert, confirm, prompt } from "@/foundation/ui/kit/ask";
import type { BodyOf, BranchActionContext } from "./branchActionUi";
import { forcePushMessage, LEASE_NOTE, lostText, reflectLabel } from "./forcePushModel";

/** 強制プッシュの確かめ（リモートから消えるコミットを数えて添える。リースは確かめたときの追いかけ先の位置で張る） */
export async function confirmForcePush(ctx: BranchActionContext, branch: string): Promise<BodyOf<"force_push"> | null> {
  let preview: GitForcePushPreview;
  try {
    preview = await ctx.forcePushPreview(branch, false);
  } catch (e) {
    await alert("見込みを調べられませんでした", errorMessage(e));
    return null;
  }
  const { upstream, upstream_hash: expect } = preview;
  if (!upstream || !expect) {
    await alert("強制プッシュできません", `「${branch}」は追いかけているリモートのブランチがありません。`);
    return null;
  }
  const ok = await confirm({ title: `「${branch}」を強制プッシュ`, message: forcePushMessage(branch, upstream, preview), confirmLabel: "強制プッシュ", danger: true });
  return ok && { action: "force_push", branch, expect };
}

/**
 * メッセージを書き直すダイアログ（いまのメッセージ全体を入れておく）。もうプッシュしたコミットなら、そう書き添えて「反映する（強制プッシュ）」のチェックを出す
 * （既定は外す: 強制プッシュは取り消しにくいので、選んだときだけ）。push は書き直したあとに強制プッシュするときの送るもの
 */
export async function askReword(ctx: BranchActionContext, current: string, message: string, preview: GitForcePushPreview): Promise<{ message: string; push: BodyOf<"force_push"> | null } | null> {
  const upstream = preview.pushed ? preview.upstream : null;
  const expect = preview.upstream_hash;
  const pushed = upstream ? [`もうプッシュしたコミットです（「${upstream}」に入っています）。書き直すと、手元とリモートが分かれます。`, `反映するときは: ${lostText(preview)}\n${LEASE_NOTE}`] : [];
  const picked = await prompt({
    title: "コミットのメッセージを書き直す",
    message: [`「${current}」の最新のコミットのメッセージを書き直します（ステージしたファイルは入れません）。`, ...pushed, ...ctx.busyWarning()].join("\n\n"),
    label: "メッセージ",
    initial: message,
    multiline: true,
    confirmLabel: "書き直す",
    checks: upstream
      ? [
          {
            label: reflectLabel(upstream, ctx.refs),
            initial: false,
            help: (on) => (on ? `「${upstream}」を書き直したコミットで上書きします（リモートから消えるコミット ${preview.lost} 件）` : "あとで履歴の上の帯の「強制プッシュ」からも反映できます"),
          },
        ]
      : undefined,
  });
  if (!picked) return null;
  const push = upstream && expect && picked.checked[0] ? { action: "force_push" as const, branch: current, expect } : null;
  return { message: picked.value, push };
}
