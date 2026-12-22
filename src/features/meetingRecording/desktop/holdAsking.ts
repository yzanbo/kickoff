// コアを起動できないときに、DB をどうするかをいま聞いてよいか（会議の録音の様子で決める）
import type { RecorderLink } from "./recorderLink";

/** 録り終えたあと、最後の区切りを書き終えて録音のコマンドが終わるのを待つ上限。過ぎたら聞く（固まったコマンドのために、起動の問いを出さないままにしない） */
const FINISH_WAIT_MS = 30_000;

/**
 * いまは聞かない（true）か。録っている間は聞かない。録り終えて書いている間は、書き終えるまで待つ
 * （先に DB を控えに戻すと、戻したあとの直しが書いている途中のフォルダを動かすため）
 */
export async function holdAskingFor(link: Pick<RecorderLink, "connect" | "session" | "until"> | null): Promise<boolean> {
  // 起動の初めは、動いている録音のコマンドにつないでから見る
  if (!link || !(await link.connect())) return false;
  if (link.session()?.phase === "finishing") await link.until((s) => s === null, FINISH_WAIT_MS);
  return link.session()?.phase === "recording";
}
