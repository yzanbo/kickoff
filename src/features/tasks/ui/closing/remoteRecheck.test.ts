import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { ClosingPlan } from "@shared/tasks/closing";
import type { WorktreeCleanupJob } from "@shared/worktrees/cleanup";
import { publishServerEvent, publishServerOpen } from "@/foundation/ui/api/events";
import { onRemoteMayChange } from "./remoteRecheck";

const plan: ClosingPlan = { chats: 0, pinned: 0, working: [], waiting: 0, items: [{ kind: "remote_branch", remote: "origin", branch: "feat", also_in: [] }] };
const job: WorktreeCleanupJob = { id: "1", project_id: 7, path: null, branch: "feat", window_id: null, steps: ["remote"] };

test("GitHub 側を聞き直すのは、計画に出ているブランチを裏で消し終えたときと、サーバーにつなぎ直したとき。やめたあとは呼ばない", () => {
  let asked = 0;
  const off = onRemoteMayChange(7, plan, () => void asked++);
  onTestFinished(off);
  publishServerEvent({ type: "worktree_cleanup", ...job, state: "started" });
  publishServerEvent({ type: "worktree_cleanup", ...job, branch: "ほか", state: "done" });
  assert.equal(asked, 0);
  publishServerEvent({ type: "worktree_cleanup", ...job, state: "done" });
  assert.equal(asked, 1);
  publishServerOpen();
  assert.equal(asked, 2);
  off();
  publishServerOpen();
  publishServerEvent({ type: "worktree_cleanup", ...job, state: "done" });
  assert.equal(asked, 2);
});
