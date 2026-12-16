// Codex の形に直す純粋関数
import { test } from "vitest";
import assert from "node:assert/strict";
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import { turnParams } from "@/features/ai/core/providers/testing/contract";
import { appServerLaunch, codexEffort, codexFilesystem, codexPermissions as permissionsNamed, forkConfig, mcpServerOverrides, newCodexProfileName, permissionsActive, threadOverrides as overridesNamed, turnInput, CODEX_MCP_TOOL_TIMEOUT_S } from "./config";
import { changeAsTool, diffEdits } from "./items";
import { askLightDefault, askModelOf, codexAskEffort, creditsNoteOf, toModelOptions } from "./catalog";
import { turnResult } from "./turn";
import type { CodexModel } from "./protocol";

const params = (extra: Partial<ProviderTurnParams> = {}) => turnParams({ systemPrompt: "文脈", tools: [], ...extra });
/** 確かめで使う権限プロファイルの名前（本物は実行ごとに newCodexProfileName） */
const NAME = "kickoff-test";
const threadOverrides = (p: ProviderTurnParams) => overridesNamed(p, NAME);
const codexPermissions = (p: ProviderTurnParams) => permissionsNamed(p, NAME);

test("推論の深さ: 名前はそのまま（max・ultra・persistent も）。モデルが持たなければ持つ中に寄せ、一覧が分からなければそのまま。null は指定しない", () => {
  const astra = ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"];
  const luna = ["low", "medium", "high", "xhigh", "max"];
  assert.equal(codexEffort(null, astra), null);
  assert.equal(codexEffort("high", astra), "high");
  assert.equal(codexEffort("max", astra), "max");
  assert.equal(codexEffort("persistent", astra), "persistent");
  assert.equal(codexEffort("persistent", luna), "max");
  assert.equal(codexEffort("ultra", []), "ultra");
});

test("AI の操作ツール: mcp_servers.<名前> に URL・鍵の見出し・長い待ち時間・聞かずに使わせるツールの approve を入れる", () => {
  const tools = [{ name: "kickoff_chat", url: "http://127.0.0.1:1/mcp/kickoff_chat", headers: { Authorization: "Bearer k" }, autoAllow: ["list_family_chats"] }];
  const over = mcpServerOverrides(tools, "default");
  assert.deepEqual(over["mcp_servers.kickoff_chat"], {
    url: "http://127.0.0.1:1/mcp/kickoff_chat",
    http_headers: { Authorization: "Bearer k" },
    tool_timeout_sec: CODEX_MCP_TOOL_TIMEOUT_S,
    default_tools_approval_mode: "prompt",
    tools: { list_family_chats: { approval_mode: "approve" } },
  });
  assert.equal((mcpServerOverrides(tools, "auto")["mcp_servers.kickoff_chat"] as { default_tools_approval_mode: string }).default_tools_approval_mode, "approve");
});

/** Kickoff の権限プロファイル（config の上書きの permissions.<名前>） */
const profileOf = (config: Record<string, unknown> | null | undefined) => config?.[`permissions.${NAME}`] as { extends: string; network: { enabled: boolean }; filesystem: Record<string, string> };
/** 書けるフォルダの直下で読むだけにする場所（古い指定の workspace-write と同じ .git・.aws と、3 つの AI の設定の置き場） */
const protectedOf = (root: string) => Object.fromEntries([".git", ".aws", ".claude", ".mcp.json", ".codex", ".agents", ".gemini"].map((d) => [`${root}/${d}`, "read"]));

test("砂場と上書き: 渡した名前の権限プロファイルを選び、承認は on-request で守りは PreToolUse のフック、システムプロンプトは developer_instructions", () => {
  const sandbox = { writableDirs: ["/note"], readOnlyDirs: ["/ref"], unsandboxedCommands: [], proxyPort: null };
  const over = threadOverrides(params({ sandbox: sandbox, model: "gpt-x" }));
  assert.equal(over.approvalPolicy, "on-request");
  // 承認の頼みはいつも Kickoff に回す（リポジトリの .codex/config.toml の approvals_reviewer = "auto_review" に勝たせる）
  assert.equal(over.approvalsReviewer, "user");
  // 古い指定（sandbox・sandbox_workspace_write）は渡さない（権限プロファイルと一緒には使えない）
  assert.equal(over.permissions, NAME);
  assert.equal((over as Record<string, unknown>).sandbox, undefined);
  assert.equal(over.config?.default_permissions, NAME);
  assert.ok(!Object.keys(over.config ?? {}).some((key) => key.startsWith("sandbox_workspace_write")));
  assert.deepEqual(profileOf(over.config), { extends: ":workspace", network: { enabled: true }, filesystem: { ...protectedOf("/w"), ...protectedOf("/note"), "/note": "write", "/ref": "read" } });
  // 守りのフック（Bash と apply_patch）と、フックの URL・鍵を AI のコマンドから外す
  assert.equal(over.config?.["features.hooks"], true);
  assert.equal((over.config?.["hooks.PreToolUse"] as { matcher: string }[])[0].matcher, "^(Bash|apply_patch)$");
  assert.deepEqual(over.config?.["shell_environment_policy.exclude"], ["KICKOFF_CODEX_HOOK_URL", "KICKOFF_CODEX_HOOK_TOKEN"]);
  // 作業フォルダの信頼をこちらから伝える（Codex が利用者の config.toml に書き足さないように。パスの「.」で区切らない入れ子）
  assert.deepEqual(threadOverrides(params({ cwd: "/w/my.app" })).config?.projects, { "/w/my.app": { trust_level: "trusted" } });
  assert.equal(over.developerInstructions, "文脈");
  assert.equal(over.config?.["shell_environment_policy.ignore_default_excludes"], undefined);
  assert.equal(threadOverrides(params({ auth: { mode: "api_key", apiKey: "k" } })).config?.["shell_environment_policy.ignore_default_excludes"], false);
  // 既定で切れている計画のツール（update_plan）を threadOverrides・forkConfig の両方で有効にする
  assert.equal(over.config?.["tools.update_plan.enabled"], true);
  assert.equal(forkConfig("/w", {})["tools.update_plan.enabled"], true);
});

test("ファイルの扱い: 書けるフォルダの .git などは read・書けるフォルダは write・その中の書かせないフォルダは read・AI に見せないノートは deny（後のものが勝つ）", () => {
  const sandbox = {
    // 共有の .git（/w/.git）は書けるフォルダに入っているので、作業場所の .git も書ける（いまと同じ）
    writableDirs: ["/w", "/w/.git", "/notes"],
    readOnlyDirs: ["/notes/uploads"],
    unsandboxedCommands: [],
    proxyPort: null,
    // 書けるフォルダの中にあっても読ませない
    deniedReadDirs: ["/notes/secret", "/kickoff/_ai-hidden"],
  };
  const files = codexFilesystem(params({ sandbox }));
  assert.equal(files["/w/.git"], "write");
  // 書ける .git の中でも、フックと設定は読むだけ（git を動かしたときに砂場の外で動くため）。ほか（objects・refs・index）は書ける
  assert.equal(files["/w/.git/hooks"], "read");
  assert.equal(files["/w/.git/config"], "read");
  assert.equal(files["/w/.git/objects"], undefined);
  assert.equal(files["/w/.codex"], "read");
  assert.equal(files["/notes/.agents"], "read");
  assert.equal(files["/notes"], "write");
  assert.equal(files["/notes/uploads"], "read");
  assert.equal(files["/notes/secret"], "deny");
  assert.equal(files["/kickoff/_ai-hidden"], "deny");
  // 計画モードは書く場所を足さず、読ませない場所だけ（:read-only をもとに）
  const plan = codexPermissions(params({ sandbox, permissionMode: "plan" }));
  assert.equal(plan.profile, NAME);
  assert.deepEqual(plan.config[`permissions.${NAME}`], { extends: ":read-only", network: { enabled: true }, filesystem: { "/notes/secret": "deny", "/kickoff/_ai-hidden": "deny" } });
  // 砂場の一覧がなければ（砂場を起こせない OS）作業場所だけ
  assert.deepEqual(codexFilesystem(params()), protectedOf("/w"));
});

test("ワークツリー: 作業場所の外にある共有の .git も、フックと設定だけは読むだけにする（深い指定が書けるフォルダに勝つ）", () => {
  const sandbox = { writableDirs: ["/wt/feature", "/repo/.git", "/repo/.claude/worktrees"], readOnlyDirs: [], unsandboxedCommands: [], proxyPort: null };
  const files = codexFilesystem(params({ cwd: "/wt/feature", sandbox }));
  assert.equal(files["/repo/.git"], "write");
  assert.equal(files["/repo/.git/hooks"], "read");
  assert.equal(files["/repo/.git/config"], "read");
  // .git という名前でない書けるフォルダには足さない
  assert.equal(files["/repo/.claude/worktrees/hooks"], undefined);
  // サブエージェントのワークツリーは、.claude より深い write が勝つので書ける
  assert.equal(files["/repo/.claude/worktrees"], "write");
  // 計画モードはもともと書けない
  assert.equal(codexFilesystem(params({ cwd: "/wt/feature", sandbox, permissionMode: "plan" }))["/repo/.git/hooks"], undefined);
});

test("保存先: 丸ごと deny にし、中の例外は深い指定で戻す（Codex はより深い指定が勝つ）。書ける一時フォルダの中にあっても止まり、計画モードは例外も読むだけ", () => {
  const store = { dir: "/private/tmp/kf", readable: ["/private/tmp/kf/bin", "/private/tmp/kf/uploads"], writable: ["/private/tmp/kf/trash"] };
  const sandbox = {
    writableDirs: ["/note", "/private/tmp", "/private/tmp/kf/trash"],
    readOnlyDirs: ["/private/tmp/kf/uploads"],
    unsandboxedCommands: [],
    proxyPort: null,
    deniedReadDirs: ["/private/tmp/kf/_ai-hidden"],
    store,
  };
  const files = codexFilesystem(params({ sandbox }));
  assert.equal(files["/private/tmp"], "write");
  assert.equal(files["/private/tmp/kf"], "deny");
  assert.equal(files["/private/tmp/kf/bin"], "read");
  assert.equal(files["/private/tmp/kf/uploads"], "read");
  assert.equal(files["/private/tmp/kf/trash"], "write");
  assert.equal(files["/private/tmp/kf/_ai-hidden"], "deny");
  // 例外はどれも保存先より深い場所なので、保存先の deny に勝つ
  for (const dir of [...store.readable, ...store.writable]) assert.ok(dir.startsWith(`${store.dir}/`), dir);
  const plan = profileOf(codexPermissions(params({ sandbox, permissionMode: "plan" })).config).filesystem;
  assert.deepEqual(plan, {
    "/private/tmp/kf": "deny",
    "/private/tmp/kf/bin": "read",
    "/private/tmp/kf/uploads": "read",
    "/private/tmp/kf/trash": "read",
    "/private/tmp/kf/_ai-hidden": "deny",
  });
});

test("場所に「.」があっても割れないよう、プロファイルを表ごと 1 つのキーで渡す", () => {
  const hidden = "/Users/u/Library/Application Support/Kickoff/_ai-hidden";
  const sandbox = { writableDirs: ["/Users/u/my.app/notes"], readOnlyDirs: [], unsandboxedCommands: [], proxyPort: null, deniedReadDirs: [hidden, "/Users/u/.config/secret.d"] };
  const config = threadOverrides(params({ sandbox })).config ?? {};
  // config のキーは点区切りで読まれるので、場所はキーに入れず値の表の中に置く
  assert.ok(!Object.keys(config).some((key) => key.includes("my.app") || key.includes("secret.d")));
  const files = profileOf(config).filesystem;
  assert.equal(files["/Users/u/my.app/notes"], "write");
  assert.equal(files["/Users/u/.config/secret.d"], "deny");
  assert.equal(files[hidden], "deny");
});

test("共通のチャットで一時フォルダに置いた利用者のプロジェクトがあれば、一時フォルダを書ける場所から外し、コマンドの一時ファイルを作業場所の置き場に向ける", () => {
  // 砂場の一覧には一時フォルダの実体（/private/tmp・$TMPDIR）も書けるフォルダとして入っている。書かせないフォルダを中に持つ /private/tmp は渡さない
  const sandbox = { writableDirs: ["/note", "/private/tmp", "/private/var/folders/x/T"], readOnlyDirs: ["/private/tmp/alpha"], unsandboxedCommands: [], proxyPort: null, commandTempDir: "/w/.kickoff-tmp" };
  const over = threadOverrides(params({ sandbox, env: { GH_TOKEN: "g" } }));
  const files = profileOf(over.config).filesystem;
  assert.equal(files["/private/tmp"], undefined);
  assert.equal(files["/private/var/folders/x/T"], "write");
  assert.equal(files["/private/tmp/alpha"], "read");
  // /tmp と $TMPDIR は読むだけ（古い指定の exclude_slash_tmp・exclude_tmpdir_env_var と同じ）
  assert.equal(files[":slash_tmp"], "read");
  assert.equal(files[":tmpdir"], "read");
  assert.deepEqual(over.config?.["shell_environment_policy.set"], { GH_TOKEN: "g", TMPDIR: "/w/.kickoff-tmp", TMPPREFIX: "/w/.kickoff-tmp/zsh" });
  // 置き場がなければ（プロジェクトのチャット・ふつうの置き場所）これまでどおり一時フォルダを書ける
  const plain = threadOverrides(params({ sandbox: { ...sandbox, commandTempDir: null } }));
  const plainFiles = profileOf(plain.config).filesystem;
  assert.equal(plainFiles[":slash_tmp"], undefined);
  assert.equal(plainFiles["/private/tmp"], "write");
  assert.equal(plain.config?.["shell_environment_policy.set"], undefined);
  // 計画モード・砂場オフは変えない
  assert.equal(profileOf(threadOverrides(params({ sandbox, permissionMode: "plan" })).config).extends, ":read-only");
  assert.equal(threadOverrides(params({ sandbox, sandboxOff: true })).permissions, ":danger-full-access");
});

test("利用者が選んだ砂場オフは組み込みの :danger-full-access。計画モードは読むだけを維持する", () => {
  const off = threadOverrides(params({ sandboxOff: true, permissionMode: "auto", sandbox: { writableDirs: [], readOnlyDirs: [], unsandboxedCommands: [], proxyPort: null, deniedReadDirs: ["/secret"] } }));
  assert.equal(off.permissions, ":danger-full-access");
  assert.equal(off.config?.default_permissions, ":danger-full-access");
  assert.equal(off.config?.[`permissions.${NAME}`], undefined);
  const plan = threadOverrides(params({ sandboxOff: true, permissionMode: "plan" }));
  assert.equal(plan.permissions, NAME);
  assert.equal(profileOf(plan.config).extends, ":read-only");
  assert.equal(threadOverrides(params()).permissions, NAME);
});

test("権限プロファイルの名前: 実行ごとに推し量れない名前にする（リポジトリの .codex/config.toml が同じ名前の [permissions.<名前>] で中身を混ぜられないように）", () => {
  const a = newCodexProfileName();
  const b = newCodexProfileName();
  assert.notEqual(a, b);
  assert.match(a, /^kickoff-[0-9a-f-]{36}$/);
  // 決まった名前（前の kickoff）は使わない。: で始まる名前は Codex の組み込みに取っておかれている
  assert.notEqual(a, "kickoff");
  assert.equal(overridesNamed(params(), a).permissions, a);
  assert.ok(overridesNamed(params(), a).config?.[`permissions.${a}`]);
});

test("権限プロファイルが効いたかの確かめ: Kickoff の砂場を頼んだときだけ、応答の activePermissionProfile が頼んだ名前かを見る", () => {
  assert.equal(permissionsActive(NAME, { activePermissionProfile: { id: NAME, extends: ":workspace" } }), true);
  // 利用者・管理者の設定が勝った・応答に欄がない古い codex は効いていない扱い
  assert.equal(permissionsActive(NAME, { activePermissionProfile: { id: ":workspace", extends: null } }), false);
  // 前の決まった名前・別の実行の名前も効いていない扱い
  assert.equal(permissionsActive(NAME, { activePermissionProfile: { id: "kickoff", extends: ":workspace" } }), false);
  assert.equal(permissionsActive(NAME, { activePermissionProfile: null }), false);
  assert.equal(permissionsActive(NAME, {}), false);
  // 砂場なしは守りを弱める向きではないので見ない
  assert.equal(permissionsActive(":danger-full-access", { activePermissionProfile: null }), true);
});

test("指示: 添える文脈を先に、別の塊で", () => {
  assert.deepEqual(turnInput({ prompt: "p", turnContext: "c" }).map((i) => i.text), ["c", "p"]);
  assert.deepEqual(turnInput({ prompt: "p", turnContext: null }).map((i) => i.text), ["p"]);
});

test("起動: いつもメモリを切り、サブスクは鍵の環境変数を外し、API キーは CODEX_API_KEY と forced_login_method で渡す（起動の引数に鍵を載せない）", () => {
  const base = { PATH: "/bin", OPENAI_API_KEY: "old", CODEX_API_KEY: "old2" };
  const sub = appServerLaunch({ ...base, KICKOFF_CODEX_HOOK_TOKEN: "stale" }, { env: { GH_TOKEN: "g" } }, { url: "http://127.0.0.1:1/", token: "t" });
  assert.deepEqual(sub.args, ["app-server", "-c", "features.memories=false"]);
  // フックの URL と鍵は環境変数で渡す（起動の引数には載せない。前の値は引き継がない）
  assert.equal(sub.env.KICKOFF_CODEX_HOOK_URL, "http://127.0.0.1:1/");
  assert.equal(sub.env.KICKOFF_CODEX_HOOK_TOKEN, "t");
  assert.equal(appServerLaunch({ KICKOFF_CODEX_HOOK_TOKEN: "stale" }, {}).env.KICKOFF_CODEX_HOOK_TOKEN, undefined);
  assert.equal(sub.env.OPENAI_API_KEY, undefined);
  assert.equal(sub.env.CODEX_API_KEY, undefined);
  assert.equal(sub.env.GH_TOKEN, "g");
  const api = appServerLaunch(base, { auth: { mode: "api_key", apiKey: "sk-1" } });
  assert.equal(api.env.CODEX_API_KEY, "sk-1");
  assert.deepEqual(api.args, ["app-server", "-c", "features.memories=false", "-c", 'forced_login_method="api"']);
  assert.ok(!api.args.join(" ").includes("sk-1"));
});

test("ファイルの変更: 差分の塊ごとに old_string / new_string（Claude Code の MultiEdit の形）、足したファイルは Write", () => {
  const diff = "--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n@@ -10,1 +10,2 @@\n z\n+y\n";
  assert.deepEqual(diffEdits(diff), [
    { old_string: "a\nb\nc", new_string: "a\nB\nc" },
    { old_string: "z", new_string: "z\ny" },
  ]);
  assert.deepEqual(changeAsTool({ path: "/w/n.ts", kind: { type: "add" }, diff: "+one\n+two\n" }), { name: "Write", input: { file_path: "/w/n.ts", content: "one\ntwo" } });
  assert.equal(changeAsTool({ path: "/w/x", kind: { type: "update", move_path: null }, diff }).name, "MultiEdit");
});

const model = (extra: Partial<CodexModel>): CodexModel => ({
  id: "m",
  model: "m",
  displayName: "M",
  description: "",
  hidden: false,
  supportedReasoningEfforts: [],
  defaultReasoningEffort: "medium",
  isDefault: false,
  ...extra,
});

test("モデル: 隠すものを除き、深さは Kickoff の段階だけ。1 回だけ聞くモデルは既定と mini から選ぶ", () => {
  const models = [
    model({ model: "gpt-big", isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: "minimal", description: "" }, { reasoningEffort: "high", description: "" }] }),
    model({ model: "gpt-big-mini" }),
    model({ model: "secret", hidden: true }),
  ];
  const options = toModelOptions(models);
  assert.deepEqual(options.map((o) => o.value), ["gpt-big", "gpt-big-mini"]);
  assert.deepEqual(options[0].efforts, ["high"]);
  assert.equal(options[0].default_effort, "medium");
  assert.equal(toModelOptions([model({ defaultReasoningEffort: "" })])[0].default_effort, undefined);
  assert.equal(toModelOptions([model({ defaultReasoningEffort: "future" })])[0].default_effort, "future");
  // ファストモードは速さの区分 priority を持つモデルだけ（ほかの区分・区分なしは持たない）
  const tiers = (ids: string[]) => toModelOptions([model({ serviceTiers: ids.map((id) => ({ id, name: id, description: "" })) })])[0].supports_fast_mode;
  assert.deepEqual([tiers(["priority"]), tiers(["flex"]), tiers([])], [true, false, false]);
  assert.equal(toModelOptions([model({})])[0].supports_fast_mode, false);
  assert.deepEqual(toModelOptions([model({ supportedReasoningEfforts: ["max", "ultra", "persistent", "future"].map((reasoningEffort) => ({ reasoningEffort, description: "" })) })])[0].efforts, ["max", "ultra", "persistent"]);
  assert.deepEqual(askModelOf(models, "standard"), { model: "gpt-big", effort: "medium" });
  assert.deepEqual(askModelOf(models, "light"), { model: "gpt-big-mini", effort: "low" });
  assert.deepEqual(askModelOf([], "light"), { model: null, effort: "low" });
  // mini がなければ、説明が速い・安いと言うモデル（gpt-6-luna の形）
  const noMini = [model({ model: "gpt-6.1-sol", isDefault: true, description: "Latest workhorse model." }), model({ model: "gpt-6-luna", description: "Fast and affordable model for easier tasks." })];
  assert.deepEqual(askModelOf(noMini, "light"), { model: "gpt-6-luna", effort: "low" });
});

test("1 回問い合わせ（askDefault / codexAskEffort）: 一覧の軽量モデル・表示名・低深さを解決し、深さ一覧が空なら null を返す", () => {
  const mk = (modelName: string, displayName: string, efforts: string[], extra: Record<string, unknown> = {}) => ({
    id: modelName,
    model: modelName,
    displayName,
    description: "",
    hidden: false,
    isDefault: false,
    defaultReasoningEffort: "medium",
    supportedReasoningEfforts: efforts.map((reasoningEffort) => ({ reasoningEffort, description: "" })),
    ...extra,
  });
  const models = [
    mk("gpt-big", "GPT Big", ["low", "medium", "high"], { isDefault: true }),
    mk("gpt-mini", "GPT Mini", ["medium", "high"]),
  ];
  assert.deepEqual(askLightDefault(models), { model: "gpt-mini", model_label: "GPT Mini", effort: "medium" });
  assert.deepEqual(askLightDefault([mk("gpt-no-efforts", "No Effort", [])]), { model: "gpt-no-efforts", model_label: "No Effort", effort: null });
  assert.deepEqual(askLightDefault([]), { model: null, model_label: null, effort: null });

  assert.equal(codexAskEffort(models[0], "high"), "high");
  assert.equal(codexAskEffort(mk("gpt-no-efforts", "No Effort", []), "low"), null);
  assert.equal(codexAskEffort(models[0], null), null);
});

test("実行中の使用枠の知らせのクレジット: 書いていない項目は null。クレジットも枠もなければ何も知らせない", () => {
  const window = (usedPercent: number) => ({ usedPercent, windowDurationMins: 300, resetsAt: null });
  assert.deepEqual(creditsNoteOf({ primary: window(100), secondary: window(40), planType: null, credits: { hasCredits: true, unlimited: false, balance: "12.5" } }), {
    has_credits: true, unlimited: false, balance: 12.5, limit_reached: true,
  });
  // 枠だけの知らせ（クレジットは前の値のまま）
  assert.deepEqual(creditsNoteOf({ primary: window(30), secondary: null, planType: null }), { has_credits: null, unlimited: null, balance: null, limit_reached: false });
  assert.equal(creditsNoteOf({ primary: null, secondary: null, planType: null, credits: null }), null);
  assert.equal(creditsNoteOf(undefined), null);
});

test("結果: 終わったらターンの ID を分岐の起点に、通信の切断と使用枠の上限を見分ける", () => {
  const usage = { total: { totalTokens: 9, inputTokens: 0, outputTokens: 0 }, last: { totalTokens: 5, inputTokens: 0, outputTokens: 0 }, modelContextWindow: 100 };
  assert.deepEqual(turnResult({ id: "t1", status: "completed", error: null }, "thr", usage, "答え", null), {
    status: "completed",
    sessionId: "thr",
    result: "答え",
    lastMessageId: "t1",
    context: { tokens: 5, window: 100 },
  });
  assert.equal(turnResult({ id: "t", status: "interrupted", error: null }, "thr", null, "", null).status, "cancelled");
  const net = turnResult({ id: "t", status: "failed", error: { message: "x", codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: null } }, additionalDetails: null } }, "thr", null, "", null);
  assert.equal(net.network, true);
  const limit = turnResult({ id: "t", status: "failed", error: { message: "x", codexErrorInfo: "usageLimitExceeded", additionalDetails: null } }, "thr", null, "", null);
  assert.deepEqual(limit.usageLimit, { resetsAt: null });
  assert.equal(limit.network, undefined);
});

test("GitHub のアカウントのトークン: Codex が名前で外す変数は set で AI のコマンドに渡し、ほかの環境変数は足さない", () => {
  assert.equal(threadOverrides(params({})).config?.["shell_environment_policy.set"], undefined);
  const over = threadOverrides(params({ env: { GH_TOKEN: "gho_x", PORT: "20100" } }));
  assert.deepEqual(over.config?.["shell_environment_policy.set"], { GH_TOKEN: "gho_x" });
});
