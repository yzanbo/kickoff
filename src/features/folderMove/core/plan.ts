// 引っ越しの手順を作る（純粋。ディスクは読まず、渡された一覧から決める）。
// 種類の見分けは、画面の古いリンクの探し直し（@shared/tasks/relocate）と同じ決まりを使う（引っ越した先と、リンクを当てる先がずれないように）
import type { MovedArea } from "@shared/foundation/pathMoves";
import { MOVED_ROOTS, targetInTask, type AreaMoves } from "@shared/folderMove/pathMap";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { CANDIDATE_FOLDER, parseTaskFolder, TASK_ROOT } from "@shared/tasks/names";
import { OLD_CANDIDATE_FOLDER, OLD_DESIGN_DIR, OLD_DESIGN_FILES, OLD_REVIEW_DIRS } from "@shared/tasks/oldNames";
import { FINDER_FILE, NoteTree, type PlanStep, type TreeEntry } from "./noteTree";
import { specialTarget } from "./special";

/** 1 つの置き場の手順（パスはどれも置き場のフォルダからの相対） */
export interface AreaPlan {
  steps: PlanStep[];
  moves: AreaMoves;
  /** 決まった名前が使われていたので、元の名前のまま新しいフォルダに入れたもの（入れた先） */
  renamedAside: string[];
  /** 動かしたあとの、中のファイル */
  files: { was: string; path: string }[];
  /** 録音のフォルダがあるか（空でも） */
  hasRecordings: boolean;
}

const OLD_DIRS: readonly string[] = [OLD_DESIGN_DIR, ...Object.values(OLD_REVIEW_DIRS)];
const parentOf = (path: string): string => path.slice(0, path.lastIndexOf("/"));

class Planner {
  readonly kept: string[] = [];
  readonly renamedAside: string[] = [];

  constructor(readonly tree: NoteTree) {}

  /** フォルダ from を to にする。to がもうあれば、中を 1 つずつ移す（同じ名前のファイルは from に残す） */
  merge(from: string, to: string): void {
    if (!this.tree.has(to)) return this.tree.move(from, to);
    for (const name of this.tree.names(from)) {
      if (name === FINDER_FILE) continue;
      const [a, b] = [`${from}/${name}`, `${to}/${name}`];
      if (!this.tree.has(b)) this.tree.move(a, b);
      else if (this.tree.find(a)?.dir && this.tree.find(b)?.dir) this.merge(a, b);
      else this.kept.push(a);
    }
    this.tree.rmdirIfEmpty(from);
  }

  /** ファイルを決まった名前の場所へ移す。使われていれば元の名前のまま同じフォルダへ、それも使われていれば動かさない */
  place(from: string, to: string, kept: string): void {
    this.tree.mkdir(parentOf(to));
    if (!this.tree.has(to)) return this.tree.move(from, to);
    if (this.tree.has(kept)) return void this.kept.push(from);
    this.tree.move(from, kept);
    this.renamedAside.push(kept);
  }

  /** 番号付きのフォルダの中 */
  task(folder: string): void {
    const at = `${TASK_ROOT}/${folder}`;
    const number = parseTaskFolder(folder.normalize("NFC"))?.number;
    if (number === undefined || !this.tree.find(at)?.dir) return;
    // 種類ごとのフォルダのほうが新しい形なので、すぐ下のファイルより先に決まった名前を取る
    const names = this.tree.names(at);
    for (const name of names.filter((n) => OLD_DIRS.includes(n.normalize("NFC")) && this.tree.find(`${at}/${n}`)?.dir)) this.kindDir(folder, name);
    // 設計書の名前がいくつもあるときは、前の Kickoff が設計書とみなした順
    const order = (name: string) => (OLD_DESIGN_FILES.indexOf(name.normalize("NFC")) + 1 || OLD_DESIGN_FILES.length + 1);
    for (const name of names.filter((n) => this.tree.find(`${at}/${n}`)?.dir === false).sort((a, b) => order(a) - order(b))) {
      const special = specialTarget(number, name);
      const target = special === null ? targetInTask(folder, name) : { to: special, kept: special };
      if (target) this.place(`${at}/${name}`, `${at}/${target.to}`, `${at}/${target.kept}`);
    }
  }

  /**
   * 種類ごとの古いフォルダ（「設計」など）を新しい名前にする。中の決まった名前のファイルは、フォルダを動かす前に新しい名前にする
   * （動かしたあとに変えると、途中の名前が、元の名前のまま入れたものと同じになり、いまのパスに当て直したときに取り違える）
   */
  private kindDir(folder: string, name: string): void {
    const at = `${TASK_ROOT}/${folder}`;
    const [old, now] = [`${at}/${name}`, `${at}/${targetInTask(folder, name)?.to ?? name}`];
    for (const file of this.tree.names(old)) {
      const to = targetInTask(folder, `${name}/${file}`)?.to.split("/").at(-1);
      if (to === undefined || to === file) continue;
      if (this.tree.has(`${old}/${to}`) || this.tree.has(`${now}/${to}`)) this.renamedAside.push(`${now}/${file}`);
      else this.tree.move(`${old}/${file}`, `${old}/${to}`);
    }
    this.merge(old, now);
  }
}

/** 置き場の中の一覧（古い・新しい決まった名前のフォルダの中だけでよい）から、引っ越しの手順を作る */
export function planArea(area: MovedArea, entries: readonly TreeEntry[]): AreaPlan {
  const tree = new NoteTree(entries);
  const planner = new Planner(tree);
  for (const { from, to } of MOVED_ROOTS[area]) if (tree.find(from)?.dir) planner.merge(from, to);
  if (area === "notes") {
    const candidates = `${TASK_ROOT}/${OLD_CANDIDATE_FOLDER}`;
    if (tree.find(candidates)?.dir) planner.merge(candidates, `${TASK_ROOT}/${CANDIDATE_FOLDER}`);
    for (const folder of tree.names(TASK_ROOT)) planner.task(folder);
  }
  return {
    steps: tree.steps,
    moves: { renames: tree.steps.flatMap((s): [string, string][] => (s.op === "rename" ? [[s.from, s.to]] : [])), kept: planner.kept },
    renamedAside: planner.renamedAside,
    files: tree.files(),
    hasRecordings: tree.has(RECORDING_NOTE_FOLDER),
  };
}

/** ゴミ箱の置き場に 1 つだけある中身の手順（パスは、中身を置いたフォルダからの相対）と、元に戻す先（置き場のフォルダからの相対） */
export interface StoredPlan {
  steps: PlanStep[];
  origin: string;
  files: { was: string; path: string }[];
}

/**
 * ゴミ箱の中身（元の場所 origin にあったもの。inner は中身の中の一覧で、中身からの相対）の手順。
 * 元の場所にまだあるつもりで置き場と同じ手順を作り、中身より外の手順は、元に戻す先だけを変える
 */
export function planStored(area: MovedArea, origin: string, dir: boolean, inner: readonly TreeEntry[]): StoredPlan {
  const parts = origin.split("/");
  const parents = parts.slice(0, -1).map((_, i) => ({ path: parts.slice(0, i + 1).join("/"), dir: true }));
  const plan = planArea(area, [...parents, { path: origin, dir }, ...inner.map((e) => ({ path: `${origin}/${e.path}`, dir: e.dir }))]);
  const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);
  let at = origin;
  const local = (path: string): string | null => (path === at ? base(at) : path.startsWith(`${at}/`) ? base(at) + path.slice(at.length) : null);
  const steps: PlanStep[] = [];
  for (const step of plan.steps) {
    if (step.op === "rename") {
      if (step.from === at) {
        if (base(at) !== base(step.to)) steps.push({ op: "rename", from: base(at), to: base(step.to) });
        at = step.to;
      } else if (at.startsWith(`${step.from}/`)) at = step.to + at.slice(step.from.length);
      else {
        const [from, to] = [local(step.from), local(step.to)];
        if (from !== null && to !== null) steps.push({ op: "rename", from, to });
      }
    } else {
      const path = local(step.path);
      if (path !== null && path !== base(at)) steps.push({ op: step.op, path });
    }
  }
  const first = base(origin);
  return {
    steps,
    origin: at,
    files: plan.files.flatMap((f) => {
      const path = local(f.path);
      return path === null ? [] : [{ was: first + f.was.slice(origin.length), path }];
    }),
  };
}
