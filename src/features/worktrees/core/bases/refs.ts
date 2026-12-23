// 元のブランチの様子を調べるための、手元とリモートのブランチの先（元・既定のブランチ・マージ先が、いまどのコミットを指すか）
import { headRemoteOf, remoteOfRef } from "@shared/foundation/tracking";
import { baseRefName, isLocalRef, localRef } from "@shared/foundation/worktreeBase";
import { git } from "@/foundation/core/workplace/git";
import { branchTrackingOf, listRemotes } from "@/foundation/core/workplace/reads";

/** PR の連携先のリモート（sure = 利用者か gh が選んだ・ほかに候補がない。false なら、GitHub のものがほかになくて選んだだけ） */
export interface LinkedRemote {
  name: string;
  sure: boolean;
}

/** リポジトリの全部のブランチの先（1 回で読み、ワークツリーの数だけ聞き直さない） */
export interface BranchTips {
  /** ブランチの完全な名前 → 先のコミット */
  tips: ReadonlyMap<string, string>;
  /** リモートの名前 → そのリモートの HEAD が指すブランチの名前 */
  heads: ReadonlyMap<string, string>;
  /** リモートの名前（origin・upstream・ほかは名前の順） */
  remotes: readonly string[];
  /** PR の連携先のリモート（origin・upstream のほかにリモートがあるときだけ調べる。なければ null） */
  linked: LinkedRemote | null;
}

const PREFERRED = ["origin", "upstream"];
const rank = (remote: string): number => (PREFERRED.includes(remote) ? PREFERRED.indexOf(remote) : PREFERRED.length);
/** 相手を 1 つに決めるときに見る順 */
const inOrder = (remotes: Iterable<string>): string[] => [...remotes].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));

const remoteRef = (remote: string, branch: string): string => `refs/remotes/${remote}/${branch}`;

/** linkedRemote = PR の連携先のリモートを聞く関数 */
export async function readBranchTips(repo: string, linkedRemote: () => Promise<LinkedRemote | null>): Promise<BranchTips> {
  const [lines, remotes] = await Promise.all([git(repo).lines(["for-each-ref", "--format=%(refname)%00%(objectname)%00%(symref)", "refs/heads", "refs/remotes"]), listRemotes(repo)]);
  const tips = new Map<string, string>();
  const heads = new Map<string, string>();
  for (const line of lines) {
    const [ref = "", sha = "", symref = ""] = line.split("\0");
    if (symref === "" || !ref.endsWith("/HEAD")) {
      tips.set(ref, sha);
      continue;
    }
    const prefix = ref.slice(0, -"HEAD".length);
    if (symref.startsWith(prefix)) heads.set(prefix.slice("refs/remotes/".length, -1), symref.slice(prefix.length));
  }
  const linked = remotes.length > 1 && remotes.some((r) => !PREFERRED.includes(r)) ? await linkedRemote().catch(() => null) : null;
  return { tips, heads, remotes: inOrder(remotes), linked };
}

/** 既定のブランチやマージ先を見るリモート（origin と upstream と、確かな PR の連携先。どれもなければ、名前の順で最初の 1 つ。ほかの人の fork の古いブランチと比べないため） */
function mainRemotes({ remotes, linked }: BranchTips): string[] {
  const found = remotes.filter((r) => PREFERRED.includes(r) || (linked?.sure === true && r === linked.name));
  return found.length > 0 ? found : remotes.slice(0, 1);
}

const existing = ({ tips }: BranchTips, refs: readonly string[]): string[] => [...new Set(refs.flatMap((ref) => tips.get(ref) ?? []))];

/** その名前のブランチの先（手元と、見るリモートのもの。GitHub でマージした直後は手元が古いので、両方見る） */
export const tipsNamed = (branches: BranchTips, name: string): string[] => existing(branches, [localRef(name), ...mainRemotes(branches).map((r) => remoteRef(r, name))]);

/** GitHub で確かめた PR のマージ先のブランチの先。その PR のあるリモートのものも、連携先として確かでなくても見る（マージはそこで起きている） */
export const mergeTargetTips = (branches: BranchTips, name: string): string[] => [...new Set([...tipsNamed(branches, name), ...(branches.linked ? existing(branches, [remoteRef(branches.linked.name, name)]) : [])])];

/** マージ先のブランチが、見るリモートのどれからも消えているか。まだ取ってきていないリモートか、全部のブランチは取ってこない設定（--single-branch で写したなど）のリモートがあれば、消えたとは言えない */
export async function isGoneFromRemotes(repo: string, branches: BranchTips, name: string): Promise<boolean> {
  const looked = [...new Set([...mainRemotes(branches), ...(branches.linked ? [branches.linked.name] : [])])];
  const gone = await Promise.all(
    looked.map(async (remote) => {
      if (branches.tips.has(remoteRef(remote, name)) || ![...branches.tips.keys()].some((ref) => ref.startsWith(remoteRef(remote, "")))) return false;
      const fetches = await git(repo).maybe(["config", "--get-all", `remote.${remote}.fetch`]);
      return fetches.includes(`refs/heads/*:${remoteRef(remote, "*")}`);
    }),
  );
  return gone.length > 0 && !gone.includes(false);
}

/** 既定のブランチの名前（いくつも当てはまるときに出す名前がぶれないよう、1 つに決める。見るリモートの HEAD → main → master → ほかのリモートの HEAD。なければ null） */
export function defaultBranchOf(branches: BranchTips): string | null {
  const { heads } = branches;
  const headIn = (remotes: readonly string[]) => remotes.map((r) => heads.get(r)).find((name) => name !== undefined);
  return headIn(mainRemotes(branches)) ?? ["main", "master"].find((name) => tipsNamed(branches, name).length > 0) ?? headIn(inOrder(heads.keys())) ?? null;
}

/** 元のブランチの名前を、リモートとブランチに分けたもの */
export interface BaseName {
  /** リモートのブランチなら、そのリモートの名前（手元のブランチなら null） */
  remote: string | null;
  branch: string;
  /** 既定のブランチか */
  isDefault: boolean;
}

/** 元のブランチの名前を分ける（ref は元の完全な名前。もうないリモートのブランチなら、どこまでがリモートの名前か分からないので null） */
export function baseNameOf(branches: BranchTips, ref: string): BaseName | null {
  const name = baseRefName(ref);
  const remote = isLocalRef(ref) ? null : remoteOfRef(name, branches.remotes);
  if (remote === null && !isLocalRef(ref)) return null;
  const branch = remote === null ? name : name.slice(remote.length + 1);
  return { remote, branch, isDefault: branch === defaultBranchOf(branches) && (remote === null || mainRemotes(branches).includes(remote)) };
}

/**
 * 元のブランチの、いまの先（手元と、そのブランチを置くリモートのもの。もうなければ空）。手元とリモートの同じ名前のブランチは、置くリモートが合うときだけ同じブランチとみなす
 * （ほかの人の PR を取り出した手元のブランチは、origin の同じ名前のブランチとは別のもの）
 */
export async function baseTipsOf(repo: string, branches: BranchTips, ref: string): Promise<string[]> {
  const name = baseNameOf(branches, ref);
  if (name === null) return existing(branches, [ref]);
  const { remote, branch } = name;
  const local = localRef(branch);
  const hasTwin = remote === null ? branches.remotes.some((r) => branches.tips.has(remoteRef(r, branch))) : branches.tips.has(local);
  if (!hasTwin) return existing(branches, [ref]);
  const home = headRemoteOf(branch, await branchTrackingOf(repo, branch), branches.remotes);
  if (remote !== null) return existing(branches, home === remote ? [ref, local] : [ref]);
  return existing(branches, home === null ? [ref] : [ref, remoteRef(home, branch)]);
}
