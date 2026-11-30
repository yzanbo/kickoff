import assert from "node:assert/strict";
import { test } from "vitest";
import {
  destinationChoices,
  destinationLabel,
  externalBrowserName,
  externalChoices,
  externalDestination,
  menuItemLabel,
  openButtonLabel,
  settleDestination,
  usualDestination,
  type BrowserEnv,
  type LinkOpenSettings,
} from "./linkDestination";

const env: BrowserEnv = { installed: ["chrome", "safari"], defaultName: "Safari", kickoffAvailable: true };
const noProject: BrowserEnv = { ...env, kickoffAvailable: false };

test("usualDestination: 設定の開き先で開き、⌘ を押しながらなら Kickoff のブラウザ ⇔ 外部のブラウザを入れ替える", () => {
  const kickoff: LinkOpenSettings = { link_open_in: "kickoff", external_browser: "chrome" };
  const browser: LinkOpenSettings = { link_open_in: "browser", external_browser: "chrome" };
  assert.equal(usualDestination(kickoff, false, env), "kickoff");
  assert.equal(usualDestination(kickoff, true, env), "chrome");
  assert.equal(usualDestination(browser, false, env), "chrome");
  assert.equal(usualDestination(browser, true, env), "kickoff");
  assert.equal(usualDestination({ link_open_in: "browser", external_browser: "default" }, false, env), "default");
});

test("usualDestination: プロジェクトが分からない画面では、Kickoff のブラウザを選んでいても ⌘ でも外部のブラウザ", () => {
  assert.equal(usualDestination({ link_open_in: "kickoff", external_browser: "safari" }, false, noProject), "safari");
  assert.equal(usualDestination({ link_open_in: "browser", external_browser: "safari" }, true, noProject), "safari");
});

test("externalDestination・usualDestination: 入っていないブラウザは既定のブラウザで開く", () => {
  assert.equal(externalDestination("arc", env.installed), "default");
  assert.equal(externalDestination("chrome", env.installed), "chrome");
  assert.equal(externalDestination("default", []), "default");
  assert.equal(usualDestination({ link_open_in: "browser", external_browser: "arc" }, false, env), "default");
});

test("settleDestination: その回の選びで開く（覚えない）。Kickoff のブラウザが使えなければ外部のブラウザ、入っていないブラウザは既定", () => {
  const settings: LinkOpenSettings = { link_open_in: "kickoff", external_browser: "chrome" };
  assert.equal(settleDestination("safari", settings, env), "safari");
  assert.equal(settleDestination("kickoff", settings, env), "kickoff");
  assert.equal(settleDestination("kickoff", settings, noProject), "chrome");
  assert.equal(settleDestination("firefox", settings, env), "default");
  assert.equal(settleDestination("default", settings, env), "default");
});

test("destinationChoices: Kickoff のブラウザ → 区切り → 既定のブラウザ（名前）→ 入っているブラウザ。プロジェクトが分からなければ Kickoff を出さない", () => {
  assert.deepEqual(destinationChoices(env), [
    { value: "kickoff", label: "Kickoff のブラウザ", separator: false, missing: false },
    { value: "default", label: "既定のブラウザ（Safari）", separator: true, missing: false },
    { value: "chrome", label: "Google Chrome", separator: false, missing: false },
    { value: "safari", label: "Safari", separator: false, missing: false },
  ]);
  assert.deepEqual(
    destinationChoices({ installed: ["safari"], defaultName: null, kickoffAvailable: false }).map((c) => [c.value, c.label, c.separator]),
    [
      ["default", "既定のブラウザ", false],
      ["safari", "Safari", false],
    ],
  );
});

test("文言: 確認の画面のボタンは開く所に合わせ、右クリックの項目は既定のブラウザに名前を添える", () => {
  assert.equal(openButtonLabel("kickoff"), "Kickoff のブラウザで開く");
  assert.equal(openButtonLabel("default"), "既定のブラウザで開く");
  assert.equal(openButtonLabel("safari"), "Safari で開く");
  assert.equal(openButtonLabel("edge"), "Microsoft Edge で開く");
  assert.equal(menuItemLabel("default", "Safari"), "既定のブラウザ（Safari）で開く");
  assert.equal(menuItemLabel("chrome", "Safari"), "Google Chrome で開く");
  assert.equal(menuItemLabel("kickoff", null), "Kickoff のブラウザで開く");
  assert.equal(destinationLabel("brave", null), "Brave");
});

test("externalChoices: 設定の欄は既定のブラウザ → 区切り → 入っているブラウザ。選んでいるブラウザは入っていなくても残して missing", () => {
  assert.deepEqual(
    externalChoices(["chrome", "safari"], "Zen", "firefox").map((c) => [c.value, c.label, c.separator, c.missing]),
    [
      ["default", "既定のブラウザ（Zen）", false, false],
      ["chrome", "Google Chrome", true, false],
      ["safari", "Safari", false, false],
      ["firefox", "Firefox", false, true],
    ],
  );
  assert.deepEqual(
    externalChoices([], null).map((c) => c.value),
    ["default"],
  );
});

test("externalBrowserName: 既定のブラウザは名前が分かればその名前、分からなければ「既定のブラウザ」", () => {
  assert.equal(externalBrowserName("default", "Zen"), "Zen");
  assert.equal(externalBrowserName("default", null), "既定のブラウザ");
  assert.equal(externalBrowserName("chrome", "Zen"), "Google Chrome");
});
