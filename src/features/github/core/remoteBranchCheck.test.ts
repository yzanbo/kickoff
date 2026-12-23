// GitHub 側のブランチの事実を聞く: 聞けなかったものを「ない」にしない・見るリポジトリ（プッシュ用の URL・fork の元・連携先）・ほかの fork の PR を除く・手元にない PR のコミットを取り寄せる
import assert from "node:assert/strict";
import { test } from "vitest";
import type { Project } from "@shared/projects/types";
import { remoteVerdict, type RemoteVerdict } from "@shared/worktrees/remoteBranch";
import type { RemoteBranchAnswer } from "@/features/worktrees/core/index";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { git as gitOf, type Git } from "@/foundation/core/workplace/git";
import { GitHubPartialAnswer } from "./ghApi";
import { createRemoteBranchCheck } from "./remoteBranchCheck";
import { readGitHubRemotes, type GitHubTarget } from "./target";

const TIP = "a".repeat(40);
const page = (nodes: unknown[] = [], hasNextPage = false) => ({ pageInfo: { hasNextPage }, nodes });
const pr = (number: number, head = TIP, from: string | null = "me/app") => ({ number, headRefOid: head, headRepository: from && { nameWithOwner: from } });
const pulls = (nameWithOwner: string, open: unknown = page(), merged: unknown = page()) => ({ nameWithOwner, open, merged });
/** ブランチに付いている規則（既定は何も付いていない） */
const rules = (patch: object = {}) => ({ branchProtectionRule: null, refUpdateRule: null, rules: page(), ...patch });
const home = (patch: object = {}) => ({ ...pulls("me/app", page(), page([pr(7)])), isFork: false, parent: null, defaultBranchRef: { name: "main" }, ref: rules(), base: { nodes: [] }, ...patch });

interface World {
  /** GitHub の答え（関数なら、呼ばれたときに決める） */
  answer?: unknown | (() => Promise<unknown>);
  tip?: string | null | Error;
  linked?: GitHubTarget;
  signal?: AbortSignal;
}

/** origin が me/app の手元のリポジトリと、偽の GitHub・偽の通信 */
function world() {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  git("remote", "add", "origin", "git@github.com:me/app.git");
  const asked: { repo: string; vars: Record<string, unknown> }[] = [];
  const network: string[][] = [];
  const check = async ({ answer = { home: home() }, tip = TIP, linked, signal = new AbortController().signal }: World = {}): Promise<RemoteBranchAnswer> => {
    const net: Git = {
      ...gitOf(dir),
      lines: async (args) => {
        network.push(args);
        if (tip instanceof Error) throw tip;
        // 末尾だけが同じ参照も、git は返す
        return [`${"f".repeat(40)}\trefs/other/refs/heads/feat`, ...(tip === null ? [] : [`${tip}\trefs/heads/feat`])];
      },
      run: async (args) => {
        network.push(args);
        throw new Error("取り寄せられません");
      },
    };
    const run = createRemoteBranchCheck({
      apiOf: (repo) => ({
        graphql: async <T,>(_query: string, vars: Record<string, unknown>) => {
          asked.push({ repo, vars });
          return (await (typeof answer === "function" ? (answer as () => Promise<unknown>)() : answer)) as T;
        },
      }),
      remoteGit: () => net,
      remotes: async (repo) => (await readGitHubRemotes(repo)).remotes,
      linked: async () => linked ?? null,
    });
    return run({ repo_path: dir } as Project, { remote: "origin", branch: "feat" }, signal);
  };
  const verdict = async (w?: World): Promise<RemoteVerdict> => remoteVerdict({ ...(await check(w)).facts, branch: "feat", tracked: false });
  return { dir, git, asked, network, check, verdict };
}

test("全部を聞けて、マージされたときのままなら消せる。同じ名前の別の参照・ほかの fork の PR・消えた fork の PR は数えない", async () => {
  const { verdict, network } = world();
  assert.deepEqual(await verdict(), { kind: "deletable", tip: TIP, pr: 7 });
  assert.deepEqual(network[0].slice(-3), ["ls-remote", "git@github.com:me/app.git", "refs/heads/feat"]);
  const others = home({ open: page([pr(8, TIP, "other/app"), pr(9, TIP, null)]), merged: page([pr(6, TIP, "other/app")]) });
  assert.deepEqual(await verdict({ answer: { home: others } }), { kind: "not_merged" });
  assert.deepEqual(await verdict({ answer: { home: home({ open: page([pr(8)]) }) } }), { kind: "open", prs: [8] });
  assert.deepEqual(await verdict({ answer: { home: home({ base: { nodes: [{ number: 3 }] } }) } }), { kind: "base_of", prs: [3] });
  assert.deepEqual(await verdict({ tip: null, answer: { home: home({ merged: page() }) } }), { kind: "never_pushed" });
});

test("保護: 消すことを禁じる規則があれば消せない（ブランチの保護・管理者でない人に見える分・ルールセット・読むだけのロック）。ほかの規則だけなら消せる", async () => {
  const { verdict } = world();
  const withRules = (patch: object) => verdict({ answer: { home: home({ ref: rules(patch) }) } });
  for (const patch of [
    { branchProtectionRule: { allowsDeletions: false, lockBranch: false } },
    { branchProtectionRule: { allowsDeletions: true, lockBranch: true } },
    { refUpdateRule: { allowsDeletions: false } },
    { rules: page([{ type: "PULL_REQUEST" }, { type: "DELETION" }], true) },
    { rules: page([{ type: "LOCK_BRANCH" }]) },
  ]) {
    assert.deepEqual(await withRules(patch), { kind: "protected" }, JSON.stringify(patch));
  }
  const allowed = { branchProtectionRule: { allowsDeletions: true, lockBranch: false }, refUpdateRule: { allowsDeletions: true }, rules: page([{ type: "PULL_REQUEST" }]) };
  assert.equal((await withRules(allowed)).kind, "deletable");
  // 続きに「消せない」があるかもしれない
  assert.equal((await withRules({ rules: page([{ type: "PULL_REQUEST" }], true) })).kind, "unknown");
  // ブランチがあるのに規則を読めなければ、付いていないとは決めない
  assert.equal((await withRules({ rules: null })).kind, "unknown");
  assert.equal((await verdict({ answer: { home: home({ ref: null }) } })).kind, "unknown");
  // GitHub 側にもうなければ、規則もない
  assert.equal((await verdict({ tip: null, answer: { home: home({ ref: null }) } })).kind, "deleted");
});

test("聞けなかったものを「ない」にしない: つながらない・一部だけの答え・見えないリポジトリ・続きのページ・時間切れ", async () => {
  const { verdict } = world();
  const unknown = async (w: World) => {
    const v = await verdict(w);
    assert.equal(v.kind, "unknown", JSON.stringify(v));
    return v.kind === "unknown" ? v.reason : "";
  };
  assert.match(await unknown({ tip: new Error("つながりません") }), /つながりません/);
  assert.match(await unknown({ answer: async () => Promise.reject(new GitHubPartialAnswer("一部が見えません", { home: home() })) }), /一部が見えません/);
  assert.match(await unknown({ answer: { home: null } }), /見つからないか、このアカウントには見えません/);
  assert.match(await unknown({ answer: { home: home({ open: page([], true) }) } }), /多すぎて/);
  assert.match(await unknown({ answer: { home: home({ merged: page([pr(7)], true) }) } }), /多すぎて/);
  const stop = new AbortController();
  const late = unknown({ answer: () => new Promise(() => undefined), signal: stop.signal });
  stop.abort();
  assert.match(await late, /時間内に答えがありませんでした/);
});

test("fork: 元のリポジトリへ出した PR も見る。元が見えなければ確かめられない。連携先が別なら、そこも見る", async () => {
  const { verdict, asked } = world();
  const empty = { open: page(), merged: page() };
  const toParent = home({ ...empty, isFork: true, parent: pulls("up/app", page([pr(20)])) });
  assert.deepEqual(await verdict({ answer: { home: toParent } }), { kind: "open", prs: [20] });
  assert.equal((await verdict({ answer: { home: home({ isFork: true, parent: null }) } })).kind, "unknown");

  const linked: GitHubTarget = { host: "github.com", repo: "team/app", headOwner: "me" };
  assert.deepEqual(await verdict({ linked, answer: { home: home(empty), linked: pulls("team/app", page(), page([pr(31)])) } }), { kind: "deletable", tip: TIP, pr: 31 });
  assert.deepEqual(asked.at(-1), { repo: "me/app", vars: { owner: "me", name: "app", branch: "feat", ref: "refs/heads/feat", linkedOwner: "team", linkedName: "app" } });
  assert.equal((await verdict({ linked, answer: { home: home(), linked: null } })).kind, "unknown");
  // 連携先が同じリポジトリなら、重ねて聞かない
  await verdict({ linked: { ...linked, repo: "Me/App" } });
  assert.deepEqual(asked.at(-1)?.vars, { owner: "me", name: "app", branch: "feat", ref: "refs/heads/feat" });
});

test("確かめる相手はプッシュ用の URL で決める。2 つ以上ある・GitHub でなければ確かめられない。GitHub を使っていなければ何も出さない", async () => {
  const { git, verdict, asked, network } = world();
  git("remote", "set-url", "--push", "origin", "https://github.com/work/app.git");
  await verdict({ answer: { home: home({ nameWithOwner: "work/app" }) } });
  assert.deepEqual([asked.at(-1)?.vars.owner, network.at(-1)?.at(-2)], ["work", "https://github.com/work/app.git"]);
  git("remote", "set-url", "--add", "--push", "origin", "git@github.com:me/app.git");
  const before = asked.length;
  const two = await verdict();
  assert.ok(two.kind === "unknown" && /プッシュ用の URL が 2 つ/.test(two.reason));
  assert.equal(asked.length, before, "決められなければ聞かない");

  git("remote", "remove", "origin");
  git("remote", "add", "origin", "/tmp/not-github.git");
  assert.deepEqual(await verdict(), { kind: "none" });
  git("remote", "add", "hub", "git@github.com:me/app.git");
  assert.equal((await verdict()).kind, "unknown");
});

test("merged_heads: 手元で読めるコミットだけを返し、なければ PR の参照を取り寄せる（取り寄せられなくても判定は変えない）", async () => {
  const { git, check, network } = world();
  const here = git("rev-parse", "HEAD").trim();
  const { facts, merged_heads } = await check({ answer: { home: home({ merged: page([pr(7), pr(5, here)]) }) } });
  assert.deepEqual(merged_heads, [here]);
  assert.ok(facts.merged.ok && facts.merged.value.length === 2);
  const fetches = network.filter((args) => args.includes("fetch"));
  assert.equal(fetches.length, 1);
  assert.deepEqual(fetches[0].slice(-2), ["git@github.com:me/app.git", "refs/pull/7/head"]);
  assert.ok(fetches[0].includes("--no-write-fetch-head"));
});
