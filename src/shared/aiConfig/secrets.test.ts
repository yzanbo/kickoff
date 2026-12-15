import assert from "node:assert/strict";
import { test } from "vitest";
import { findSecretSpans, isSecretKeyName, maskSecretText, maskSelectionText, SECRET_MASK } from "./secrets";

test("isSecretKeyName: 語で区切って秘密の名前を見分け、key 単独や後ろに語が続く設定名は伏せない", () => {
  // 伏せる名前
  for (const name of [
    "apiKey", "API_KEY", "api_key", "secret_key", "secretKey", "access_key", "privateKey",
    "token", "authToken", "GITHUB_TOKEN", "access_token", "refresh_token",
    "secret", "clientSecret", "WEBHOOK_SECRET",
    "password", "dbPassword", "DB_PASSWD", "user_pwd",
    "credential", "credentials", "authorization",
  ]) {
    assert.equal(isSecretKeyName(name), true, `${name} は伏せる`);
  }
  // 伏せない名前
  for (const name of [
    "key", "keybindings", "hotkey", "keyboard", "shortcutKey",
    "apiKeyHelper", "tokenPath", "secretFile", "passwordPrompt",
    "tokenUrl", "secretName", "maxTokens", "keyFormat",
    "model", "command", "args", "enabled", "env",
  ]) {
    assert.equal(isSecretKeyName(name), false, `${name} は伏せない`);
  }
});

test("findSecretSpans: JSON の env の値・秘密名のキー・許可コマンドのトークンを伏せ、プレースホルダと key は残す", () => {
  const json = JSON.stringify(
    {
      apiKeyHelper: "/usr/local/bin/get-key.sh",
      key: "cmd+k",
      apiKey: "plain-secret-value",
      env: {
        MY_VAR: "env-secret-123",
        REF_VAR: "${MY_ENV}",
      },
      permissions: {
        allow: [
          "Bash(GITHUB_TOKEN=ghp_1234567890abcdefghij1234 gh api /user)",
          "Bash(DB_PASSWORD=my-pass-99 psql)",
          "Bash(echo hello)",
        ],
      },
    },
    null,
    2,
  );
  const spans = findSecretSpans(json, "json");
  const masked = maskSecretText(json, spans);
  assert.ok(masked.includes('"/usr/local/bin/get-key.sh"'), "apiKeyHelper は伏せない");
  assert.ok(masked.includes('"cmd+k"'), "key 単独は伏せない");
  assert.ok(masked.includes('"${MY_ENV}"'), "環境変数参照は伏せない");
  assert.ok(!masked.includes("plain-secret-value"), "apiKey の値は伏せる");
  assert.ok(!masked.includes("env-secret-123"), "env の中の値は伏せる");
  assert.ok(!masked.includes("ghp_1234567890abcdefghij1234"), "コマンド内の GitHub トークンは伏せる");
  assert.ok(!masked.includes("my-pass-99"), "コマンド内の DB_PASSWORD= の値は伏せる");
  assert.ok(masked.includes(`GITHUB_TOKEN=${SECRET_MASK} gh api /user`), "トークン部分だけ伏せ字になる");
});

test("findSecretSpans: TOML の env セクション・秘密キー・JWT・OpenAI・Slack・AWS のトークンを伏せる", () => {
  const toml = [
    'model = "gpt-5"',
    'api_key = "custom-value-1"',
    "[mcp_servers.demo.env]",
    'CUSTOM_TOKEN = "abc12345"',
    'PLAIN_FLAG = "still-masked-in-env"',
    "[notes]",
    'a = "sk-proj-abcdefghijklmnopqrstuvwxyz1234"',
    'b = "xoxb-1234567890-abcdefghij"',
    'c = "AKIAIOSFODNN7EXAMPLE"',
    'd = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"',
  ].join("\n");
  const spans = findSecretSpans(toml, "toml");
  const masked = maskSecretText(toml, spans);
  assert.ok(masked.includes('model = "gpt-5"'));
  assert.ok(!masked.includes("custom-value-1"));
  assert.ok(!masked.includes("abc12345"));
  assert.ok(!masked.includes("still-masked-in-env"));
  assert.ok(!masked.includes("sk-proj-"));
  assert.ok(!masked.includes("xoxb-"));
  assert.ok(!masked.includes("AKIAIOSFODNN7EXAMPLE"));
  assert.ok(!masked.includes("eyJhbGciOiJIUzI1NiJ9"));
});

test("maskSelectionText: 選んだ範囲だけを伏せ字にし、選択外の文字は含めない", () => {
  const text = '{"apiKey": "secret-xyz", "model": "opus"}';
  const spans = findSecretSpans(text, "json");
  const start = text.indexOf('"apiKey"');
  const end = text.indexOf(', "model"');
  assert.equal(maskSelectionText(text, spans, start, end), `"apiKey": "${SECRET_MASK}"`);
});

test("findSecretSpans: TOML インラインテーブルとエスケープ引用符を正しく伏せる", () => {
  const toml = [
    "[mcp_servers.demo]",
    'env = { MY_VAR = "plain-secret", REF = "${MY_ENV}", QUOTED = "ab\\"cd-secret" }',
    'http_headers = { Authorization = "Custom secret123", Accept = "application/json" }',
    'api_key = "esc\\"key-tail"',
    'env.DOTTED_VAR = "dotted-secret"',
  ].join("\n");
  const spans = findSecretSpans(toml, "toml");
  const masked = maskSecretText(toml, spans);
  assert.ok(!masked.includes("plain-secret"), "インライン env テーブルの平文値は伏せる");
  assert.ok(!masked.includes("cd-secret"), "エスケープ引用符後の値も伏せる");
  assert.ok(!masked.includes("Custom secret123"), "http_headers の Authorization は伏せる");
  assert.ok(!masked.includes("esc\\"), "api_key のエスケープ含む値全体を伏せる");
  assert.ok(!masked.includes("key-tail"), "エスケープ以降の末尾も伏せる");
  assert.ok(!masked.includes("dotted-secret"), "ドット区切り env.DOTTED_VAR の値も伏せる");
  assert.ok(masked.includes('"${MY_ENV}"'), "環境変数参照は伏せない");
  assert.ok(masked.includes('"application/json"'), "秘密でない http_headers の値は残す");
});
