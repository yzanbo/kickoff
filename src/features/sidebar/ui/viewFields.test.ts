import assert from "node:assert/strict";
import { test } from "vitest";
import { BASE_COMBO } from "@shared/foundation/testing/combos";
import { viewNameRefusal } from "@/foundation/ui/lib/namedViews";
import { storage } from "./storage";
import { sidebarOrderCombos, sidebarViewCombos, sidebarViewValues } from "./testing";
import {
  activeSidebarView,
  describeSidebarView,
  newSidebarViewName,
  parseSidebarViews,
  parseSidebarViewState,
  patchOf,
  sameSidebarViewState,
  VIEW_FIELDS,
  viewField,
} from "./viewFields";
import { VIEW_KEYS, VIEW_SETTINGS, type SidebarView, type SidebarViewState, type ViewKey } from "./viewSettings";

const base: SidebarViewState = {
  layout: "stack",
  projectOrder: "recent",
  projectCompact: false,
  showArchivedProjects: false,
  grouping: "group",
  chatOrder: "recent",
  chatCompact: false,
  showArchivedChats: false,
  waitingOn: false,
  waitingScope: "top",
  waitingOrder: "project",
};
const view = (id: string, state: Partial<SidebarViewState> = {}): SidebarView => ({ id, name: `v${id}`, state: { ...base, ...state } });

test("parseSidebarViewState: 合う形だけ読み、知らない値があれば読まない（そのビューは画面に出さず、保存には残す）", () => {
  assert.deepEqual(parseSidebarViewState({ ...base, extra: 1 }), base);
  assert.equal(parseSidebarViewState({ ...base, layout: "grid" }), undefined);
  assert.equal(parseSidebarViewState({ ...base, chatCompact: "1" }), undefined);
  assert.equal(parseSidebarViewState(null), undefined);
});

/**
 * 項目がないビュー（その項目を足す前に保存したもの）の読み方。項目を足すと、ここに書くまで型の検査で落ちる。
 * initial = 設定の初めの値で埋める（項目と一緒に作った設定。足す前の見え方が初めの値のもの）/
 * absent = ないまま読む（前からある設定を、あとから項目にしたとき。埋めると、いま選んでいる値が、前からあるビューを当てるたびに初めの値へ戻る）
 */
const WHEN_MISSING: Record<ViewKey, "initial" | "absent"> = {
  layout: "initial",
  projectOrder: "initial",
  projectCompact: "initial",
  showArchivedProjects: "initial",
  grouping: "initial",
  chatOrder: "initial",
  chatCompact: "initial",
  showArchivedChats: "initial",
  waitingOn: "initial",
  waitingScope: "initial",
  waitingOrder: "initial",
};

test("parseSidebarViewState: 足りない項目は、項目ごとの決まり（WHEN_MISSING）で読む（ほかの項目は保存した値のまま）", () => {
  const initial = Object.fromEntries(VIEW_KEYS.map((k) => [k, VIEW_SETTINGS[k].initial])) as SidebarViewState;
  // どの項目も、設定の初めの値と違う見え方
  const saved = Object.fromEntries(VIEW_KEYS.map((k) => [k, viewField(k).choices.find((v) => v !== initial[k])])) as SidebarViewState;
  for (const key of VIEW_KEYS) {
    const { [key]: _, ...missing } = saved;
    assert.deepEqual(parseSidebarViewState(missing), WHEN_MISSING[key] === "absent" ? missing : { ...missing, [key]: initial[key] }, key);
  }
});

test("sameSidebarViewState: 要対応がオフどうしなら、出し方 × 並べ方は比べない", () => {
  assert.equal(sameSidebarViewState(base, { ...base, waitingScope: "only", waitingOrder: "status" }), true);
  const on = { ...base, waitingOn: true };
  assert.equal(sameSidebarViewState(on, { ...on, waitingScope: "only" }), false);
  assert.equal(sameSidebarViewState(on, { ...on, waitingOrder: "status" }), false);
  // プロジェクト内の上には並べ方を選べないので比べない
  assert.equal(sameSidebarViewState({ ...on, waitingScope: "project" }, { ...on, waitingScope: "project", waitingOrder: "status" }), true);
  assert.equal(sameSidebarViewState(base, { ...base, chatCompact: true }), false);
});

test("activeSidebarView: いまの見え方に合うビュー（同じ見え方のビューが並んでいれば、最後に選んだもの）", () => {
  const views = [view("1", { layout: "rail" }), view("2"), view("3")];
  // 設定の「新しいビュー」は、いまの見え方（2 と同じ）で 3 を足して選ぶ。2 に印が付くと、3 の中身を変えてもサイドバーに当たらない
  assert.equal(activeSidebarView(views, base, "3")?.id, "3");
  assert.equal(activeSidebarView(views, base, "2")?.id, "2");
  // 最後に選んだビューが、いまの見え方に合わない・もうない・まだ選んでいない → 合うもののうち、いちばん前
  for (const selected of ["1", "消したビュー", ""]) assert.equal(activeSidebarView(views, base, selected)?.id, "2", selected);
  assert.equal(activeSidebarView(views, { ...base, grouping: "none" }, "3"), undefined);
});

test("newSidebarViewName: 同じ名前のない番号（同じ名前かは、名前を付けるときと同じ決まりで見る）", () => {
  const named = (...names: string[]) => names.map((name, i) => ({ ...view(`${i}`), name }));
  assert.equal(newSidebarViewName([]), "ビュー 1");
  assert.equal(newSidebarViewName(named("ビュー 1", "ビュー 3")), "ビュー 2");
  // 全角の数字・空白、前後の空白が違うだけの名前は、同じ名前（番号だけ見て選ぶと、付けられない名前のビューができる）
  const views = named("ビュー １", "ビュー　2", " ビュー 3 ");
  assert.equal(newSidebarViewName(views), "ビュー 4");
  assert.equal(viewNameRefusal(views, newSidebarViewName(views)), null);
});

test("初めのビュー: 標準・コンパクト・要対応の順で、どれも読め、利用者が示した形", () => {
  const views = parseSidebarViews(storage.settings.savedViews.initial);
  assert.deepEqual(views.map((v) => v.name), ["標準", "コンパクト", "要対応"]);
  const [standard, compact, waiting] = views;
  assert.deepEqual(standard.state, { ...base, layout: "rail", showArchivedChats: true, waitingOn: true });
  assert.deepEqual(compact.state, { ...base, layout: "rail", projectCompact: true, chatCompact: true, waitingOn: true });
  assert.deepEqual(waiting.state, { ...base, waitingOn: true, waitingScope: "only" });
  assert.equal(sameSidebarViewState(standard.state, compact.state), false);
  assert.equal(sameSidebarViewState(standard.state, waiting.state), false);
});

// ── 保存したビューの形を守る（利用者が名前を付けて保存したものなので、項目や選べる値を変えたあとも読めるように） ──

test("保存したビューのキーは変えない（変えると、前の値は起動したときに消える。宣言の名前や持ち主を変えるなら、storedAs で前のキーを残す）", () => {
  assert.equal(storage.settings.savedViews.key, "kickoff:sidebar:saved-views");
});

test("保存したビューは消えない所に置く（ids を付けると DB を作り直したとき、session にするとアプリを閉じたときに消える）", () => {
  const { ids, area } = storage.settings.savedViews;
  assert.deepEqual({ ids, area }, { ids: false, area: "local" });
});

/**
 * 保存してある形（文字のまま。書き換えない。落ちたら、読み方 parseSidebarViewState のほうを直す）。2 つ目は、要対応がオフのビュー。
 * 3 つ目は、要対応の出し方と並べ方（waitingScope・waitingOrder）が 1 つの項目 waitingView だった形のビュー（waitingView は読まない）。
 * 項目を足したら、その項目の入ったビューを 1 つ足す（設定の初めの値と違う値で）
 */
const STORED_JSON =
  '[{"id":"v1","name":"自分のビュー","state":{"layout":"slide","projectOrder":"manual","projectCompact":true,"showArchivedProjects":true,"grouping":"task","chatOrder":"status","chatCompact":false,"showArchivedChats":true,"waitingOn":true,"waitingScope":"only","waitingOrder":"status"}},' +
  '{"id":"v2","name":"要対応がオフのビュー","state":{"layout":"stack","projectOrder":"recent","projectCompact":false,"showArchivedProjects":false,"grouping":"none","chatOrder":"recent","chatCompact":true,"showArchivedChats":false,"waitingOn":false,"waitingScope":"top","waitingOrder":"project"}},' +
  '{"id":"v3","name":"要対応の出し方を持たないビュー","state":{"layout":"rail","projectOrder":"manual","projectCompact":true,"showArchivedProjects":false,"grouping":"worktree","chatOrder":"manual","chatCompact":false,"showArchivedChats":true,"waitingOn":true,"waitingView":"filter"}}]';
/**
 * 上の JSON から読めるはずの値（項目や値の名前を変えたら、JSON でなくここを直す）。項目を足したら、前からあるビューにも、ないときに読む値を書く
 * （3 つ目の waitingScope・waitingOrder もそう。設定の初めの値で読む）。
 * あとで設定の初めの値を変えてここが落ちたら、読み方に前の値を残す（前からあるビューの見え方が、黙って変わらないように）
 */
const STORED_READS: readonly SidebarView[] = [
  {
    id: "v1",
    name: "自分のビュー",
    state: {
      layout: "slide",
      projectOrder: "manual",
      projectCompact: true,
      showArchivedProjects: true,
      grouping: "taskState",
      chatOrder: "status",
      chatCompact: false,
      showArchivedChats: true,
      waitingOn: true,
      waitingScope: "only",
      waitingOrder: "status",
    },
  },
  {
    id: "v2",
    name: "要対応がオフのビュー",
    state: {
      layout: "stack",
      projectOrder: "recent",
      projectCompact: false,
      showArchivedProjects: false,
      grouping: "none",
      chatOrder: "recent",
      chatCompact: true,
      showArchivedChats: false,
      waitingOn: false,
      waitingScope: "top",
      waitingOrder: "project",
    },
  },
  {
    id: "v3",
    name: "要対応の出し方を持たないビュー",
    state: {
      layout: "rail",
      projectOrder: "manual",
      projectCompact: true,
      showArchivedProjects: false,
      grouping: "worktree",
      chatOrder: "manual",
      chatCompact: false,
      showArchivedChats: true,
      waitingOn: true,
      waitingScope: "top",
      waitingOrder: "project",
    },
  },
];

test("保存したビュー: 保存してある形が、どれも読めるはずの値で読める。初めのビューも捨てない", () => {
  assert.deepEqual(parseSidebarViews(storage.settings.savedViews.decode(STORED_JSON) ?? []), STORED_READS);
  // 当てたあとの見え方は、どの項目も値を持つ。ない項目を比べ方で扱わないと、当てても選んでいるビューにならない
  const initialState = Object.fromEntries(VIEW_KEYS.map((k) => [k, VIEW_SETTINGS[k].initial])) as SidebarViewState;
  for (const { name, state } of STORED_READS) assert.ok(sameSidebarViewState(state, { ...initialState, ...state }), `${name} は、当てたあとも選んでいるビューにならない（ない項目を、比べ方で扱う）`);
  const initial = storage.settings.savedViews.initial;
  assert.equal(parseSidebarViews(initial).length, initial.length);
});

test("前の値「タスク別」: 設定も保存したビューも「タスクの状態別」に読み替わり、選んでいたビューは選んだまま（変更の印は出ない）", () => {
  const { grouping } = VIEW_SETTINGS;
  assert.equal(grouping.decode("task"), "taskState");
  const views = parseSidebarViews(storage.settings.savedViews.decode(STORED_JSON) ?? []);
  const current = { ...(STORED_READS[0]!.state as SidebarViewState), grouping: grouping.decode("task") as SidebarViewState["grouping"] };
  assert.equal(activeSidebarView(views, current, "v1")?.id, "v1");
});

test("保存したビュー: どの項目も、設定の初めの値と違う値が、保存してある形のどれかに入っている（初めの値だけだと、名前を変えて読めなくなっても、初めの値で埋まって気づけない）", () => {
  const read = parseSidebarViews(storage.settings.savedViews.decode(STORED_JSON) ?? []);
  for (const key of VIEW_KEYS) {
    const found = read.some(({ state }) => state[key] !== undefined && state[key] !== VIEW_SETTINGS[key].initial);
    assert.ok(found, `初めの値と違う ${key} がない（足した項目なら、STORED_JSON に、その項目の入ったビューを 1 つ足し、STORED_READS にも書く。名前を変えたなら、読み方に読み替えを書く）`);
  }
});

/** いままでに保存できた値（文字のまま。選べる値を足したら、ここにも足す。消した・名前を変えた値も残し、読み方に読み替えを書く） */
const STORED_VALUES: Record<ViewKey, readonly (string | boolean)[]> = {
  layout: ["stack", "slide", "rail"],
  projectOrder: ["manual", "recent"],
  projectCompact: [true, false],
  showArchivedProjects: [true, false],
  grouping: ["none", "group", "worktree", "task", "taskState"],
  chatOrder: ["recent", "status", "manual"],
  chatCompact: [true, false],
  showArchivedChats: [true, false],
  waitingOn: [true, false],
  waitingScope: ["only", "top", "project"],
  waitingOrder: ["project", "status"],
};

test("保存したビュー: いままでに保存できた値はどれも読め、いま選べる値はどれもその一覧にある", () => {
  for (const [key, values] of Object.entries(STORED_VALUES)) for (const value of values) assert.ok(parseSidebarViewState({ ...base, [key]: value }), `読めない（読み方に、読み替えを書く）: ${key} ${value}`);
  for (const key of VIEW_KEYS) for (const value of viewField(key).choices) assert.ok(STORED_VALUES[key].includes(value), `STORED_VALUES に足す: ${key} ${value}`);
});

test("patchOf: プロジェクト内の上にするときは並べ方をプロジェクト別に戻す（ほかの出し方はそのまま）", () => {
  assert.deepEqual(patchOf("waitingScope", "project"), { waitingScope: "project", waitingOrder: "project" });
  assert.deepEqual(patchOf("waitingScope", "only"), { waitingScope: "only" });
  assert.deepEqual(patchOf("chatCompact", true), { chatCompact: true });
});

test("describeSidebarView: 行ごとに選んだものの短い名前。要対応がオフなら出し方は書かない", () => {
  assert.equal(describeSidebarView(base), "プロジェクト: 縦並び・最近順・2 行 / チャット: グループ別・最近順・2 行 / 要対応: オフ");
  assert.equal(
    describeSidebarView({ ...base, showArchivedProjects: true, waitingOn: true, waitingScope: "project" }),
    "プロジェクト: 縦並び・最近順・2 行・アーカイブを表示 / チャット: グループ別・最近順・2 行 / 要対応: プロジェクト内・プロジェクト別",
  );
});

test("項目の表（VIEW_FIELDS）は、入口（viewSettings.ts）の項目と同じキーを同じ順に持つ（行の中のボタンとビューの説明はこの順）", () => {
  assert.deepEqual(Object.keys(VIEW_FIELDS), VIEW_KEYS);
});

test("メニューの並び（VIEW_FIELDS の choices）と保存の宣言の選べる値は、同じ値の集まり", () => {
  const declared = sidebarViewValues();
  for (const k of VIEW_KEYS) {
    const menu = [...viewField(k).choices].map(String).sort();
    assert.deepEqual(menu, [...declared[k]].map(String).sort(), k);
  }
});

test("見え方の組: 基準から始まり名前は重ならず、並びに効く項目のすべての組は重なりを除いて 1,728", () => {
  const combos = sidebarViewCombos();
  assert.equal(combos[0]?.name, BASE_COMBO);
  assert.equal(new Set(combos.map((c) => c.name)).size, combos.length);
  assert.ok(combos.every((c, i) => combos.slice(0, i).every((d) => !sameSidebarViewState(d.state, c.state))), "効かない項目を変えただけの組は除く");
  // 9 項目の掛け合わせ 3,456 から、要対応がオフ（出し方・並べ方が効かない）とプロジェクト内（並べ方が効かない）の重なりを除く
  assert.equal(sidebarOrderCombos().length, 1728);
});
