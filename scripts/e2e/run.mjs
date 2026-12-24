// 合否の付く通しの確かめ。決まったデータの開発版（npm run fixture:seed → npm run dev:fixture。CDP 9335・コア 4319）につなぎ、
// scripts/e2e/scenarios/<名前>.mjs を名前の順に（名前を渡せばそれだけ）流す。
//
//   node scripts/e2e/run.mjs [名前…]
//
// 1 本の形は { name, title, setup(ctx), act(ctx), expect(ctx), cleanup?(ctx) }。expect が投げたら落ちた本として名前と期待・実際を出す。
// 1 本ごとに localStorage を保存して流し、終わったら戻す（cleanup は落ちても流す。API で変えたものを戻す）。
// 画面の時計は決まった起点（FIXTURE.now）から進める。1 本でも落ちれば終了コード 1。AI に送る操作は入れない（開発版に選べる偽の AI がないため）。
// コミットのフックには入れない（遅く、画面の動きで揺れうるため）。ステップごとに手で流す
import fs from "node:fs";
import path from "node:path";
import { api, cdpPort, connectPage, connectPopout, rendererModule, resetPage, withSavedStorage } from "../devtools/cdp.mjs";
import { fixedClockSource } from "../devtools/clock.mjs";
import { FIXTURE, readFixture } from "../devtools/fixture.mjs";
import { click, press } from "../devtools/input.mjs";

const SCENARIOS_DIR = path.join(import.meta.dirname, "scenarios");

/** 画面の式が真になるまで待ち、その値を返す（rAF ごと。ウィンドウが隠れて rAF が来なくても 50ms ごとに見る）。決め打ちの時間では待たない */
async function waitFor(page, expr, label, { timeoutMs = 5000 } = {}) {
  const value = await page.evaluate(`(async () => {
    const t0 = performance.now();
    while (performance.now() - t0 < ${timeoutMs}) {
      const value = await (async () => (${expr}))();
      // 要素は値として持ち帰れないので、見つかったことだけを返す
      if (value) return value instanceof Node ? true : value;
      await new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 50); });
    }
    return null;
  })()`);
  if (!value) throw new Error(`${timeoutMs / 1000} 秒待っても「${label}」になりません`);
  return value;
}

/** 1 本に渡す道具（state は setup・act・expect の間で値を受け渡す入れ物） */
function makeContext(page, fixture, scripts) {
  return {
    page,
    fixture,
    state: {},
    /** 決まったデータの開発版の API */
    api: (method, route, body) => api(method, route, body, { port: FIXTURE.api, dataDir: FIXTURE.dataDir }),
    /** 保存を空にして（local だけを置き）hash の画面を読み込み直す */
    open: (hash, local = {}) => resetPage(page, { local, hash, clearSession: true }),
    /**
     * 保存を空にしてプロジェクトの画面を読み込み直し、ツールパネルでその画面を見せる（ボード・チャット以外の画面はどれもツールパネルで開く）。
     * request でファイル・ノートを開く（画面の開く関数 openToolView をそのまま呼ぶ。開発版は同じ URL のモジュールが同じ実体）
     */
    openSide: async (projectId, view, request = null) => {
      await resetPage(page, { local: {}, hash: `#/projects/${projectId}`, clearSession: true });
      const module = rendererModule("src/features/projects/ui/toolPanel/toolViewOpenRequests.ts");
      await page.evaluate(`(async () => { (await import(${JSON.stringify(module)})).openToolView(${projectId}, ${JSON.stringify(view)}, ${JSON.stringify(request)}); return 1; })()`);
    },
    press: (key, modifiers) => press(page, key, modifiers),
    /** 本物のマウスで押す（element は、要素を返す式。ピントの動き・押した知らせまで見る場面で） */
    click: (element, options) => click(page, element, options),
    eval: (expr) => page.evaluate(expr),
    /** 開いている別ウィンドウ（kind は docs など）につなぐ。なければ null（使い終えたら close） */
    popout: (kind) => connectPopout(kind, { port: FIXTURE.cdp }),
    waitFor: (expr, label, opts) => waitFor(page, expr, label, opts),
    /** 次に読み込む画面から流す文を足す（その本が終わったら外す） */
    addScript: async (source) => scripts.push((await page.send("Page.addScriptToEvaluateOnNewDocument", { source })).identifier),
  };
}

/** 1 本を流す。通れば null、落ちれば理由（後片付けも落ちたら、そのあとに添える。後片付けの失敗で、確かめが落ちた理由を隠さない） */
async function runOne(page, fixture, scenario) {
  const scripts = [];
  const ctx = makeContext(page, fixture, scripts);
  const reasons = [];
  /** 落ちたら理由を控えて続ける */
  const attempt = async (label, run) => {
    try {
      await run();
    } catch (e) {
      reasons.push(`${label}${e instanceof Error ? e.message : String(e)}`);
    }
  };
  await attempt("保存を戻せない: ", () =>
    withSavedStorage(page, async () => {
      await attempt("", async () => {
        await scenario.setup(ctx);
        await scenario.act(ctx);
        await scenario.expect(ctx);
      });
      // 戻す読み込み直しに差し替えを持ち込まない
      for (const identifier of scripts) await page.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }).catch(() => {});
      await attempt("後片付け: ", () => scenario.cleanup?.(ctx));
    }),
  );
  return reasons.length ? reasons.join("\n") : null;
}

const names = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const files = fs.readdirSync(SCENARIOS_DIR).filter((f) => f.endsWith(".mjs")).sort();
const chosen = names.length ? names.map((n) => `${n}.mjs`) : files;
const unknown = chosen.filter((f) => !files.includes(f));
if (unknown.length) {
  console.error(`知らない通しの確かめ: ${unknown.join("・")}（あるもの: ${files.map((f) => f.slice(0, -4)).join("・")}）`);
  process.exit(2);
}

const fixture = readFixture();
const page = await connectPage({ port: cdpPort([...process.argv, "--fixture"]) });
const started = Date.now();
const failed = [];
try {
  await page.send("Page.enable");
  const { identifier } = await page.send("Page.addScriptToEvaluateOnNewDocument", { source: fixedClockSource(FIXTURE.now) });
  try {
    for (const file of chosen) {
      const { default: scenario } = await import(path.join(SCENARIOS_DIR, file));
      const t0 = Date.now();
      const error = await runOne(page, fixture, scenario);
      const seconds = ((Date.now() - t0) / 1000).toFixed(1);
      if (error) {
        failed.push(scenario.name);
        console.log(`✗ ${scenario.name}（${scenario.title}）${seconds} 秒\n${error.replace(/^/gm, "    ")}`);
      } else console.log(`✓ ${scenario.name}（${scenario.title}）${seconds} 秒`);
    }
  } finally {
    await page.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }).catch(() => {});
  }
} finally {
  page.close();
}
console.log(`${chosen.length} 本中 ${chosen.length - failed.length} 本が通った（${((Date.now() - started) / 1000).toFixed(0)} 秒）${failed.length ? `。落ちた: ${failed.join("・")}` : ""}`);
if (failed.length) process.exitCode = 1;
