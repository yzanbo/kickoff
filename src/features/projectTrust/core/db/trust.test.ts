import { test } from "vitest";
import assert from "node:assert/strict";
import type { BusEvent } from "@shared/foundation/contract";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { testStore } from "@/app/core/testing/testStore";
import { createTrustStore } from "./trust";

function setup() {
  const store = testStore();
  const events: BusEvent[] = [];
  const project = store.projects.create({ name: "p", repo_path: tempDir(), provider: "claude" });
  return { store, events, project, trust: createTrustStore(store.db, (e) => events.push(e)) };
}

test("行のないプロジェクトは未確認。信頼したら、いまある MCP を使うと覚えて 1 回だけ知らせる", () => {
  const { trust, project, events } = setup();
  assert.deepEqual(trust.get(project.id), { project_id: project.id, trust: null, decided_at: null, mcps: [] });
  const decided = trust.decide(project.id, "trusted", [{ file: ".mcp.json", name: "db" }]);
  assert.equal(decided.trust, "trusted");
  assert.deepEqual(decided.mcps.map((m) => [m.file, m.name, m.answer]), [[".mcp.json", "db", "use"]]);
  assert.deepEqual(events, [{ type: "project_trust", trust: decided }]);
});

test("取り消して信頼し直しても、使わないにした MCP は使うに戻さない。信頼しないなら MCP は覚えない", () => {
  const { trust, project } = setup();
  trust.decide(project.id, "trusted", [{ file: ".mcp.json", name: "db" }]);
  trust.answer(project.id, [{ file: ".mcp.json", name: "db", answer: "skip" }]);
  trust.decide(project.id, "untrusted", [{ file: ".mcp.json", name: "web" }]);
  assert.deepEqual(trust.get(project.id).mcps.map((m) => m.name), ["db"]);
  const again = trust.decide(project.id, "trusted", [{ file: ".mcp.json", name: "db" }, { file: ".mcp.json", name: "web" }]);
  assert.deepEqual(again.mcps.map((m) => [m.name, m.answer]), [["db", "skip"], ["web", "use"]]);
});

test("忘れた MCP は答えていないに戻り、プロジェクトを消すと一緒に消える", () => {
  const { trust, project, store } = setup();
  trust.decide(project.id, "trusted", [{ file: ".mcp.json", name: "db" }]);
  assert.deepEqual(trust.forget(project.id, [{ file: ".mcp.json", name: "db" }]).mcps, []);
  store.db.prepare("DELETE FROM projects WHERE id = ?").run(project.id);
  assert.equal(trust.get(project.id).trust, null);
});
