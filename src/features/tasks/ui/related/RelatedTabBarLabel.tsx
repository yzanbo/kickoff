import { useEffect } from "react";
import { setPopoutTitle } from "@/foundation/ui/lib/desktopApp";
import { kindOf, usePanelState } from "@/features/panel/ui";
import { relatedTabTitle } from "./relatedModel";
import type { TabWindowPlace } from "./relatedRequests";
import { tabWindowPanel } from "./tabWindow";

/** 外に出したタブのウィンドウの見出し（タブの名前とタスクの番号）。タブの名前が変わったら、macOS の見出しもそろえる */
export function RelatedTabBarLabel({ route }: { route: TabWindowPlace }) {
  const [tab] = usePanelState(tabWindowPanel(route)).tabs;
  const title = relatedTabTitle(route.number, tab ? kindOf(tab).label(tab) : null);
  useEffect(() => setPopoutTitle(title), [title]);
  return title;
}
