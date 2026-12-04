import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { canOpenExternal, copyFileToClipboard, moveToMacTrash, openExternal, openInBrowserApp } from "./native";

test("openExternal: 行き先の種類ごとに外のアプリの API を呼ぶ。Mac のアプリでなければ開かずに false", async () => {
  const calls: unknown[][] = [];
  const record =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args]);
    };
  const externalApps = { openPath: record("openPath"), revealPath: record("revealPath"), quickLook: record("quickLook"), openInVSCode: record("openInVSCode"), openTerminal: record("openTerminal"), openBrowser: record("openBrowser") };
  vi.stubGlobal("window", { kickoff: { externalApps } });
  assert.equal(canOpenExternal(), true);
  assert.equal(await openExternal({ kind: "path", path: "/a" }), true);
  await openExternal({ kind: "reveal", path: "/a/b" });
  await openExternal({ kind: "quickLook", path: "/a/書類.pages" });
  await openExternal({ kind: "vscode", path: "/a/c.ts", line: 3 });
  await openExternal({ kind: "terminal", dir: "/a", app: "ghostty" });
  await openExternal({ kind: "browser", url: "https://example.com" });
  assert.deepEqual(calls, [
    ["openPath", "/a"],
    ["revealPath", "/a/b"],
    ["quickLook", "/a/書類.pages"],
    ["openInVSCode", "/a/c.ts", 3],
    ["openTerminal", "/a", "ghostty"],
    ["openBrowser", "https://example.com", undefined],
  ]);
  vi.stubGlobal("window", {});
  assert.equal(canOpenExternal(), false);
  assert.equal(await openExternal({ kind: "path", path: "/a" }), false);
});

test("copyFileToClipboard: Mac のアプリではメインの copyFile で書き、そうでなければ書かずに false", async () => {
  const copied: string[] = [];
  vi.stubGlobal("window", { kickoff: { externalApps: { copyFile: async (path: string) => void copied.push(path) } } });
  assert.equal(await copyFileToClipboard("/data/uploads/x/a.mp4"), true);
  vi.stubGlobal("window", {});
  assert.equal(await copyFileToClipboard("/data/uploads/x/a.mp4"), false);
  assert.deepEqual(copied, ["/data/uploads/x/a.mp4"]);
});

test("moveToMacTrash: Mac のアプリではメインの trashPath で入れ、そうでなければ入れずに false。入れられない失敗はそのまま投げる", async () => {
  const trashed: string[] = [];
  vi.stubGlobal("window", { kickoff: { externalApps: { trashPath: async (path: string) => void trashed.push(path) } } });
  assert.equal(await moveToMacTrash("/Volumes/USB/写真.png"), true);
  vi.stubGlobal("window", { kickoff: { externalApps: { trashPath: async () => Promise.reject(new Error("読み取り専用です")) } } });
  await assert.rejects(moveToMacTrash("/Volumes/CD/写真.png"), /読み取り専用です/);
  vi.stubGlobal("window", {});
  assert.equal(await moveToMacTrash("/Volumes/USB/写真.png"), false);
  assert.deepEqual(trashed, ["/Volumes/USB/写真.png"]);
});

test("openInBrowserApp: Mac のアプリではメインの openBrowser に選んだブラウザで頼み、そうでなければ開き元を渡さない新しいタブ", async () => {
  const opened: unknown[][] = [];
  vi.stubGlobal("window", { kickoff: { externalApps: { openBrowser: async (url: string, app: string) => void opened.push(["ipc", url, app]) } }, open: (...args: unknown[]) => void opened.push(args) });
  await openInBrowserApp("https://github.com/o/r/pull/1", "default");
  await openInBrowserApp("https://github.com/o/r/pull/1", "safari");
  vi.stubGlobal("window", { open: (...args: unknown[]) => void opened.push(args) });
  await openInBrowserApp("https://github.com/o/r/pull/2", "chrome");
  assert.deepEqual(opened, [
    ["ipc", "https://github.com/o/r/pull/1", "default"],
    ["ipc", "https://github.com/o/r/pull/1", "safari"],
    ["https://github.com/o/r/pull/2", "_blank", "noopener,noreferrer"],
  ]);
});
