import assert from "node:assert/strict";
import { test } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { hasTrustFileOpener, openTrustFile } from "./trustFileOpener";
import { trustFileOpener, type TrustFileOpenArgs, type TrustFileOpener } from "./index";

test("trustFileOpener: 登録がなければ何もしない、登録があれば開く頼みを渡す", () => {
  useTestContributions([]);
  assert.equal(hasTrustFileOpener(), false);
  openTrustFile({ projectId: 1, worktree: null, file: ".mcp.json", fromDialog: false });

  const opened: TrustFileOpenArgs[] = [];
  const opener: TrustFileOpener = { open: (args) => void opened.push(args) };
  useTestContributions([trustFileOpener.item(opener)]);
  assert.equal(hasTrustFileOpener(), true);
  openTrustFile({ projectId: 2, worktree: "/repo/wt", file: ".claude/settings.json", fromDialog: true });
  assert.deepEqual(opened, [{ projectId: 2, worktree: "/repo/wt", file: ".claude/settings.json", fromDialog: true }]);
});
