import { createContext, useContext } from "react";
import { collectVisuals, visualEventIdOf, type ChatVisual } from "@shared/visuals/aiVisual";
import type { ChatEvent } from "@shared/chat/chatEvent";

/** チャットの描いた図（記録から組み立てたもの）。流れの図の項目が読む */
export interface ChatVisuals {
  /** 図の ID → いちばん新しい中身 */
  byId: ReadonlyMap<string, ChatVisual>;
  /** ツールの呼び出し ID / 新記録キー（show_visual / update_visual）→ 図の ID */
  byCall: ReadonlyMap<string, string>;
  /** 図の ID → 描いた記録の ID（描き直しの行から元の図へ移る `jumpTo`） */
  shownEvent: ReadonlyMap<string, number>;
  /** 図の ID → 描いた記録の所属サブエージェント（メインの図なら含めない） */
  shownParent: ReadonlyMap<string, string>;
}

/** 記録から図をまとめる（描いた記録・描き直した記録・過去チャットの呼び出しから図を引けるように） */
export function chatVisualsOf(events: readonly ChatEvent[]): ChatVisuals {
  const byId = collectVisuals(events);
  const byCall = new Map<string, string>();
  const shownEvent = new Map<string, number>();
  const shownParent = new Map<string, string>();
  const legacyShownCalls = new Map<string, string>();
  const visualParents = new Map<number, string>();
  const toolParents = new Map<string, string>();
  for (const e of events) {
    if (e.type === "visual" && e.data.action === "show" && e.data.parent) visualParents.set(e.id, e.data.parent);
    else if (e.type === "tool_use" && e.data.parent) toolParents.set(e.data.id, e.data.parent);
  }
  for (const visual of byId.values()) {
    byCall.set(visual.shownBy, visual.id);
    for (const call of visual.updatedBy) byCall.set(call, visual.id);
    const evId = visualEventIdOf(visual.shownBy);
    if (evId !== null) {
      shownEvent.set(visual.id, evId);
      const parent = visualParents.get(evId);
      if (parent) shownParent.set(visual.id, parent);
    } else {
      legacyShownCalls.set(visual.shownBy, visual.id);
      const parent = toolParents.get(visual.shownBy);
      if (parent) shownParent.set(visual.id, parent);
    }
  }
  if (legacyShownCalls.size > 0) {
    for (const e of events) {
      if (e.type !== "tool_use") continue;
      const id = legacyShownCalls.get(e.data.id);
      if (id !== undefined) shownEvent.set(id, e.id);
    }
  }
  return { byId, byCall, shownEvent, shownParent };
}

const EMPTY: ChatVisuals = { byId: new Map(), byCall: new Map(), shownEvent: new Map(), shownParent: new Map() };

/** チャットの画面が配る（外では空） */
export const VisualsContext = createContext<ChatVisuals>(EMPTY);

/** 流れの図の項目が読む（会話の欄・右の欄のサブエージェントの画面が配る） */
export const useVisuals = () => useContext(VisualsContext);
