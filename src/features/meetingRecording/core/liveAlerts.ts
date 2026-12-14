// 録音中の問い（止め忘れ・会議の終わり）と知らせ（ディスク・Mac の音・マイクの切り替え）: 録音のコマンドから受けて持ち（ノートの上の行に出す）、
// Mac の通知を 1 つにつき 1 回出す。Kickoff がいない間に出た分は、つなぎ直したときの状態（welcome）で受けて、ここで出し直す。
// 出した ID は区切りの置き場の notified.json に残す（コアを作り直したあとに、同じ知らせを出し直さないため）
import fs from "node:fs/promises";
import path from "node:path";
import { recorderAlertText } from "@shared/meetingRecording/alerts";
import type { RecorderEvent, RecorderNotice, RecorderQuestion, RecorderState } from "@shared/meetingRecording/recorderProtocol";
import type { SummaryExtra } from "./store";

/** 区切りの置き場の中の、通知を出した ID のファイル */
const NOTIFIED_FILE = "notified.json";

/** 書きかけを読ませないよう、別の名前に書いてから置き換える */
async function writeAtomic(file: string, text: string) {
  const temporary = `${file}.partial`;
  await fs.writeFile(temporary, text);
  await fs.rename(temporary, file);
}

export interface LiveAlertsDeps {
  /** 会議の録音のフォルダ（区切りの置き場 <recorder_id>/ がある） */
  folder: string;
  notify(title: string, body: string): void;
  /** 録音の問いか知らせが変わった（ノートの上の行を直す） */
  changed(recorderId: string): void;
}

interface Live {
  question: RecorderQuestion | null;
  notices: RecorderNotice[];
}

/** 通知の本文（問いには答え方を添える。Mac の通知は押すと Kickoff を開くだけなので、ボタンの場所を書く） */
export function alertBody(kind: string, detail: string | null, question: boolean): string {
  const text = recorderAlertText(kind, detail);
  return question ? `${text}（メニューバーの Kickoff か、録音のノートの上の行で答えられます。答えなければ 5 分後に止めます）` : text;
}

export function createLiveAlerts(d: LiveAlertsDeps) {
  const live = new Map<string, Live>();
  /** 通知を出した問いと知らせの ID（録音ごと。初めて受けたときにファイルから読む） */
  const notified = new Map<string, Promise<Set<string>>>();
  /** 録音ごとの、ファイルに書く順の鎖 */
  const writes = new Map<string, Promise<void>>();
  /** いまつないでいる録音（問い・知らせの知らせは録音の id を持たないため） */
  let currentId: string | null = null;

  const fileOf = (recorderId: string) => path.join(d.folder, recorderId, NOTIFIED_FILE);
  const seenOf = (recorderId: string) => {
    let seen = notified.get(recorderId);
    if (!seen) {
      seen = fs.readFile(fileOf(recorderId), "utf8").then(
        (t) => new Set((JSON.parse(t) as unknown[]).filter((x): x is string => typeof x === "string")),
        () => new Set<string>(),
      );
      notified.set(recorderId, seen);
    }
    return seen;
  };

  /** まだ出していなければ通知を出し、出したことを残す */
  async function notifyOnce(recorderId: string, id: string, body: string) {
    const seen = await seenOf(recorderId);
    if (seen.has(id)) return;
    seen.add(id);
    d.notify("会議の録音", body);
    // 書くのは 1 つずつ（重ねて書くとファイルが混ざる）。区切りの置き場がもうない（止めて片付けた）ときは残さない
    const write = (writes.get(recorderId) ?? Promise.resolve()).then(() => writeAtomic(fileOf(recorderId), JSON.stringify([...seen])).catch(() => {}));
    writes.set(recorderId, write);
    await write;
  }

  function syncState(state: RecorderState) {
    currentId = state.id;
    if (state.state !== "recording") {
      live.delete(state.id);
      d.changed(state.id);
      return;
    }
    live.set(state.id, { question: state.question, notices: state.notices ?? [] });
    d.changed(state.id);
    // Kickoff がいない間に出た分も、ここで出す（出した分はファイルで分かる）
    for (const n of state.notices ?? []) void notifyOnce(state.id, n.id, alertBody(n.kind, n.detail, false));
    if (state.question) void notifyOnce(state.id, state.question.id, alertBody(state.question.kind, null, true));
  }

  return {
    onEvent(event: RecorderEvent) {
      if (event.type === "welcome" || event.type === "state" || event.type === "stopped") return syncState(event.state);
      const id = currentId;
      const now = id ? live.get(id) : undefined;
      if (!id || !now) return;
      if (event.type === "question") {
        now.question = event.question;
        void notifyOnce(id, event.question.id, alertBody(event.question.kind, null, true));
      } else if (event.type === "question_cleared") {
        if (now.question?.id === event.id) now.question = null;
      } else if (event.type === "notice") {
        now.notices = [...now.notices, event.notice];
        void notifyOnce(id, event.notice.id, alertBody(event.notice.kind, event.notice.detail, false));
      } else return;
      d.changed(id);
    },
    /** 録音の問いと知らせ（録っていなければ空） */
    of(recorderId: string | null): Pick<SummaryExtra, "question" | "notices"> {
      const now = recorderId ? live.get(recorderId) : undefined;
      if (!now) return { question: null, notices: [] };
      return { question: now.question ? { id: now.question.id, kind: now.question.kind } : null, notices: now.notices.map((n) => ({ id: n.id, kind: n.kind, detail: n.detail })) };
    },
    /** 録音が終わった（つながらないまま終わったときも） */
    forget(recorderId: string) {
      live.delete(recorderId);
      notified.delete(recorderId);
      writes.delete(recorderId);
      if (currentId === recorderId) currentId = null;
    },
  };
}

export type LiveAlerts = ReturnType<typeof createLiveAlerts>;
