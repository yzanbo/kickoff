import assert from "node:assert/strict";
import { useEffect } from "react";
import { test } from "vitest";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount } from "@/foundation/ui/testing/render";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { AppShell } from "./AppShell";
import { appHosts } from "./points";

installMemoryStorage();
const watch = (log: string[], id: string) => () => (log.push(`+${id}`), () => void log.push(`-${id}`));

test("start は登録の順に、hook の物と並んで始まり、外れるときに止まる。別ウィンドウだけの物は始めない", async () => {
  const log: string[] = [];
  useTestContributions([
    appHosts.item({ id: "a", windows: "main", start: watch(log, "a") }),
    appHosts.item({ id: "b", windows: "both", useEffect: () => useEffect(watch(log, "b"), []) }),
    appHosts.item({ id: "c", windows: "both", start: watch(log, "c") }),
    appHosts.item({ id: "d", windows: "popout", start: watch(log, "d") }),
    appHosts.item({ id: "e", windows: "main", start: () => void log.push("+e") }),
  ]);
  let shown = true;
  const v = await mount(() => (shown ? <AppShell window="main" projectId={undefined}>{null}</AppShell> : null));
  assert.deepEqual(log, ["+a", "+b", "+c", "+e"]);
  await v.draw();
  assert.equal(log.length, 4);
  shown = false;
  await v.draw();
  assert.deepEqual(log.slice(4), ["-a", "-b", "-c"]);
});
