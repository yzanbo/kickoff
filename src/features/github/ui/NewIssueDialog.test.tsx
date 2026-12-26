import { expect, onTestFinished, test, vi } from "vitest";
import { DialogHost } from "@/foundation/ui/kit/openDialog";
import { swapContributions } from "@/foundation/ui/points";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { heldResponse } from "@/foundation/ui/testing/heldFetch";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { openNewIssue } from "./NewIssueDialog";
import { storage } from "./storage";

installMemoryStorage();

const PROJECT = 9256;

test("「issue にする」の文は、残っていた書きかけの後ろに 1 回だけ足す。閉じたら書きかけを残さない", async () => {
  onTestFinished(swapContributions([]));
  vi.stubGlobal("fetch", heldResponse);
  // 書いた所の覚え（useFieldMemory）が、欄が見える所に来るのを見張る
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  const body = storage.settings.newIssueBody(PROJECT);
  const m = await mount(() => <DialogHost />, { strict: true });
  const cancel = () => run(() => [...m.host.querySelectorAll("button")].find((b) => b.textContent?.includes("キャンセル"))!.click());

  await run(() => openNewIssue(PROJECT, { body: "選んだ文" }));
  expect(m.host.querySelector("dialog")).toBeTruthy();
  expect(readSetting(body)).toBe("選んだ文");
  await cancel();
  expect(m.host.querySelector("dialog")).toBeNull();
  expect(readSetting(body)).toBe("");

  writeSetting(body, "書きかけ\n\n");
  await run(() => openNewIssue(PROJECT, { body: "選んだ文" }));
  expect(readSetting(body)).toBe("書きかけ\n\n選んだ文");
  // 書き直して消しても、足し直さない
  await run(() => writeSetting(body, ""));
  expect(readSetting(body)).toBe("");
  await cancel();

  writeSetting(body, "書きかけ");
  await run(() => openNewIssue(PROJECT));
  expect(readSetting(body)).toBe("書きかけ");
  await cancel();
});
