import assert from "node:assert/strict";
import { test } from "vitest";
import { browserSection, browserTurnParts, type BrowserPromptSettings } from "./turnParts";

test("ブラウザ: 開き先が Kickoff なら内蔵ツールを優先し、外部のブラウザなら外で開くよう伝える", () => {
  const kickoff = browserSection({ link_open_in: "kickoff", external_browser: "default" }).lines.join("\n");
  assert.match(kickoff, /既定の開き先は「Kickoff のブラウザ」/);
  assert.match(kickoff, /kickoff_browser の browser_tabs・browser_open などを優先/);
  assert.match(kickoff, /利用者が別のブラウザや自動テストを指定した場合を除き/);
  const external = browserSection({ link_open_in: "browser", external_browser: "default" }).lines.join("\n");
  assert.match(external, /既定の開き先は「外部のブラウザ」/);
  assert.doesNotMatch(external, /browser_open などを優先/);
  const section = browserSection({ link_open_in: "kickoff", external_browser: "default" });
  assert.deepEqual([section.order, section.heading], [300, "## ブラウザ"]);
});

test("ブラウザ: 外部のブラウザの名前と開き方を伝える（既定のブラウザは open <URL>、選んだブラウザは open -a）", () => {
  const byDefault = browserSection({ link_open_in: "browser", external_browser: "default" }).lines.join("\n");
  assert.match(byDefault, /外部のブラウザは「既定のブラウザ」（OS の既定のブラウザ）です/);
  assert.match(byDefault, /`open <URL>`/);
  const safari = browserSection({ link_open_in: "kickoff", external_browser: "safari" }).lines.join("\n");
  assert.match(safari, /外部のブラウザは「Safari」です/);
  assert.match(safari, /`open -a "Safari" <URL>`/);
  const brave = browserSection({ link_open_in: "browser", external_browser: "brave" }).lines.join("\n");
  assert.match(brave, /`open -a "Brave Browser" <URL>`/);
});

test("ブラウザの contributor: 実行ごとに開き先を読み直す", async () => {
  let settings: BrowserPromptSettings = { link_open_in: "kickoff", external_browser: "default" };
  const c = browserTurnParts(() => settings);
  const sectionOf = async () => (await c.contribute({} as never))?.promptSections?.[0]?.lines.join("\n") ?? "";
  assert.match(await sectionOf(), /「Kickoff のブラウザ」/);
  settings = { link_open_in: "browser", external_browser: "chrome" };
  assert.match(await sectionOf(), /既定の開き先は「外部のブラウザ」/);
  assert.match(await sectionOf(), /「Google Chrome」/);
});
