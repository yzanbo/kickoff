import { expect, test } from "vitest";
import { mount, run } from "@/foundation/ui/testing/render";
import { useMonacoFindView } from "./monacoFindOptions";

type FindState = NonNullable<Parameters<typeof useMonacoFindView>[0]>;
type Listener = Parameters<FindState["onFindReplaceStateChange"]>[0];

/** Monaco の検索の様子の代わり（本物と同じく、同じ物の中身を書き換えてから知らせる） */
function fakeState() {
  const listeners = new Set<Listener>();
  const state = {
    searchString: "",
    replaceString: "",
    isRevealed: false,
    isReplaceRevealed: false,
    matchesCount: 0,
    matchesPosition: 0,
    matchCase: false,
    wholeWord: false,
    isRegex: false,
    change(next: object) {
      Object.assign(state, next);
      for (const l of listeners) l({});
    },
    onFindReplaceStateChange(l: Listener) {
      listeners.add(l);
      return { dispose: () => void listeners.delete(l) };
    },
  };
  return { state, listeners };
}

test("Monaco の検索の様子が変わると描き直し、描かない所だけの変化では描き直さない。隠れたら見張りもやめる", async () => {
  const { state, listeners } = fakeState();
  let drawn = 0;
  function Part({ onDraw }: { onDraw: () => void }) {
    const view = useMonacoFindView(state);
    onDraw();
    return <p>{view?.isRevealed ? `${view.searchString} ${view.matchesPosition}/${view.matchesCount}` : "閉じている"}</p>;
  }
  const m = await mount(() => <Part onDraw={() => drawn++} />);
  expect(m.host.textContent).toBe("閉じている");
  await run(() => state.change({ isRevealed: true, searchString: "語", matchesCount: 3 }));
  expect(m.host.textContent).toBe("語 0/3");
  await run(() => state.change({ matchesPosition: 2 }));
  expect(m.host.textContent).toBe("語 2/3");
  const before = drawn;
  await run(() => state.change({ matchCase: true }));
  expect(drawn).toBe(before);
  // 隠れている間に変わっても、戻したときにいまの様子を出す
  await m.toBack();
  expect(listeners.size).toBe(0);
  state.change({ matchesPosition: 3 });
  await m.toFront();
  expect(m.host.textContent).toBe("語 3/3");
});
