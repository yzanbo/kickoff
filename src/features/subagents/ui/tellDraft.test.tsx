import { expect, test } from "vitest";
import { makeAttachment } from "@shared/chat/testing";
import { useDraftFiles } from "@/features/composer/ui";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { tellDraftOf } from "./tellDraft";

test("サブエージェントへの入力欄の添付は、文を打っても・裏に回して戻しても消えず、ほかのサブエージェントの欄には出ない", async () => {
  installMemoryStorage();
  const draft = tellDraftOf(1, "a");
  draft.write({ attachments: [makeAttachment("f")] });
  let shown: string[] = [];
  function Part({ tell }: { tell: (ids: string[]) => void }) {
    tell(useDraftFiles(draft).attachments.map((x) => x.id));
    return null;
  }
  const m = await mount(() => <Part tell={(ids) => (shown = ids)} />);
  await run(() => draft.write({ text: "打った文" }));
  expect(shown).toEqual(["f"]);
  await m.toBack();
  await m.toFront();
  expect({ shown, saved: tellDraftOf(1, "a").read().attachments.length, other: tellDraftOf(1, "b").read().attachments.length }).toEqual({ shown: ["f"], saved: 1, other: 0 });
});
