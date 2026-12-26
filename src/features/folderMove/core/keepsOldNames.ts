import { TASK_ROOT } from "@shared/tasks/names";

/** この引っ越しの仕様と記録を書いたタスク。前の名前そのものの話なので、文を変えない */
const ABOUT_OLD_NAMES = `${TASK_ROOT}/0142_Kickoff が作るフォルダの名前`;

/** 文を変えないノートか（path は置き場のフォルダからの相対） */
export const keepsOldNames = (path: string): boolean => path.normalize("NFC").startsWith(ABOUT_OLD_NAMES);
