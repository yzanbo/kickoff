import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { test } from "vitest";
import { CARD_FIELDS } from "./cardFields";
import { CHAT_SORT_KEYS } from "./chatSort";
import { storage } from "./storage";
import { DEFAULT_BOARD_VIEW, DEFAULT_CARD_HIDDEN, parseViewState, VIEW_ARCHIVES, VIEW_COLUMNS, VIEW_KINDS, VIEW_LANES, type BoardKind, type BoardLayoutState, type BoardViewState } from "./layout";
import { activeView, parseSavedViews, sameViewOf, sameViewState, type SavedView } from "./savedViews";
import { BASE_BOARD_DATA, BOARD_VALUES, boardModelOf } from "./testing";

const base: BoardViewState = { view: "board", lanes: "project", columns: "state", sort: { key: "active", dir: "desc" }, archive: "all" };
const view = (id: string, state: Partial<BoardViewState> = {}): SavedView => ({ id, name: `v${id}`, state: { ...base, ...state } });
/** いまの見え方（表示項目もいつも持つ） */
const current = (state: Partial<BoardLayoutState> = {}): BoardLayoutState => ({ ...base, cardHidden: [...DEFAULT_CARD_HIDDEN], ...state });

test("parseViewState: 合う形だけ読み、合わない項目があれば読まない（そのビューは画面に出さず、保存には残す）", () => {
  assert.deepEqual(parseViewState(base), base);
  assert.equal(parseViewState({ ...base, view: "gallery" }), undefined);
  assert.equal(parseViewState({ ...base, sort: { key: "x", dir: "asc" } }), undefined);
  assert.deepEqual(
    parseSavedViews([
      { id: "1", name: "a", state: base },
      { id: "2", name: "b", state: { view: "nope" } },
    ]).map((v) => v.id),
    ["1"],
  );
});

test("sameViewState: 表示・レーン・列の分け方・アーカイブ・並び順を比べる", () => {
  assert.equal(sameViewState(base, { ...base }, "all"), true);
  assert.equal(sameViewState(base, { ...base, view: "list" }, "all"), false);
  assert.equal(sameViewState(base, { ...base, sort: { key: "title", dir: "asc" } }, "all"), false);
  assert.equal(sameViewState(base, { ...base, lanes: "none" }, "all"), false);
  assert.equal(sameViewState({ ...base, columns: "state" }, { ...base, columns: "groupsState" }, "all"), false);
});

test("sameViewState: 覚えていても画面に出ない設定だけが違うものは、同じ見え方とみなす", () => {
  // フィード（全プロジェクトのボードだけ）は返答の新しい順の 1 列なので、レーン・列・並び順は出ない。アーカイブの絞り込みと表示項目は効く
  const feed: BoardViewState = { ...base, view: "feed" };
  assert.equal(sameViewState(feed, { ...feed, lanes: "worktree", columns: "none", sort: { key: "title", dir: "asc" } }, "all"), true);
  assert.equal(sameViewState(feed, { ...feed, archive: "active" }, "all"), false);
  assert.equal(sameViewState(feed, { ...feed, cardHidden: [] }, "all"), false);
  assert.equal(sameViewState(feed, base, "all"), false);
  // プロジェクトのボードのリストでは、グループの列を選べず状態の列で出る（ボードでは選べる）
  const list: BoardViewState = { ...base, view: "list", lanes: "none" };
  assert.equal(sameViewState(list, { ...list, columns: "groups" }, "project"), true);
  assert.equal(sameViewState({ ...list, view: "board" }, { ...list, view: "board", columns: "groups" }, "project"), false);
});

test("sameViewState: 表示・レーン・列のどの組でも、ボードに描くものが同じなら同じ見え方、違えば違う見え方", () => {
  const states = BOARD_VALUES.view.flatMap((v) => BOARD_VALUES.lanes.flatMap((lanes) => BOARD_VALUES.columns.map((columns) => ({ view: v, lanes, columns }))));
  for (const kind of ["project", "all"] as BoardKind[]) {
    const drawn = states.map((state) => JSON.stringify(boardModelOf(kind, state, BASE_BOARD_DATA)));
    for (const [i, a] of states.entries()) {
      for (const [j, b] of states.entries()) {
        assert.equal(sameViewState({ ...base, ...a }, { ...base, ...b }, kind), drawn[i] === drawn[j], `${kind} ${JSON.stringify(a)} ${JSON.stringify(b)}`);
      }
    }
  }
});

test("activeView: いまの見え方に合うビュー。いくつもあれば、最後に選んだもの → 表示項目まで同じもの → いちばん前", () => {
  const views = [view("別の表示", { view: "list" }), view("項目なし 1"), view("項目なし 2"), view("費用も", { cardHidden: ["model"] }), view("同じもの", { cardHidden: ["model"] })];
  const active = (state: BoardLayoutState, selectedId = "") => activeView(views, state, "all", selectedId)?.id;
  // 表示項目を持たないビューは、当てても表示項目を変えないので、表示項目が違っても合う
  for (const id of ["項目なし 2", "費用も", "同じもの"]) assert.equal(active(current({ cardHidden: ["model"] }), id), id);
  // 選んだビューが合わない・もうないときは、表示項目まで同じもの、なければいちばん前
  for (const id of ["", "別の表示", "消したビュー"]) assert.equal(active(current({ cardHidden: ["model"] }), id), "費用も", id);
  assert.equal(active(current({ cardHidden: ["cost"] }), "費用も"), "項目なし 1");
  assert.equal(active(current({ view: "feed" })), undefined);
});

test("sameViewOf: 表示項目だけが違うなら、同じビューはない（新しく保存できる）。同じものがいくつもあれば、最後に選んだものが先", () => {
  const views = [view("1"), view("2", { cardHidden: ["model"] }), view("3", { cardHidden: ["model"] })];
  const same = (cardHidden: BoardLayoutState["cardHidden"], selectedId = "") => sameViewOf(views, current({ cardHidden }), "all", selectedId)?.id;
  assert.equal(same([...DEFAULT_CARD_HIDDEN]), "1");
  assert.equal(same(["cost"], "1"), undefined);
  assert.deepEqual([same(["model"]), same(["model"], "3"), same(["model"], "1")], ["2", "3", "2"]);
});

test("parseViewState: 表示項目（cardHidden）は知っている項目だけ読み、配列でなければそのビューを読まない", () => {
  assert.deepEqual(parseViewState({ ...base, cardHidden: ["model", "gone", 3, "cost"] })?.cardHidden, ["model", "cost"]);
  assert.equal(parseViewState({ ...base, cardHidden: "model" }), undefined);
});

test("sameViewState: 表示項目は順によらず比べ、持たないビュー（初めからあるビュー）は初めの表示項目とみなす", () => {
  assert.equal(sameViewState({ ...base, cardHidden: ["cost", "model"] }, { ...base, cardHidden: ["model", "cost"] }, "all"), true);
  assert.equal(sameViewState({ ...base, cardHidden: ["model"] }, { ...base, cardHidden: [] }, "all"), false);
  assert.equal(sameViewState(base, { ...base, cardHidden: ["model"] }, "all"), false);
  assert.equal(sameViewState(base, { ...base, cardHidden: [...DEFAULT_CARD_HIDDEN].reverse() }, "all"), true);
});

test("プロジェクトのボードの初めのビュー: グループボード・状態ボード・グループリストの順で、どれも読める", () => {
  const views = parseSavedViews(storage.settings.viewsProject.initial);
  assert.deepEqual(
    views.map((v) => v.name),
    ["グループボード", "状態ボード", "グループリスト"],
  );
  assert.deepEqual(
    views.map((v) => [v.state.view, v.state.columns, v.state.lanes]),
    [
      ["board", "groups", "none"],
      ["board", "state", "none"],
      ["list", "state", "group"],
    ],
  );
  // すべて消したら [] を覚え、初めのビューに戻さない
  assert.equal(storage.settings.viewsProject.encode([]), "[]");
});

test("全プロジェクトのボードの初めのビュー: プロジェクト別グループボード・プロジェクト別リストの順で、どれも読める", () => {
  const views = parseSavedViews(storage.settings.viewsAll.initial);
  assert.deepEqual(
    views.map((v) => [v.name, v.state.view, v.state.columns, v.state.lanes]),
    [
      ["プロジェクト別グループボード", "board", "groups", "project"],
      ["プロジェクト別リスト", "list", "none", "project"],
    ],
  );
  assert.equal(storage.settings.viewsAll.encode([]), "[]");
});

// ── 保存したビューの形を守る（利用者が名前を付けて保存したものなので、項目や選べる値を変えたあとも読めるように） ──

test("保存したビューのキーは変えない（変えると、前の値は起動したときに消える。宣言の名前や持ち主を変えるなら、storedAs で前のキーを残す）", () => {
  assert.equal(storage.settings.viewsAll.key, "kickoff:board:views-all");
  assert.equal(storage.settings.viewsProject.key, "kickoff:board:views-project");
});

test("保存したビューは消えない所に置く（ids を付けると DB を作り直したとき、session にするとアプリを閉じたときに消える）", () => {
  for (const { key, ids, area } of [storage.settings.viewsAll, storage.settings.viewsProject]) assert.deepEqual({ ids, area }, { ids: false, area: "local" }, key);
});

/**
 * 保存してある形（文字のまま。書き換えない。落ちたら、読み方 parseViewState のほうを直す）。2 つ目は、表示項目を持たないビュー。
 * 項目を足したら、その項目の入ったビューを 1 つ足す（初めの値と違う値で）。表示項目を足したら、その名前を隠したビューを 1 つ足す
 * （知らない名前は飛ばして読むので、どこにも書いていない名前は、変えても気づけない）
 */
const STORED_JSON =
  '[{"id":"v1","name":"自分のビュー","state":{"view":"list","lanes":"worktree","columns":"groupsState","sort":{"key":"cost","dir":"asc"},"archive":"archived","cardHidden":["state","project","group","worktree","model","pending","turns","cost","context","active","created"]}},' +
  '{"id":"v2","name":"表示項目を持たないビュー","state":{"view":"feed","lanes":"none","columns":"none","sort":{"key":"title","dir":"asc"},"archive":"all"}}]';
/**
 * 上の JSON から読めるはずの値（項目や値の名前を変えたら、JSON でなくここを直す）。項目を足したら、前からあるビューにも、ないときに読む値を書く。
 * あとで初めの値を変えてここが落ちたら、読み方に前の値を残す（前からあるビューの見え方が、黙って変わらないように）
 */
const STORED_READS: readonly SavedView[] = [
  {
    id: "v1",
    name: "自分のビュー",
    state: {
      view: "list",
      lanes: "worktree",
      columns: "groupsState",
      sort: { key: "cost", dir: "asc" },
      archive: "archived",
      cardHidden: ["state", "project", "group", "worktree", "model", "pending", "turns", "cost", "context", "active", "created"],
    },
  },
  { id: "v2", name: "表示項目を持たないビュー", state: { view: "feed", lanes: "none", columns: "none", sort: { key: "title", dir: "asc" }, archive: "all" } },
];

/** 隠した表示項目の並びに意味はないので、順をそろえてから比べる（持たないビューは、持たないまま） */
const inOrder = ({ state, ...view }: SavedView): SavedView => ({ ...view, state: state.cardHidden ? { ...state, cardHidden: [...state.cardHidden].sort() } : state });

test("保存したビュー: 保存してある形が、どれも読めるはずの値で読める", () => {
  for (const setting of [storage.settings.viewsAll, storage.settings.viewsProject]) {
    assert.deepEqual(parseSavedViews(setting.decode(STORED_JSON) ?? []).map(inOrder), STORED_READS.map(inOrder));
  }
});

test("保存したビュー: どの項目も、初めの値と違う値が、保存してある形のどれかに入っている（初めの値だけだと、名前を変えて読めなくなっても気づけない）", () => {
  const read = parseSavedViews(storage.settings.viewsAll.decode(STORED_JSON) ?? []);
  for (const initial of Object.values(DEFAULT_BOARD_VIEW)) {
    for (const key of Object.keys(initial) as (keyof BoardLayoutState)[]) {
      const found = read.some(({ state }) => state[key] !== undefined && !isDeepStrictEqual(state[key], initial[key]));
      assert.ok(found, `初めの値と違う ${key} がない（足した項目なら、STORED_JSON に、その項目の入ったビューを 1 つ足し、STORED_READS にも書く。名前を変えたなら、読み方に読み替えを書く）`);
    }
  }
});

test("保存したビュー: いまの表示項目の名前は、どれも保存してある形のどれかに入っている", () => {
  const stored = parseSavedViews(storage.settings.viewsAll.decode(STORED_JSON) ?? []).flatMap(({ state }) => state.cardHidden ?? []);
  for (const field of CARD_FIELDS) {
    assert.ok(stored.includes(field), `表示項目 ${field} がない（足した項目なら、STORED_JSON に、その名前を隠したビューを 1 つ足し、STORED_READS にも書く。名前を変えたなら、読み方に読み替えを書く）`);
  }
});

/** どの項目も違う見本 2 つ（項目を足すと、ここに書くまで型の検査で落ちる） */
const SAMPLES: readonly [BoardLayoutState, BoardLayoutState] = [
  { view: "board", lanes: "project", columns: "state", sort: { key: "active", dir: "desc" }, archive: "all", cardHidden: ["model"] },
  { view: "list", lanes: "worktree", columns: "groups", sort: { key: "title", dir: "asc" }, archive: "active", cardHidden: ["cost"] },
];

test("見え方の項目は、どれも読み方（読むと元に戻る）と比べ方（1 つ違えば違う見え方）に入っている", () => {
  const [a, b] = SAMPLES;
  for (const state of SAMPLES) assert.deepEqual(parseViewState(JSON.parse(JSON.stringify(state))), state);
  for (const key of Object.keys(a) as (keyof BoardLayoutState)[]) assert.equal(sameViewState(a, { ...a, [key]: b[key] }, "all"), false, key);
});

/**
 * 項目がないビュー（その項目を足す前に保存したもの）の読み方。項目を足すと、ここに書くまで型の検査で落ちる。
 * required = 読まない（初めからある項目。ないなら壊れた値）/ filled = DEFAULT_BOARD_VIEW と同じ値で埋める（あとから足した項目）/
 * absent = ないまま読む（前からある設定を、あとから項目にしたとき。埋めると、いま選んでいる値が、前からあるビューを当てるたびに初めの値へ戻る）
 */
const WHEN_MISSING: Record<keyof BoardLayoutState, "required" | "filled" | "absent"> = {
  view: "required",
  lanes: "required",
  columns: "required",
  sort: "required",
  archive: "required",
  cardHidden: "absent",
};

test("parseViewState: 足りない項目は、項目ごとの決まり（WHEN_MISSING）で読む（ほかの項目は保存した値のまま）", () => {
  for (const key of Object.keys(WHEN_MISSING) as (keyof BoardLayoutState)[]) {
    const { [key]: _, ...missing } = SAMPLES[1];
    const reads = { required: undefined, filled: { ...missing, [key]: DEFAULT_BOARD_VIEW.all[key] }, absent: missing };
    assert.deepEqual(parseViewState(missing), reads[WHEN_MISSING[key]], key);
  }
});

const bothWays = (keys: readonly string[]) => keys.flatMap((key) => [{ key, dir: "asc" }, { key, dir: "desc" }]);

/**
 * いままでに保存できた値（文字のまま。選べる値を足したら、ここにも足す。消した・名前を変えた値も残し、読み方に読み替えを書く）。
 * 表示項目 cardHidden は、知らない名前を飛ばして読む決まりなので入れない
 */
const STORED_VALUES: Record<Exclude<keyof BoardLayoutState, "cardHidden">, readonly unknown[]> = {
  view: ["board", "list", "feed"],
  lanes: ["none", "group", "worktree", "project", "task"],
  columns: ["state", "groups", "groupsState", "none", "taskState"],
  archive: ["all", "active", "archived"],
  sort: bothWays(["title", "project", "group", "state", "worktree", "model", "turns", "cost", "context", "active", "created"]),
};

test("保存したビュー: いままでに保存できた値はどれも読め、いま選べる値はどれもその一覧にある", () => {
  for (const [key, values] of Object.entries(STORED_VALUES)) for (const value of values) assert.ok(parseViewState({ ...base, [key]: value }), `読めない（読み方に、読み替えを書く）: ${key} ${JSON.stringify(value)}`);
  // 知らない値を初めの値で読む書き方だと、値の名前を変えて読み替えを書き忘れても、上の確かめが通ってしまう
  for (const key of Object.keys(STORED_VALUES)) assert.equal(parseViewState({ ...base, [key]: "知らない値" }), undefined, `${key} は、知らない値なら読まない（初めの値にしない）`);
  const choices: typeof STORED_VALUES = {
    view: VIEW_KINDS,
    lanes: VIEW_LANES,
    columns: VIEW_COLUMNS,
    archive: VIEW_ARCHIVES,
    sort: bothWays(CHAT_SORT_KEYS),
  };
  for (const [key, values] of Object.entries(choices)) {
    const stored = STORED_VALUES[key as keyof typeof STORED_VALUES];
    for (const value of values) assert.ok(stored.some((v) => isDeepStrictEqual(v, value)), `STORED_VALUES に足す: ${key} ${JSON.stringify(value)}`);
  }
});
