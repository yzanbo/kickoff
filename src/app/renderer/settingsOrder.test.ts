// 設定の並びのテスト: 設定のダイアログの節と欄の並び（登録の order）と、AI の探すツールに渡す設定の名前の並び（機能ごとの名前の束）
import assert from "node:assert/strict";
import { afterAll, test, vi } from "vitest";
import type { FeatureSettingsNames } from "@shared/settings/settingsNames";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { PALETTE_NAMES } from "@/app/shared/paletteNames";
import { registryContributions } from "./registry";

// GitHub の本文の部品は DOMPurify（画面のもの）を読み込みで使う（登録の並びだけを確かめる）
vi.mock("@/features/github/ui/GitHubHtml", () => ({ GitHubHtml: () => null })); // test-rules-ignore: GitHub の本文の部品は読み込みで DOMPurify を使う（登録の並びだけを見る）
// 全部の機能の部品を読み込むので、同じプロセスで続けて流れるファイルのモック（vi.mock）が効くよう、読み込んだものを捨てる
afterAll(() => vi.resetModules());

test("設定の画面: アプリの節 21 がいまの並びで重ならず、どの節の欄もいまの順と order（節が自分で描く欄は持ち主の settingsNames.ts の …_DRAWN_ITEMS の順に 0 から。⌘K の行もこの order の順）", async () => {
  useTestContributions(registryContributions());
  const { settingsItems, settingsSections, settingsSectionsOf } = await import("@/features/settings/ui");
  assert.deepEqual(
    settingsSectionsOf("app").map((s) => s.id),
    ["usage", "display", "sidebar", "shortcuts", "connection", "ai", "chats", "snippets", "compact", "notes", "links", "voice", "meetingRecording", "notifications", "terminal", "browser", "mobile", "trash", "storage", "diagnostics", "about"],
  );
  const itemsOf = (scope: string, section: string) =>
    settingsItems
      .items()
      .filter((i) => i.scope === scope && i.section === section)
      .map((i) => `${i.id}@${i.order}`)
      .join(" ");
  assert.deepEqual(Object.fromEntries(settingsSections.items().map((s) => [`${s.scope}:${s.id}`, itemsOf(s.scope, s.id)])), {
    "app:usage": "ai.usage.refresh@0 ai.usage.claude@1 ai.usage.codex@2 ai.usage.gemini@3 ai.usage.copilot@4 ai.usage.cursor@5",
    "app:display": "settings.theme@10 composer.compact@20 composer.summaryAutoReplace@25 conversation.fontSize@30 conversation.wide@40 chatPanel.tabRow@50 chatPanel.viewButton@60 conversation.headerRow@70 conversation.headerBadge@80 conversation.readingPrompt@90 snippets.row@100 subagents.openIn@110 subagents.confirmArchive@115 childChats.openIn@120 childChats.create@130 childChats.handoffVia@140 childChats.handoffAfter@150 notes.openIn@160 files.openIn@170 chatList.stateChatsGrouping@175 sidebar.navRows@180 shell.statusBarMode@200",
    "app:sidebar": "sidebar.views@0",
    "app:shortcuts": "settings.shortcutExport@0 settings.shortcutImport@1 settings.shortcutSearch@2 settings.shortcutResetAll@3 settings.editorKeys@4",
    "app:connection": "ai.connection.recheck@0 ai.connection.claude@1 ai.connection.codex@2 ai.connection.gemini@3 ai.connection.copilot@4 ai.connection.cursor@5 ai.connection.github@6 ai.connection.auth@7 devices.server@10",
    "app:ai": "ai.defaults.newProjectProvider@0 ai.defaults.claude@1 ai.defaults.codex@2 ai.defaults.gemini@3 ai.defaults.sandbox@4 ai.defaults.editScope@5",
    "app:chats": "chat.readTiming@0 chat.autoResume@1 chat.closeAction@2 chat.confirmArchive@3 chat.confirmRestore@4 chat.confirmDelete@5 chat.busyWorkplace@6 chat.aiCreateChat@7 chat.aiWriteOtherProjects@8 providerSwitch.confirmSwitch@20 workplaceMove.confirmMove@30",
    "app:snippets": "snippets.list@0",
    "app:compact": "compact.prePrompt@0 compact.postPrompt@1",
    "app:notes": "notes.saveDir@0 notes.commonDir@1 notes.confirmTrash@2",
    "app:links": "remoteImages.linkOpenIn@0 remoteImages.externalBrowser@1 remoteImages.trustedDomains@2",
    "app:voice": "voice.enabled@0 voice.provider@1 voice.language@2 voice.localSetup@3 voice.macosSetup@4 voice.openaiSetup@5 voice.speech@6",
    "app:meetingRecording": "meetingRecording.method@0 meetingRecording.language@1 meetingRecording.localSetup@2 meetingRecording.macosSetup@3 meetingRecording.hotkey@4 meetingRecording.licenses@5",
    "app:notifications": "notifications.desktop@0 notifications.dockBadge@1 notifications.test@2 notifications.menubarCounts@3 notifications.menubarOrder@4",
    "app:terminal": "terminal.externalApp@0",
    "app:browser": "browser.addedExtensions@0 browser.knownExtensions@1 browser.extensionFolder@2",
    "app:mobile": "devices.mobileEnabled@0 devices.openAtLogin@1 devices.tailscale@2 devices.mobileUrl@3 devices.pairing@4 devices.pairedDevices@5",
    "app:trash": "chat-session-cleanup@5 projects-trashed@10 chat-orphan-sessions@30 notes.commonTrash@35 trash-unassigned@40",
    "app:storage": "storage-usage@0",
    "app:diagnostics": "diagnostics.record@0 diagnostics.alwaysRecorded@1 diagnostics.saveDir@2 diagnostics.recentRecords@3",
    "app:about": "updates.version@0 updates.autoCheck@1 updates.check@2",
    "project:basic": "projects.name@0 projects.folder@1 projects.icon@2 projects.color@3 projects.group@4 notes.noteDir@10",
    "project:refs": "projects.addReference@5",
    "project:ai": "ai.project.provider@0 ai.project.defaults@1",
    "project:trust": "projectTrust.state@0 projectTrust.mcpServers@1 projectTrust.found@2",
    "project:github": "github.remote@0 github.account@1 github.prWatch@2 github.ciWatch@3",
    "project:snippets": "snippets.projectList@0",
    "project:compact": "compact.projectPrePrompt@0 compact.projectPostPrompt@1",
    "project:tasks": "tasks.branchPrefix@0 tasks.spec_reviewPrompt@1 tasks.spec_fixPrompt@2 tasks.designPrompt@3 tasks.executePrompt@4 tasks.continuePrompt@5 tasks.reviewPrompt@6 tasks.review_fixPrompt@7",
    "project:danger": "projects.delete@6",
  });
});

/** 設定の名前の書き出し（機能ごと） */
const settingsNameModules = import.meta.glob<Record<string, unknown>>("../../shared/*/settingsNames.ts", { eager: true });

test("AI の探すツールに渡す設定の名前: どの機能も名前の束（…_SETTINGS_NAMES）を 1 つ持ち、束の中は画面の並び（アプリの設定 → プロジェクトの設定、節は左の一覧の順、欄は入る節の順・節の中は上から）", async () => {
  useTestContributions(registryContributions());
  const { settingsItems, settingsSectionsOf } = await import("@/features/settings/ui");
  const sectionKeys = (["app", "project"] as const).flatMap((scope) => settingsSectionsOf(scope).map((s) => `${scope}:${s.id}`));
  const itemIds = sectionKeys.flatMap((key) => settingsItems.items().filter((i) => `${i.scope}:${i.section}` === key).map((i) => i.id));
  const inScreenOrder = (keys: readonly string[], screen: readonly string[]) => [...keys].sort((a, b) => screen.indexOf(a) - screen.indexOf(b));
  for (const [file, m] of Object.entries(settingsNameModules)) {
    const bundles = Object.entries(m).filter(([name]) => name.endsWith("_SETTINGS_NAMES"));
    assert.equal(bundles.length, 1, file);
    const [[, bundle]] = bundles;
    const { sections, items } = bundle as FeatureSettingsNames;
    const sectionsOf = sections.map((s) => `${s.scope}:${s.id}`);
    const itemsOf = items.map((i) => i.id);
    assert.deepEqual(sectionsOf, inScreenOrder(sectionsOf, sectionKeys), file);
    assert.deepEqual(itemsOf, inScreenOrder(itemsOf, itemIds), file);
  }
});

test("AI の探すツールに渡す設定の名前（paletteNames.ts）: 束を機能の順に並べるので、点数が同じものはどの束ね方でも画面の並び（モジュールの書き出しの名前の順によらない）", () => {
  // 3 つの節に同じ名前の欄（AI ごとのカード）がある: 左の一覧の順（使用状況 → 接続 → AI の既定）
  assert.deepEqual(
    PALETTE_NAMES.items.filter((i) => i.label === "Claude Code").map((i) => `${i.scope}:${i.section}`),
    ["app:usage", "app:connection", "app:ai"],
  );
  // 圧縮前指示 → 圧縮後指示（節の中は上から）、アプリの設定 → プロジェクトの設定
  assert.deepEqual(
    PALETTE_NAMES.items.filter((i) => i.section === "compact").map((i) => i.id),
    ["compact.prePrompt", "compact.postPrompt", "compact.projectPrePrompt", "compact.projectPostPrompt"],
  );
});
