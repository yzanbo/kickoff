// プッシュ（変更の画面・履歴のブランチの操作・PR を作る前）。送り先は追いかけ先から決め（@shared/git/pushTarget.ts）、名前がずれていれば、送り先を選ぶまで送らない
import { z } from "zod";
import { publishRemoteOf, trackingName, type Tracking } from "@shared/foundation/tracking";
import { acceptsDestination, NO_PUBLISH_REMOTE, PUSH_TARGET_REQUIRED, pushTargetOf, type PushDestination, type PushTargetInfo } from "@shared/git/pushTarget";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { git, isBehindRemote, literalUrl, type Git } from "@/foundation/core/workplace/git";
import type { RemoteGit } from "@/foundation/core/workplace/kit";
import { branchHeadOf, currentBranch, isAncestor, listRemotes, namedTracking, trackingOf } from "@/foundation/core/workplace/reads";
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
  return { branch: name, target: pushTargetOf(name, tracking), several_remotes: remotes.length > 1, publish_remote: publishRemoteOf(remotes) };
}

/** 同じ名前のブランチを公開するリモート（決められなければ断る） */
async function publishRemote(repo: string): Promise<string> {
  const remote = publishRemoteOf(await listRemotes(repo));
  if (remote === null) throw new Invalid(NO_PUBLISH_REMOTE);
  return remote;
}

/**
 * 手元の branch を to へ送る（track = 送ったあと to を追いかける）。両側を完全な名前で書く: 受ける側を省くと、利用者の設定（push.default・remote.<名前>.push）で
 * 名前の違うブランチに入り、短い名前だと同じ名前のタグと区別できない。送り先のほうが進んでいる断りは、どうすればよいかが git の文から分からないので言い直す。
 * 強制プッシュを案内するのは、同じ名前のブランチを追いかけているときだけ（強制プッシュは追いかけ先へ送るので、名前がずれていると develop などを上書きする）
 */
async function send(net: Git, branch: string, to: Pick<Tracking, "remote" | "branch">, { track }: { track: boolean }): Promise<void> {
  try {
    await net.run(["push", "-q", ...(track ? ["-u"] : []), to.remote, `refs/heads/${branch}:refs/heads/${to.branch}`]);
  } catch (e) {
    const name = trackingName(to);
    const force = !track && to.branch === branch ? "（プッシュ済みのコミットを修正したあとなら、「履歴」の強制プッシュを使ってください）" : "";
    if (isBehindRemote(e)) throw new Conflict(`「${name}」に、手元にないコミットがあるので、プッシュできません。「${name}」を取り込んでから、もう一度プッシュしてください${force}`);
    throw e;
  }
}

/** 送り先を選んでもらう断り（upstream は名前のずれた追いかけ先。ずれていなければ null） */
function targetRequired(branch: string, upstream: string | null): Conflict {
  const reason = upstream ? `「${branch}」のプッシュ先が、名前の違う「${upstream}」になっています` : `「${branch}」のプッシュ先が、確かめたときから変わっています`;
  return new Conflict(`${reason}。送り先を選んでください`, PUSH_TARGET_REQUIRED);
}

/**
 * branch を追いかけているリモートのブランチへプッシュする。追いかけていなければ同じ名前で公開し（リモートは publishRemoteOf）、追いかけるようにする（VS Code の「ブランチの発行」と同じ）。
 * 追いかけ先の名前がずれていて、送り先の指定がないか、選んだときと追いかけ先が違えば、送らずに断る（印 PUSH_TARGET_REQUIRED）
 */
export async function pushTo(repo: string, branch: string, net: Git, destination?: PushDestination): Promise<void> {
  const head = await branchHeadOf(repo, branch);
  if (!head) throw new Invalid(`「${branch}」には、プッシュするコミットがありません（まだコミットしていないか、ブランチがもうありません）`);
  const tracking = namedTracking(head.tracking);
  const target = pushTargetOf(branch, tracking);
  if (!acceptsDestination(target, destination)) throw targetRequired(branch, target.kind === "crossed" ? target.upstream : null);
  if (!tracking || target.kind === "first" || (target.kind === "crossed" && destination?.to === "same_name")) {
    await send(net, branch, { remote: await publishRemote(repo), branch }, { track: true });
    return;
  }
  await send(net, branch, tracking, { track: false });
}

/** プッシュする（branch を省けばいまのブランチ）。認証は利用者の git の設定（SSH・キーチェーン）に任せる */
export async function pushBranch(repo: string, remoteGit: RemoteGit, opts: { branch?: string; destination?: PushDestination } = {}): Promise<void> {
  await pushTo(repo, await branchToPush(repo, opts.branch), remoteGit(repo, { timeout: NETWORK_TIMEOUT }), opts.destination);
}

/** 公開するリモートの同じ名前のブランチに、手元のコミットが全部入っているか（リモートに聞く。プッシュの届く先の URL で見る） */
async function published(repo: string, branch: string, net: Git): Promise<boolean> {
  const [url = ""] = await git(repo).lines(["remote", "get-url", "--push", await publishRemote(repo)]);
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
    if (await published(repo, name, net)) return;
    if (destination?.to !== "same_name") throw targetRequired(name, target.upstream);
  } else if (target.kind === "same" && onlyAhead) {
    // 手元の記録の置き場所は取得の設定（remote.<名前>.fetch）で変わるので、git に聞く。記録がなければ届いているか分からないので送る（最新なら何も起きない）
    const ahead = await git(repo).maybe(["rev-list", "--count", `${name}@{upstream}..refs/heads/${name}`]);
    if (ahead.trim() === "0") return;
  }
  await pushTo(repo, name, net, destination);
}
