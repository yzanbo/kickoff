// agy の会話の本体（<agy の置き場>/conversations/<会話の ID>.db）を探す。中身は読まない
import { readdir } from "node:fs/promises";
import path from "node:path";

/**
 * 会話の本体が残っているか。会話の置き場そのものがない・読めないときは null
 * （agy が置き場を変えたのかもしれず、会話がないとは言い切れない）
 */
export async function agySessionExists(agyDir: string, sessionId: string): Promise<boolean | null> {
  const names = await readdir(path.join(agyDir, "conversations")).catch(() => null);
  return names === null ? null : names.includes(`${sessionId}.db`);
}
