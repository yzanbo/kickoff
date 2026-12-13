// ACP の CLI をまるごと包む砂場（sandbox-exec）の決まりを作る純粋関数
import { test } from "vitest";
import assert from "node:assert/strict";
import type { SandboxPlan } from "@/features/ai/core/providers/types";
import { sbplString, seatbeltArgs, seatbeltPolicy, seatbeltProfile, seatbeltProtected, seatbeltReadable, seatbeltWritable } from "./sandbox";

const plan = (patch: Partial<SandboxPlan> = {}): SandboxPlan => ({
  writableDirs: ["/w", "/notes", "/private/tmp"],
  readOnlyDirs: ["/kickoff/uploads"],
  unsandboxedCommands: ["brew install:*"],
  proxyPort: null,
  deniedReadDirs: ["/notes/_ai-hidden"],
  ...patch,
});
const own = ["/Users/u/.gemini", "/Users/u/Library/Caches"];

test("決まり: 書ける場所は Kickoff の一覧・OS の一時フォルダと /dev・CLI の置き場。守る置き場・書かせない場所・見せない場所は後から止める", () => {
  const policy = seatbeltPolicy(plan({ commandTempDir: "/w/.kickoff-tmp" }), { ownDirs: own, planMode: false });
  const { protectedPlaces, ...rest } = policy;
  assert.deepEqual(rest, {
    writable: ["/w", "/notes", "/private/tmp", "/w/.kickoff-tmp", "/private/var/folders", "/dev", ...own],
    ownConfig: [],
    readOnly: ["/kickoff/uploads"],
    deniedRead: ["/notes/_ai-hidden"],
    store: null,
  });
  // 守る置き場は書ける場所（作業場所の一覧と一時ファイルの置き場）の直下。中の書ける場所はサブエージェントのワークツリーと CLI の置き場
  assert.deepEqual(protectedPlaces.paths.slice(0, 5), ["/w/.claude", "/w/.mcp.json", "/w/.codex", "/w/.agents", "/w/.gemini"]);
  assert.deepEqual(protectedPlaces.except, ["/w/.claude/worktrees", "/notes/.claude/worktrees", "/private/tmp/.claude/worktrees", "/w/.kickoff-tmp/.claude/worktrees", ...own]);
  const lines = seatbeltProfile(policy).split("\n");
  assert.deepEqual(lines.slice(0, 4), [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    '(allow file-write* (subpath "/w") (subpath "/notes") (subpath "/private/tmp") (subpath "/w/.kickoff-tmp") (subpath "/private/var/folders") (subpath "/dev") (subpath "/Users/u/.gemini") (subpath "/Users/u/Library/Caches"))',
  ]);
  assert.ok(lines[4].startsWith('(deny file-write* (subpath "/w/.claude") (subpath "/w/.mcp.json")'), lines[4]);
  assert.ok(lines[5].startsWith('(allow file-write* (subpath "/w/.claude/worktrees")'), lines[5]);
  // 守る置き場の上のフォルダは、名前の付け替え・削除・作り直しを止める（/w/.kickoff-tmp のような書ける場所の中の作業場所の上も）
  assert.equal(lines[6], '(deny file-write-unlink file-write-create (literal "/w") (literal "/notes") (literal "/private/tmp") (literal "/private") (literal "/w/.kickoff-tmp"))');
  assert.deepEqual(lines.slice(7), ['(deny file-write* (subpath "/kickoff/uploads"))', '(deny file-read* file-write* (subpath "/notes/_ai-hidden"))']);
});

test("守る置き場: 書ける場所の直下の 3 つの AI の設定の置き場と書ける .git のフック・設定は書けない（承認しても書けない）。サブエージェントのワークツリーと CLI 自身の置き場は中でも書ける", () => {
  const policy = seatbeltPolicy(plan({ writableDirs: ["/w", "/repo/.git", "/Users/u"] }), { ownDirs: own, planMode: false });
  for (const p of ["/w/.claude/settings.json", "/w/.mcp.json", "/w/.codex/config.toml", "/w/.agents/hooks.json", "/w/.gemini/settings.json", "/repo/.git/hooks/pre-commit", "/repo/.git/config", "/Users/u/.codex/config.toml"]) {
    assert.equal(seatbeltWritable(policy, p), false, p);
    assert.equal(seatbeltProtected(policy, p), true, p);
  }
  for (const p of ["/w/.claude/worktrees/x/a.ts", "/w/src/a.ts", "/w/.mcp.json.bak", "/repo/.git/objects/ab", "/Users/u/.gemini/antigravity-cli/brain/a.md"]) {
    assert.equal(seatbeltWritable(policy, p), true, p);
    assert.equal(seatbeltProtected(policy, p), false, p);
  }
  // 砂場は macOS の既定のディスクと同じく大文字・小文字（と同じ名前になる ſ）を区別しないので、字面だけが違う書き方も同じ場所
  for (const p of ["/w/.CODEX/config.toml", "/w/.Agents/hooks.json", "/w/.agent\u017f/hooks.json", "/repo/.GIT/HOOKS/pre-commit"]) assert.equal(seatbeltProtected(policy, p), true, p);
  for (const p of ["/w/.Claude/Worktrees/x/a.ts", "/w/.codexx/a"]) assert.equal(seatbeltProtected(policy, p), false, p);
  // 計画モードはもともと作業場所に書けないので並べない
  assert.deepEqual(seatbeltPolicy(plan(), { ownDirs: own, planMode: true }).protectedPlaces.paths, []);
});

test("守る置き場の上のフォルダ: 書ける場所の中にある作業場所でも、上のフォルダの名前を変えて守る置き場の外で書いてから戻せない", () => {
  const lines = seatbeltProfile(seatbeltPolicy(plan({ writableDirs: ["/t/p", "/t"] }), { ownDirs: [], planMode: false })).split("\n");
  assert.ok(lines.includes('(deny file-write-unlink file-write-create (literal "/t/p") (literal "/t"))'), lines.join("\n"));
  // 守る置き場がなければ（計画モード）付けない
  assert.ok(!seatbeltProfile(seatbeltPolicy(plan(), { ownDirs: own, planMode: true })).includes("file-write-unlink"));
});

test("CLI の設定: CLI の置き場の中でも、権限の規則・フックなどの CLI の設定は書けない（CLI の置き場を許した後に止める。計画モードでも、作業場所がホームフォルダでも）", () => {
  const ownConfig = ["/Users/u/.gemini/antigravity-cli/settings.json", "/Users/u/.gemini/config"];
  for (const [planMode, writableDirs] of [[false, ["/w"]], [false, ["/w", "/Users/u"]], [true, ["/w"]]] as const) {
    const policy = seatbeltPolicy(plan({ writableDirs: [...writableDirs] }), { ownDirs: own, ownConfig, planMode });
    const label = `planMode=${planMode} ${writableDirs.join(",")}`;
    for (const p of ["/Users/u/.gemini/antigravity-cli/settings.json", "/Users/u/.gemini/config/hooks.json", "/Users/u/.gemini/config/projects/p.json", "/Users/u/.gemini/config"]) {
      assert.equal(seatbeltWritable(policy, p), false, `${label} ${p}`);
      assert.equal(seatbeltProtected(policy, p), true, `${label} ${p}`);
    }
    // 砂場と同じく、字面だけが違う書き方も同じ場所
    assert.equal(seatbeltProtected(policy, "/Users/u/.GEMINI/Config/mcp_config.json"), true, label);
    // CLI が会話で書く場所（会話の記録など）と、名前の頭が同じだけの場所は書ける
    for (const p of ["/Users/u/.gemini/antigravity-cli/brain/a.md", "/Users/u/.gemini/antigravity-cli/settings.json.bak", "/Users/u/.gemini/configs/a"]) {
      assert.equal(seatbeltWritable(policy, p), true, `${label} ${p}`);
      assert.equal(seatbeltProtected(policy, p), false, `${label} ${p}`);
    }
    const lines = seatbeltProfile(policy).split("\n");
    const deny = lines.indexOf('(deny file-write* (subpath "/Users/u/.gemini/antigravity-cli/settings.json") (subpath "/Users/u/.gemini/config"))');
    const lastAllow = Math.max(...lines.map((l, i) => (l.startsWith("(allow file-write* ") ? i : -1)));
    assert.ok(deny > lastAllow, `${label}\n${lines.join("\n")}`);
    // 上のフォルダの名前を変えて止める場所の外で書いてから戻す道も止める
    const ancestors = lines.find((l) => l.startsWith("(deny file-write-unlink file-write-create "));
    for (const dir of ["/Users/u/.gemini/antigravity-cli", "/Users/u/.gemini"]) assert.ok(ancestors?.includes(`(literal "${dir}")`), `${label} ${dir}\n${ancestors}`);
  }
  // 計画モードで守る置き場がなくても、CLI の設定の上のフォルダは止める
  const planning = seatbeltProfile(seatbeltPolicy(plan(), { ownDirs: own, ownConfig, planMode: true })).split("\n");
  assert.ok(planning.includes('(deny file-write-unlink file-write-create (literal "/Users/u/.gemini/antigravity-cli") (literal "/Users/u/.gemini") (literal "/Users/u") (literal "/Users"))'), planning.join("\n"));
});

test("計画モード: 書けるのは CLI の置き場と一時フォルダだけ（作業場所・ノートフォルダは書かせない）", () => {
  const policy = seatbeltPolicy(plan(), { ownDirs: own, planMode: true });
  assert.deepEqual(policy.writable, ["/private/tmp", "/private/var/folders", "/dev", ...own]);
  assert.equal(seatbeltWritable(policy, "/w/a.ts"), false);
  assert.equal(seatbeltWritable(policy, "/Users/u/.gemini/antigravity-cli/brain/plan.md"), true);
  assert.equal(seatbeltWritable(policy, "/notes/_ai-hidden/x.md"), false);
});

test("書けるか: 書ける場所の中だけ。書かせない場所・見せない場所は中でも書けない", () => {
  const policy = seatbeltPolicy(plan({ readOnlyDirs: ["/private/tmp/user-project"] }), { ownDirs: own, planMode: false });
  assert.equal(seatbeltWritable(policy, "/w/src/a.ts"), true);
  assert.equal(seatbeltWritable(policy, "/w"), true);
  assert.equal(seatbeltWritable(policy, "/wx/a.ts"), false, "名前の頭が同じだけのフォルダは外");
  assert.equal(seatbeltWritable(policy, "/Users/u/.zshrc"), false);
  assert.equal(seatbeltWritable(policy, "/private/tmp/user-project/a.ts"), false);
  assert.equal(seatbeltWritable(policy, "/private/tmp/other.txt"), true);
  assert.equal(seatbeltWritable(policy, "/notes/_ai-hidden/secret.md"), false);
});

// 保存先を書ける一時フォルダの中に置く（開発版の dev:fixture と同じ形。書ける場所の中でも保存先の止めが勝つことを見る）
const storePlan = (patch: Partial<SandboxPlan> = {}) =>
  plan({
    readOnlyDirs: ["/private/tmp/kf/uploads"],
    store: { dir: "/private/tmp/kf", readable: ["/private/tmp/kf/bin", "/private/tmp/kf/uploads"], writable: ["/private/tmp/kf/trash"] },
    ...patch,
  });

test("保存先: 書ける場所を許した後に読みも書きも止め、その後で例外（読むだけ → 読み書き）を戻し、書かせない場所・見せない場所はさらに後で止める（Seatbelt は後の規則が勝つ）", () => {
  const lines = seatbeltProfile(seatbeltPolicy(storePlan(), { ownDirs: own, planMode: false })).split("\n");
  const at = (line: string) => {
    const i = lines.indexOf(line);
    assert.ok(i >= 0, `${line} がない:\n${lines.join("\n")}`);
    return i;
  };
  const allowWrite = lines.findIndex((l) => l.startsWith("(allow file-write* "));
  const storeDeny = at('(deny file-read* file-write* (subpath "/private/tmp/kf"))');
  const readable = at('(allow file-read* (subpath "/private/tmp/kf/bin") (subpath "/private/tmp/kf/uploads"))');
  const writable = at('(allow file-read* file-write* (subpath "/private/tmp/kf/trash"))');
  const readOnly = at('(deny file-write* (subpath "/private/tmp/kf/uploads"))');
  const hidden = at('(deny file-read* file-write* (subpath "/notes/_ai-hidden"))');
  assert.ok(allowWrite < storeDeny && storeDeny < readable && readable < writable && writable < readOnly && readOnly < hidden, lines.join("\n"));
});

test("保存先: DB・token・控えの置き場は書ける一時フォルダの中でも読めず書けない。添付・kickoff-trash は読むだけ、ゴミ箱は読み書きできる", () => {
  const policy = seatbeltPolicy(storePlan(), { ownDirs: own, planMode: false });
  for (const p of ["/private/tmp/kf/kickoff.db", "/private/tmp/kf/token", "/private/tmp/kf/file-snapshots/a", "/private/tmp/kf"]) {
    assert.equal(seatbeltReadable(policy, p), false, p);
    assert.equal(seatbeltWritable(policy, p), false, p);
  }
  for (const p of ["/private/tmp/kf/uploads/a.png", "/private/tmp/kf/bin/kickoff-trash"]) {
    assert.equal(seatbeltReadable(policy, p), true, p);
    assert.equal(seatbeltWritable(policy, p), false, p);
  }
  assert.equal(seatbeltReadable(policy, "/private/tmp/kf/trash/1/a.txt"), true);
  assert.equal(seatbeltWritable(policy, "/private/tmp/kf/trash/1/a.txt"), true);
  // 保存先の外の一時フォルダは、これまでどおり読み書きできる
  assert.equal(seatbeltWritable(policy, "/private/tmp/kfx/a.txt"), true);
  // 計画モードはゴミ箱も読むだけ
  const planning = seatbeltPolicy(storePlan(), { ownDirs: own, planMode: true });
  assert.deepEqual(planning.store, { dir: "/private/tmp/kf", readable: ["/private/tmp/kf/bin", "/private/tmp/kf/uploads", "/private/tmp/kf/trash"], writable: [] });
  assert.equal(seatbeltReadable(planning, "/private/tmp/kf/trash/1/a.txt"), true);
  assert.equal(seatbeltWritable(planning, "/private/tmp/kf/trash/1/a.txt"), false);
  assert.ok(!seatbeltProfile(planning).includes("(allow file-read* file-write*"));
});

test("決まりの文字列: \\ と \" は \\ を付けて書き、制御文字のパスは決まりを作らずに失敗にする", () => {
  assert.equal(sbplString('/a "b"\\c'), '"/a \\"b\\"\\\\c"');
  assert.equal(sbplString("/日本語 のフォルダ"), '"/日本語 のフォルダ"');
  assert.throws(() => sbplString("/a\nb"), /砂場の決まりに書けない文字/);
  assert.throws(() => seatbeltProfile({ writable: ["/a\u0000"], protectedPlaces: { paths: [], except: [] }, ownConfig: [], readOnly: [], deniedRead: [], store: null }), /砂場の決まりに書けない文字/);
});

test("起動の引数: sandbox-exec -p <決まり> <CLI の実体> <CLI の引数>", () => {
  assert.deepEqual(seatbeltArgs("(version 1)", "/opt/agy", ["acp", "--process-per-session"]), ["-p", "(version 1)", "/opt/agy", "acp", "--process-per-session"]);
});
