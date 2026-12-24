// 見張り（lockWatch.ts）が比べるタスクの様子: ロック・止まり方・片付けの知らせ（戻す先のロック・つないだチャットの作業中）と、それを決めるのに見たチャット
import type { Project } from "@shared/projects/types";
import type { TaskChats } from "./chats";
import { showsClosing } from "./closing/closingModel";
import type { TaskRow } from "./db/tasks";
import type { TaskGlance } from "./lockWatch";
import type { TaskLocks } from "./locks";
import type { TaskService } from "./service";

export interface TaskGlanceDeps {
  locks: Pick<TaskLocks, "lockOf" | "stallOf" | "familyOf">;
  service: Pick<TaskService, "closingOf">;
  chats: Pick<TaskChats, "chatIdsOf">;
  projectOf(id: number): Project | undefined;
}

export function createTaskGlance(d: TaskGlanceDeps): (row: TaskRow) => TaskGlance {
  return (row) => {
    const project = d.projectOf(row.project_id);
    const [lock, stall, closing] = [d.locks.lockOf(row), d.locks.stallOf(row), project ? d.service.closingOf(project, row) : null];
    // 見たチャット: ロックと止まり方は作業を頼まれたチャットと子孫、片付けの知らせは移した AI のチャットと子孫（戻す先のロック）・つないだチャット（作業中・再開を待っている）
    const noticeChats = !showsClosing(row) ? [] : [...d.locks.familyOf(row.cleanup_notice_chat_id), ...(project ? d.chats.chatIdsOf(project, row) : [])];
    return { glance: lock === null && stall === null && closing === null ? null : { lock, stall, closing }, chats: [...d.locks.familyOf(row.worker_chat_id), ...noticeChats] };
  };
}
