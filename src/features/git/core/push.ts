// プッシュ（変更の画面・履歴のブランチの操作・PR を作る前）。送り先は追いかけ先から決め（@shared/git/pushTarget.ts）、名前がずれていれば、送り先を選ぶまで送らない
import { z } from "zod";
import { acceptsDestination, PUSH_TARGET_REQUIRED, pushTargetOf, type PushDestination, type PushTargetInfo } from "@shared/git/pushTarget";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { git, literalUrl, type Git } from "@/foundation/core/workplace/git";
import type { RemoteGit } from "@/foundation/core/workplace/kit";
import { currentBranch, isAncestor, listRemotes, trackingOf } from "@/foundation/core/workplace/reads";
import { assertRefName, NETWORK_TIMEOUT } from "./actionKit";

/** 送り先の指定（本文） */
export const pushDestinationSchema = z.object({ to: z.enum(["same_name", "upstream"]), seen_upstream: z.string().min(1).max(512) });

async function branchToPush(repo: string, branch: string | undefined): Promise<string> {
  const name = branch ?? (await currentBranch(repo));
  if (!name) throw new Invalid("プッシュするブランチがありません");
  return assertRefName(name);
}

/** 送る前の見込み（branch を省けばいまのブランチ） */
export async function pushTargetInfo(repo: string, branch?: string): Promise<PushTargetInfo> {
  const name = await branchToPush(repo, branch);
  const [tracking, remotes] = await Promise.all([trackingOf(repo, name), listRemotes(repo)]);
  return { branch: name, target: pushTargetOf(name, tracking), several_remotes: remotes.length > 1 };
}

/** origin がなければ断る */
async function assertOrigin(repo: string): Promise<void> {
  if (!(await listRemotes(repo)).includes("origin")) throw new Invalid("プッシュ先のリモート（origin）がありません");
}

/** 送り先を選んでもらう断り（upstream は名前のずれた追いかけ先。ずれていなければ null） */
function targetRequired(branch: string, upstream: string | null): Conflict {
  const reason = upstream ? `「${branch}」のプッシュ先が、名前の違う「${upstream}」になっています` : `「${branch}」のプッシュ先が、確かめたときから変わっています`;
  return new Conflict(`${reason}。送り先を選んでください`, PUSH_TARGET_REQUIRED);
}

/**
 * branch を追いかけているリモートのブランチへプッシュする。追いかけていなければ origin に同じ名前で公開し、追いかけるようにする（VS Code の「ブランチの発行」と同じ）。
 * 追いかけ先の名前がずれていて、送り先の指定がないか、選んだときと追いかけ先が違えば、送らずに断る（印 PUSH_TARGET_REQUIRED）
 */
export async function pushTo(repo: string, branch: string, net: Git, destination?: PushDestination): Promise<void> {
  const tracking = await trackingOf(repo, branch);
  const target = pushTargetOf(branch, tracking);
  if (!acceptsDestination(target, destination)) throw targetRequired(branch, target.kind === "crossed" ? target.upstream : null);
  if (!tracking || target.kind === "first" || (target.kind === "crossed" && destination?.to === "same_name")) {
    await assertOrigin(repo);
    await net.run(["push", "-q", "-u", "origin", branch]);
    return;
  }
  await net.run(["push", "-q", tracking.remote, `${branch}:${tracking.branch}`]);
}

/** プッシュする（branch を省けばいまのブランチ）。認証は利用者の git の設定（SSH・キーチェーン）に任せる */
export async function pushBranch(repo: string, remoteGit: RemoteGit, opts: { branch?: string; destination?: PushDestination } = {}): Promise<void> {
  await pushTo(repo, await branchToPush(repo, opts.branch), remoteGit(repo, { timeout: NETWORK_TIMEOUT }), opts.destination);
}

/** origin の同じ名前のブランチに、手元のコミットが全部入っているか（リモートに聞く。プッシュの届く先の URL で見る） */
async function publishedOnOrigin(repo: string, branch: string, net: Git): Promise<boolean> {
  await assertOrigin(repo);
  const [url = ""] = await git(repo).lines(["remote", "get-url", "--push", "origin"]);
  // 完全な名前で聞く（短い名前だと team/<名前> にも当たる）
  const remoteTip = (await net.text([...literalUrl(url), "ls-remote", url, `refs/heads/${branch}`])).split("\t")[0];
  return remoteTip !== "" && (await isAncestor(repo, `refs/heads/${branch}`, remoteTip));
}

export interface PublishOptions {
  destination?: PushDestination;
  /** 追いかけ先の名前が同じで、進んでいないときは送らない */
  onlyAhead: boolean;
}

/**
 * PR を作る前に、手元のコミットをリモートの同じ名前のブランチへ届ける（PR はそこから作るため）。名前がずれているときは、追いかけ先との差では
 * 届いているか分からないので、同じ名前のブランチと比べ、足りなければ送り先の指定（same_name だけ）を求める
 */
export async function publishBranch(repo: string, remoteGit: RemoteGit, branch: string, { destination, onlyAhead }: PublishOptions): Promise<void> {
  const name = assertRefName(branch);
  const net = remoteGit(repo, { timeout: NETWORK_TIMEOUT });
  const target = pushTargetOf(name, await trackingOf(repo, name));
  if (target.kind === "crossed") {
    if (await publishedOnOrigin(repo, name, net)) return;
    if (destination?.to !== "same_name") throw targetRequired(name, target.upstream);
  } else if (target.kind === "same" && onlyAhead) {
    const ahead = Number(await git(repo).text(["rev-list", "--count", `refs/remotes/${target.upstream}..refs/heads/${name}`]));
    if (ahead === 0) return;
  }
  await pushTo(repo, name, net, destination);
}
