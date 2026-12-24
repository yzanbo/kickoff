// まとまりの開閉の既定（純粋。開いているかを決めるのは使う側）
import { isClosedState } from "@shared/chat/chatTask";
import type { BucketHead } from "./buckets";

/**
 * 覚えた開閉がないときに開いておくか（アーカイブ済みと、完了・取消のタスクは閉じる。タスクの一覧で完了・取消を畳むのと同じ）。
 * サイドバーのまとまり・ボードのレーン・タブのまとまりで同じ決まり
 */
export const opensByDefault = (bucket: Pick<BucketHead, "kind" | "task">): boolean => bucket.kind !== "archived" && !(bucket.task?.state && isClosedState(bucket.task.state));
