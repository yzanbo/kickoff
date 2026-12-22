// タスク関連ウィンドウと、そこから外に出したタブのウィンドウの間の頼み（受け渡しの仕組みは土台の windowRequests.ts）
import { popoutPath } from "@/foundation/ui/navigation/popout";
import { createWindowRequests } from "@/foundation/ui/navigation/windowRequests";
import type { PanelTab } from "@/features/panel/ui";
import type { TaskItem, TaskPlace } from "./taskItem";

/** 頼みの中身: 開くもの（item）か、ほかのウィンドウから移すタブ（tab。いまのページ・目立たせる行などを持ったまま） */
export type RelatedRequest = { item: TaskItem } | { tab: PanelTab };

/** 外に出したタブのウィンドウ（id は外に出すたびに作る） */
export interface TabWindowPlace extends TaskPlace {
  id: string;
}

const requests = createWindowRequests<RelatedRequest>("taskRelated");

/** 宛先: そのタスクの関連ウィンドウ */
export const relatedAddress = ({ projectId, number }: TaskPlace): string => `${projectId}:${number}`;
/** 宛先: 外に出したタブのウィンドウ */
export const tabWindowAddress = ({ projectId, number, id }: TabWindowPlace): string => `${projectId}:${number}:${id}`;

/** このウィンドウの宛先と、頼みの受け方（どちらのウィンドウでもなければ null） */
let here: { address: string; take(request: RelatedRequest): void } | null = null;

/** このウィンドウへの頼みを受け始める（やめるときは返り値を呼ぶ） */
export function receiveRequests(address: string, take: (request: RelatedRequest) => void): () => void {
  here = { address, take };
  const off = requests.receive(address, take);
  return () => {
    here = null;
    off();
  };
}

/** 自分宛てなら、その場で受けて true（知らせは送ったウィンドウには届かない） */
export function takeHere(address: string, request: RelatedRequest): boolean {
  if (here?.address !== address) return false;
  here.take(request);
  return true;
}

export const sendRequest = (address: string, request: RelatedRequest) => requests.send(address, request);

/** そのタスクを消すとき、一緒に確かめて閉じる別ウィンドウの行き先の頭（外に出したタブは、id の手前まで） */
export const taskWindowHeads = ({ projectId, number }: TaskPlace): string[] => [
  popoutPath({ kind: "taskRelated", projectId, number }),
  popoutPath({ kind: "taskRelatedTab", projectId, number, id: "-" }).replace(/&id=-$/, ""),
];
