import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, test, vi } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { panelSurfaces, panelTabs, type PanelSurface, type PanelTab } from "@/features/panel/ui";
import { userViewTabs } from "@/features/userView/ui";
import type { OpenViewRequest } from "@shared/chat/openView";
import type { ToolViewItem } from "@shared/palette/aiOpen";
import { registryContributions } from "./registry";

// GitHub の本文の部品は DOMPurify（画面のもの）を読み込みで使う（登録の網羅だけを確かめる）
vi.mock("@/features/github/ui/GitHubHtml", () => ({ GitHubHtml: () => null })); // test-rules-ignore: GitHub の本文の部品は読み込みで DOMPurify を使う（登録の網羅だけを見る）
// 全部の機能の部品を読み込むので、同じプロセスで続けて流れるファイルのモック（vi.mock）が効くよう、読み込んだものを捨てる
afterAll(() => vi.resetModules());

/** パネルのタブの種類（panelTypes.ts の PanelTab の kind）と欄（surface.ts の PanelSurface）のすべて */
const KINDS: readonly PanelTab["kind"][] = ["chat", "new", "subagent", "projectFile", "note", "child", "newChild", "browser", "terminal", "githubItem", "ciRun"];
const SURFACES: readonly PanelSurface[] = ["kanban", "side", "bottom", "agents", "notes", "files", "win", "cwin", "task"];

/**
 * 漢字の名前が、名前全体の読み（ひらがな 1 語）を探す言葉に持つか（変換前の読みを最後まで打っても ⌘K・AI の探すツールで出るように。語ごとの読みだけでは「あたらしいちゃっと」が当たらない）。
 * 漢字の並びは 1 文字以上の読み、英数字・記号は読んでも読まなくてもよく（AI → えーあい・✕ → ばつ）、空白とかっこの中は読み飛ばす。カタカナはひらがなにそろえて比べる
 */
function readsWhole(label: string, words: readonly string[]): boolean {
  const kana = label.normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[（(][^）)]*[）)]/g, "");
  let pattern = "";
  for (const run of kana.match(/\p{Script=Han}+|[ぁ-ゖー]+|\s+|[^\p{Script=Han}ぁ-ゖー\s]+/gu) ?? []) {
    if (/\p{Script=Han}/u.test(run)) pattern += ".+";
    else if (/^[ぁ-ゖー]+$/.test(run)) pattern += run;
    else if (!/^\s+$/.test(run)) pattern += ".*";
  }
  const whole = new RegExp(`^${pattern}$`);
  return words.some((w) => /^[ぁ-ゖー]+$/.test(w) && whole.test(w));
}
test("登録の網羅: タブの種類 11 と欄 9 がどれも 1 つずつ登録され（同じ id は点が断る）、どの種類にも AI への説明がある", () => {
  useTestContributions(registryContributions());
  assert.deepEqual(panelTabs.items().map((k) => k.id).sort(), [...KINDS].sort());
  assert.deepEqual(panelSurfaces.items().map((s) => s.id).sort(), [...SURFACES].sort());
  const described = new Set(userViewTabs.items().map((d) => d.kind));
  assert.deepEqual(KINDS.filter((k) => !described.has(k)), []);
  // 欄の呼び名（AI に返す「どこのペインか」）は欄ごとに違う
  assert.equal(new Set(panelSurfaces.items().map((s) => s.label)).size, SURFACES.length);
});

test("設定の項目の名前: どの欄も入る節があり、after を指す欄は同じ節にその欄が存在し、節と欄の名前は漢字なら名前全体の読み（ひらがな）を、どれも英字の言葉を持つ（⌘K・AI の探すツールが読みと英語で探す）", async () => {
  useTestContributions(registryContributions());
  const { settingsItems, settingsItemsOf, settingsSections } = await import("@/features/settings/ui");
  const sections = new Set(settingsSections.items().map((s) => `${s.scope}:${s.id}`));
  const items = settingsItems.items();
  assert.deepEqual(
    items.filter((i) => !sections.has(`${i.scope}:${i.section}`)).map((i) => i.id),
    [],
  );
  const itemKeys = new Set(items.map((i) => `${i.scope}:${i.section}:${i.id}`));
  assert.deepEqual(
    items.filter((i) => i.after !== undefined && !itemKeys.has(`${i.scope}:${i.section}:${i.after}`)).map((i) => i.id),
    [],
  );
  assert.deepEqual(
    settingsItemsOf("app", "chats", "chat.confirmDelete").map((i) => i.id),
    ["providerSwitch.confirmSwitch", "workplaceMove.confirmMove"],
  );
  assert.equal(
    settingsItemsOf("app", "chats").some((i) => i.id === "providerSwitch.confirmSwitch" || i.id === "workplaceMove.confirmMove"),
    false,
  );
  const named = [...settingsSections.items().map((s) => ({ key: `${s.scope}:${s.id}`, label: s.label, words: s.words })), ...items.map((i) => ({ key: i.id, label: i.label, words: i.words }))];
  assert.deepEqual(
    named.filter((n) => (/\p{Script=Han}/u.test(n.label) && !readsWhole(n.label, n.words)) || !n.words.some((w) => /[a-z]/i.test(w))).map((n) => n.key),
    [],
  );
  assert.equal(settingsSections.items().length, 29);
  assert.equal(items.length, 137);
});

test("AI の探すツールに渡す名前（paletteNames.ts）: ツールパネルの画面・設定の節と欄の登録と、id・名前・探す言葉・共通にも出すかがそろう（足した画面・欄を束ね忘れないように）", async () => {
  useTestContributions(registryContributions());
  const { settingsItems, settingsSections } = await import("@/features/settings/ui");
  const { projectViews } = await import("@/features/projects/ui");
  const { PALETTE_NAMES } = await import("@/app/shared/paletteNames");
  const shape = (n: { id: string; label: string; words?: readonly string[]; common?: boolean; scope?: string; section?: string }) =>
    JSON.stringify([n.scope ?? null, n.section ?? null, n.id, n.label, n.words ?? [], n.common === true]);
  const sorted = (list: readonly string[]) => [...list].sort();
  const toolViews = projectViews.items().filter((v) => v.places.includes("toolPanel"));
  assert.deepEqual(sorted(PALETTE_NAMES.views.map(shape)), sorted(toolViews.map(shape)));
  assert.deepEqual(sorted(PALETTE_NAMES.sections.map(shape)), sorted(settingsSections.items().map(shape)));
  assert.deepEqual(sorted(PALETTE_NAMES.items.map(shape)), sorted(settingsItems.items().map(shape)));
});

test("AI の open_tool_view で開く 1 件: コアが引く種類 8 つは、どれも画面に開き方が 1 つずつ登録され、最近開いたものは種類ごとの形（作業場所にあるものは AI が開いたときの作業場所。違う種類は null）", async () => {
  useTestContributions(registryContributions());
  const { aiToolViewItems } = await import("@/features/chat/ui");
  const { aiToolViewRecents } = await import("@/features/chat/ui/open/aiToolViewItems");
  const items: ToolViewItem[] = [
    { kind: "task", number: 63 },
    { kind: "branch", name: "feat/login" },
    { kind: "container", compose: "c1", service: "db", worktree: "/repo/wt-c" },
    { kind: "db_connection", connection_id: 4 },
    { kind: "db_table", connection_id: 4, database: "app", schema: "public", name: "users", object: "table" },
    { kind: "github_item", item_kind: "pr", number: 12 },
    { kind: "ci_run", run_id: 99 },
    { kind: "trash_item", id: "t-1" },
    { kind: "ai_config_file", path: "~/.claude/settings.json", line: 10 },
  ];
  assert.deepEqual(aiToolViewItems.items().map((d) => d.kind).sort(), items.map((i) => i.kind).sort());
  const opened = (item: ToolViewItem | null, view = "x") => aiToolViewRecents({ kind: "tool_view", project_id: 3, worktree: "/repo/wt", view, item, lineage: [] });
  assert.deepEqual(
    items.map((item) => opened(item).map((r) => [r.kind, r.projectId, r.worktree ?? null])),
    [
      [["task", 3, null]],
      [["branch", 3, "/repo/wt"]],
      [["container", 3, "/repo/wt-c"]],
      [["dbConnection", 3, "/repo/wt"]],
      [["dbTable", 3, "/repo/wt"]],
      [["githubItem", 3, null]],
      [["ciRun", 3, null]],
      [["trashItem", 3, null]],
      [["view", 3, null]],
    ],
  );
  // 画面だけなら画面、設定は節か欄（アプリの設定はプロジェクトなし）
  assert.deepEqual(opened(null, "docker"), [{ kind: "view", id: "docker", projectId: 3 }]);
  assert.deepEqual(aiToolViewRecents({ kind: "settings", project_id: null, section: "display", item: "settings.theme", lineage: [] }), [{ kind: "settingsItem", id: "settings.theme", projectId: null }]);
  assert.deepEqual(aiToolViewRecents({ kind: "settings", project_id: 3, section: "git", item: null, lineage: [] }), [{ kind: "settings", id: "git", projectId: 3 }]);
  const container = aiToolViewItems.items().find((d) => d.kind === "container");
  assert.equal(container?.recent({ kind: "task", number: 1 }, { projectId: 3, worktree: null }), null);
});

test("AI の開く頼みで最近開いたものに載せる形: ノート・ファイル・差分・コミット・SQL の接続は持ち主が 1 つずつ登録し、共通のチャットが開いたものも載せるのはノートだけ（チャットは chat 自身の形）", async () => {
  useTestContributions(registryContributions());
  const { aiOpenRecents } = await import("@/features/chat/ui");
  const requests: OpenViewRequest[] = [
    { kind: "note", project_id: 3, path: "a.md", place: null, lineage: [] },
    { kind: "file", project_id: 3, worktree: "/repo/wt", path: "src/a.ts", line: 2, place: null, lineage: [] },
    { kind: "diff", project_id: 3, worktree: null, path: "src/a.ts", place: null, lineage: [] },
    { kind: "diff", project_id: 3, worktree: null, path: null, place: null, lineage: [] },
    { kind: "commit", project_id: 3, worktree: "/repo/wt", hash: "abc123", path: null, lineage: [] },
    { kind: "sql", project_id: 3, connection_id: 4, sql: "select 1", lineage: [] },
    { kind: "chat", place: null, lineage: [] },
  ];
  const shapes = aiOpenRecents.items();
  const refsOf = (request: OpenViewRequest) =>
    shapes.flatMap((s) => {
      const r = s.recent(request);
      return r ? [[r.kind, r.id, r.worktree ?? null, s.common === true]] : [];
    });
  assert.deepEqual(requests.map(refsOf), [
    [["note", "notes:a.md", null, true]],
    [["file", "src/a.ts", "/repo/wt", false]],
    [["diff", "src/a.ts", null, false]],
    [["view", "changes", null, false]],
    [["commit", "abc123", "/repo/wt", false]],
    [["dbConnection", "4", null, false]],
    [],
  ]);
});

/** 設定の名前の書き出し（定数の名前 → 項目の id。名前の表なら中の項目の id を全部） */
const settingsNameModules = import.meta.glob<Record<string, unknown>>("../../shared/*/settingsNames.ts", { eager: true });
const isItemName = (v: unknown): v is { id: string; section: string } => typeof v === "object" && v !== null && "id" in v && "section" in v;
const itemIdsOf = (v: unknown): string[] => (isItemName(v) ? [v.id] : typeof v === "object" && v !== null ? Object.values(v).filter(isItemName).map((n) => n.id) : []);

test("設定の項目の目印: 節が自分で描く欄（Component のない登録）は、どれも描く所に SettingsMark があり、SettingsMark はどれも節が描く欄の名前（settingsNames.ts の定数の .id）を指す（⌘K から開いて光らせる所が抜けないように）", async () => {
  useTestContributions(registryContributions());
  const { settingsItems } = await import("@/features/settings/ui");
  const drawn = settingsItems.items().filter((i) => !i.Component).map((i) => i.id);
  const exported = Object.values(settingsNameModules).flatMap((m) => Object.entries(m).map(([name, v]) => [name, itemIdsOf(v)] as const));
  // 目印は定数の名前で指すので、機能をまたいで同じ名前の定数を置かない（置くと、どちらの項目か取り違える）
  assert.deepEqual(
    exported.map(([name]) => name).filter((name, i, all) => all.indexOf(name) !== i),
    [],
  );
  const idsOf = new Map(exported);
  const root = new URL("../../", import.meta.url);
  const marked: string[] = [];
  const unknown: string[] = [];
  // 登録した欄を包む所（SettingsItems.tsx。id は登録から来る）は除く
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx") && !f.endsWith("settings/ui/SettingsItems.tsx"))) {
    for (const m of readFileSync(new URL(file, root), "utf8").matchAll(/<SettingsMark\b[^>]*?\bid=\{([^}]+)\}/g)) {
      const name = /^([A-Z][A-Z0-9_]*)(?:\[[^\]]+\])?\.id$/.exec(m[1].trim())?.[1];
      const ids = name === undefined ? [] : (idsOf.get(name) ?? []);
      if (ids.length > 0) marked.push(...ids);
      else unknown.push(`${file}: ${m[1].trim()}`);
    }
  }
  assert.deepEqual(unknown, []);
  assert.deepEqual(
    drawn.filter((id) => !marked.includes(id)),
    [],
  );
  assert.deepEqual(
    marked.filter((id) => !drawn.includes(id)),
    [],
  );
});

test("ショートカットの一覧: キーの登録の一覧の項目は、どれも一覧のまとまり（settings の SHORTCUT_LAYOUT）にちょうど 1 回入り、ない id を並べない", async () => {
  useTestContributions(registryContributions());
  const { SHORTCUT_LAYOUT } = await import("@/features/settings/ui");
  const { commands } = await import("@/foundation/ui/commands");
  const placed = Object.values(SHORTCUT_LAYOUT).flat();
  const ids = commands.items().map((c) => c.id);
  assert.deepEqual(
    placed.filter((id, i) => placed.indexOf(id) !== i),
    [],
  );
  assert.deepEqual(
    ids.filter((id) => !placed.includes(id)),
    [],
  );
  assert.deepEqual(
    placed.filter((id) => !ids.includes(id)),
    [],
  );
});

test("既定のキー: どこでも効くキーどうし（使えるときが違っても）・同じ場所どうしでぶつからず、Mac・アプリのメニューが取るキーもない", async () => {
  useTestContributions(registryContributions());
  const { commands, defaultKeysOf, isChangeable, judgeKeys } = await import("@/foundation/ui/commands");
  const entries = commands.items();
  const problems = entries.flatMap((entry) => {
    if (!isChangeable(entry)) return [];
    const verdict = judgeKeys(entry, defaultKeysOf(entry), entries, {}, true);
    if (verdict.kind === "refuse") return [`${entry.id}: ${verdict.reason}`];
    return verdict.kind === "clash" ? verdict.clashes.map((clash) => `${entry.id}: ${clash.message}`) : [];
  });
  assert.deepEqual(problems, []);
});

test("ダイアログを開いている間もキーが効く操作: 上に重ねて開くもの・ピントのある所を相手にするもの・後ろの画面の見た目を変えないものだけ（ほかは、見えない後ろの画面が動く）", async () => {
  useTestContributions(registryContributions());
  const { commands, isCommand } = await import("@/foundation/ui/commands");
  assert.deepEqual(
    commands.items().flatMap((entry) => (isCommand(entry) && entry.overDialog ? [entry.id] : [])).sort(),
    ["app.devTools", "chatList.activeChats", "document.saveAll", "meetingRecording.stop", "palette.contentSearch", "palette.open", "settings.open", "settings.shortcuts", "view.refresh"],
  );
});

test("⌥ の組の既定のキー: 英字・数字・記号・Space は ⌥ で文字が変わるので、押したキーと同じにキーの位置（code:）で書く（文字で書くと合わず、守りも効かない）", async () => {
  useTestContributions(registryContributions());
  const { commands, defaultKeysOf, splitCombo } = await import("@/foundation/ui/commands");
  const byChar = commands.items().flatMap((entry) =>
    defaultKeysOf(entry)
      .filter((combo) => {
        const { mods, key } = splitCombo(combo);
        return mods.includes("alt") && key.length === 1;
      })
      .map((combo) => `${entry.id}: ${combo}`),
  );
  assert.deepEqual(byChar, []);
});

test("効く場所: 同じ場所の項目は、文字を打つか（typing）がそろう。2 か所で効く項目は、文字を打つ場所があれば typing のまま", async () => {
  useTestContributions(registryContributions());
  const { commands, placesOf } = await import("@/foundation/ui/commands");
  const locals = commands.items().filter((entry) => "kind" in entry && entry.kind === "local");
  const typing = new Map<string, Set<boolean>>();
  for (const entry of locals) {
    const places = placesOf(entry);
    if (places.length === 1) typing.set(places[0], (typing.get(places[0]) ?? new Set()).add(!("typing" in entry) || entry.typing !== false));
  }
  assert.deepEqual(
    [...typing].filter(([, values]) => values.size > 1).map(([where]) => where),
    [],
  );
  const typesIn = (place: string) => typing.get(place)?.has(true) ?? true;
  assert.deepEqual(
    locals.filter((entry) => placesOf(entry).length > 1 && "typing" in entry && entry.typing === false && placesOf(entry).some(typesIn)).map((entry) => entry.id),
    [],
  );
});

test("保存のキー: 効く場所（ノート・ファイルのエディタ・Excel の表・DB の結果の表）のほかの操作に ⌘S を付けると、付け替えるか聞く", async () => {
  useTestContributions(registryContributions());
  const { commands, isChangeable, judgeKeys } = await import("@/foundation/ui/commands");
  const entries = commands.items();
  for (const id of ["notes.intoTableBelow", "notes.sheetEdit", "files.toggleWrap", "database.copyCell"]) {
    const entry = entries.find((e) => e.id === id);
    assert.ok(entry && isChangeable(entry), id);
    const verdict = judgeKeys(entry, ["mod+s"], entries, {}, true);
    assert.deepEqual(verdict.kind === "clash" ? verdict.clashes.map((c) => c.entry.id) : verdict, ["document.save"], id);
  }
});

test("土台が名前で書き写した効く場所: 保存（document.save）とエディタが決めたキー（editor.*）の場所は、どれもほかの項目の効く場所にもある（機能が場所の名前を変えると、ぶつかりの確かめが知らせなしに外れるため）", async () => {
  useTestContributions(registryContributions());
  const { commands, placesOf } = await import("@/foundation/ui/commands");
  const copies = (id: string) => id === "document.save" || id.startsWith("editor.");
  const entries = commands.items();
  const copied = entries.filter((entry) => copies(entry.id));
  // 名前が変わって何も選ばれないまま通らないよう、両方があることも見る
  assert.ok(copied.some((entry) => entry.id === "document.save") && copied.some((entry) => entry.id.startsWith("editor.")));
  const owned = new Set(entries.filter((entry) => !copies(entry.id)).flatMap((entry) => placesOf(entry)));
  assert.deepEqual(
    copied.flatMap((entry) => placesOf(entry).filter((place) => !owned.has(place)).map((place) => `${entry.id}: ${place}`)),
    [],
  );
});

test("「全」の画面: 全プロジェクト・全ノート・全 GitHub・全 Docker・全変更・全 DB・もうすぐ消えるチャットの順で、どれにも ⌘K の「〜を開く」がある（左のサイドバーで隠しても開ける。英字の名前のあとは空白。全変更・全 DB は既定で隠す）", async () => {
  useTestContributions(registryContributions());
  const { allViews } = await import("@/features/projects/ui");
  const { commands } = await import("@/foundation/ui/commands");
  assert.deepEqual(allViews.items().map((v) => [v.id, v.label, v.defaultShown, v.desktopOnly ?? false]), [["projects", "全プロジェクト", true, false], ["notes", "全ノート", true, false], ["github", "全 GitHub", true, true], ["docker", "全 Docker", true, true], ["changes", "全変更", false, false], ["db", "全 DB", false, true], ["expiring", "もうすぐ消えるチャット", false, true]]);
  const opens = commands.items().filter((c) => c.id.startsWith("allViews."));
  assert.deepEqual(opens.map((c) => [c.title, "group" in c ? c.group : undefined]).sort(), [["全 DB を開く", "操作"], ["全 Docker を開く", "操作"], ["全 GitHub を開く", "操作"], ["全ノートを開く", "操作"], ["全プロジェクトを開く", "操作"], ["全変更を開く", "操作"], ["もうすぐ消えるチャットを開く", "操作"]].sort());
});

test("ステータスバー: 項目 8 が前の並び（左 7・右 1）で重ならない", async () => {
  useTestContributions(registryContributions());
  const { statusBarItems } = await import("@/foundation/ui/shell/points");
  const side = (s: "start" | "end") => statusBarItems.items().filter((i) => i.side === s).map((i) => i.id);
  assert.deepEqual(side("start"), ["settings", "connection", "offline", "toolNotices", "branch", "ports", "restartResume"]);
  assert.deepEqual(side("end"), ["usage"]);
});

test("アプリの根: 置く物が前の App・PopoutApp の並び（order）で重ならず、ダイアログは 8 つ", async () => {
  useTestContributions(registryContributions());
  const { appHosts } = await import("@/foundation/ui/shell/points");
  const placed = (w: "main" | "popout") => appHosts.items().filter((h) => (h.Host || h.dialog) && (h.windows === "both" || h.windows === w)).map((h) => h.id);
  // メインは開くボタン・戻る進む・レイアウトの開閉（order 200）の前後に分けて置く（土台の説明・お知らせ・聞く・落とせない理由は AppShell が足す）
  assert.deepEqual(placed("main"), ["newProject", "noProjectsGuide", "projectSettings", "settings", "snippetForm", "diagnosticsIndicator", "folderMoveNotice", "dbBackupNotice", "coreStatusNotice", "restartResume", "prNotice", "dbUnlock", "commandPalette", "activeChats", "contentSearch"]);
  // ⌘K・⇧⌘A・全文検索は別ウィンドウにも置く（別ウィンドウで押したら、その上に開く）
  assert.deepEqual(placed("popout"), ["coreStatusNotice", "prNoticeRequests", "dbUnlock", "commandPalette", "activeChats", "contentSearch"]);
  assert.deepEqual(appHosts.items().flatMap((h) => (h.dialog ? [h.dialog.id] : [])).sort(), ["activeChats", "commandPalette", "contentSearch", "newProject", "noProjectsGuide", "projectSettings", "settings", "snippetForm"]);
});

test("⌘K に出す操作の線引き: group を持つのは、どこで開いても同じ結果の操作と、相手（いま見ているチャット・⌘K を開く前の欄で開き直すタブ）を添える操作と、相手ごとに行を出す操作だけ。漢字の名前には名前全体の読み、どれにも英字の言葉がある", async () => {
  useTestContributions(registryContributions());
  const { commands, isCommand } = await import("@/foundation/ui/commands");
  const listed = commands.items().filter(isCommand).filter((c) => c.group !== undefined);
  // ピントのある所に効く操作（タブを閉じる・ページの中を探すなど）・移動・⌘K 自身・選ぶのをやめる・ツールパネルの画面の開閉（画面の行がある）は出さない
  const anywhere = [
    ["chat.new", "notes.newNote", "terminal.new"],
    ["settings.open", "settings.shortcuts", "chatList.activeChats", "palette.contentSearch", "files.codeSearch", "ports.open"],
    ["allViews.projects", "allViews.notes", "allViews.github", "allViews.docker", "allViews.changes", "allViews.db", "allViews.expiring"],
    ["sidebar.toggle", "projects.toggleToolPanel", "terminal.toggleBottom", "projects.switchBoardChats", "tasks.toggleHeaderTasks", "conversation.toggleHeaderRow", "notes.toggleHiddenFiles"],
    ["document.saveAll", "palette.clearRecents"],
  ].flat();
  const aimed = ["chat.newChild", "chat.rename", "chat.archive", "chatPanel.toggleSide", "panel.reopenClosedTab"];
  // 相手ごとに 1 行ずつ出す操作（置き場所ごとの「会議の録音を始める」と、録音中の「止める」）
  const perTarget = ["meetingRecording.start", "meetingRecording.stop"];
  const aimedAt = (c: (typeof listed)[number]) => c.paletteTarget !== undefined || c.paletteTargets !== undefined;
  assert.deepEqual(
    listed.filter((c) => !aimedAt(c)).map((c) => c.id).sort(),
    [...anywhere].sort(),
  );
  assert.deepEqual(
    listed.filter((c) => c.paletteTarget !== undefined).map((c) => c.id).sort(),
    [...aimed].sort(),
  );
  assert.deepEqual(
    listed.filter((c) => c.paletteTargets !== undefined).map((c) => c.id).sort(),
    [...perTarget].sort(),
  );
  const words = (c: (typeof listed)[number]) => (c.keywords ?? "").split(/\s+/).filter(Boolean);
  assert.deepEqual(
    listed.filter((c) => (/\p{Script=Han}/u.test(c.title) && !readsWhole(c.title, words(c))) || !words(c).some((w) => /[a-z]/i.test(w))).map((c) => c.id),
    [],
  );
});
