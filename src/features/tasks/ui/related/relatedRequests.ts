// タスク関連ウィンドウと、そこから外に出したタブのウィンドウの間の頼み（受け渡しの仕組みは土台の windowRequests.ts）
import { onPopoutClosed } from "@/foundation/ui/navigation/openPopouts";
import { openPopout, popoutPath, type PopoutRoute } from "@/foundation/ui/navigation/popout";
import { createWindowRequests } from "@/foundation/ui/navigation/windowRequests";
import type { PanelTab } from "@/features/panel/ui";
import type { TaskItem, TaskPlace } from "./taskItem";

/** 頼みの中身: 開くもの（item）か、ほかのウィンドウから移すタブ（tab。いまのページ・目立たせる行などを持ったまま。unsaved は書きかけを控えで渡すか） */
export type RelatedRequest = { item: TaskItem } | { tab: PanelTab; unsaved: boolean };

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
let here: { address: string; take(request: RelatedRequest): boolean } | null = null;

/** このウィンドウへの頼みを受け始める（take が false を返したら断る。やめるときは返り値を呼ぶ） */
export function receiveRequests(address: string, take: (request: RelatedRequest) => boolean): () => void {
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

/** 頼みの行方（taken = 受け取って開いた / kept = 断られた・受け取る前にウィンドウが閉じた / unopened = ウィンドウを開けなかった） */
export type Delivery = "taken" | "kept" | "unopened";

/** 別ウィンドウを開いて（開いていれば前に出して）頼み、行方が決まるまで待つ（at は新しく開くときの位置） */
export async function deliverTo(route: PopoutRoute, title: string, address: string, request: RelatedRequest, at: { x: number; y: number } | null = null): Promise<Delivery> {
  const sent = sendRequest(address, request);
  // 受け取る前に閉じられたら、返事はもう来ない
  const stop = onPopoutClosed(route, sent.settle);
  try {
    if (await openPopout(route, title, at)) return (await sent.taken) ? "taken" : "kept";
    sent.settle();
    return "unopened";
  } finally {
    stop();
  }
}

/** そのプロジェクトを消すとき、一緒に確かめて閉じる別ウィンドウの行き先の頭（どのタスクのものも。番号の手前まで） */
export const projectWindowHeads = (projectId: number): string[] => taskWindowHeads({ projectId, number: 0 }).map((head) => head.replace(/&number=0$/, ""));

/** そのタスクを消すとき、一緒に確かめて閉じる別ウィンドウの行き先の頭（外に出したタブは、id の手前まで） */
export const taskWindowHeads = ({ projectId, number }: TaskPlace): string[] => [
  popoutPath({ kind: "taskRelated", projectId, number }),
  popoutPath({ kind: "taskRelatedTab", projectId, number, id: "-" }).replace(/&id=-$/, ""),
];
