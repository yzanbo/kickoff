// 作業場所の .codex/config.toml の MCP を止める: リポジトリの表を写し、enabled = false を足してスレッドの上書きで渡す
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { turnParams } from "@/features/ai/core/providers/testing/contract";
import { stoppedMcpOverrides, threadOverrides } from "./config";
import { stoppedServerTables } from "./projectMcps";

const at = (name: string, file = ".codex/config.toml") => ({ file, name });

test("止める表: .codex/config.toml の名前だけを写す（Codex が受け付けない名前・ない名前・ほかの設定ファイルの名前は外す）", () => {
  const cwd = tempDir();
  fs.mkdirSync(path.join(cwd, ".codex"));
  fs.writeFileSync(path.join(cwd, ".codex/config.toml"), '[mcp_servers.db]\ncommand = "node"\nargs = ["db.mjs"]\n\n[mcp_servers."a.b"]\ncommand = "x"\n');
  assert.deepEqual(stoppedServerTables(cwd, [at("db"), at("a.b"), at("gone"), at("db", ".mcp.json")]), { db: { command: "node", args: ["db.mjs"] } });
  // 設定ファイルがない・止めるものがない
  assert.deepEqual(stoppedServerTables(tempDir(), [at("db")]), {});
  assert.deepEqual(stoppedServerTables(cwd), {});
});

test("上書き: 写した表に enabled = false を足して mcp_servers.<名前> で渡す（止めるものがなければ足さない）", () => {
  const tables = { db: { command: "node", args: ["db.mjs"] } };
  assert.deepEqual(stoppedMcpOverrides(tables), { "mcp_servers.db": { command: "node", args: ["db.mjs"], enabled: false } });
  const config = threadOverrides(turnParams(), "kickoff-test", tables).config ?? {};
  assert.deepEqual(config["mcp_servers.db"], { command: "node", args: ["db.mjs"], enabled: false });
  assert.equal(threadOverrides(turnParams(), "kickoff-test").config?.["mcp_servers.db"], undefined);
});
