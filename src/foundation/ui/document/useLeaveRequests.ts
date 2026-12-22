import { useEffect } from "react";
import { onLeaveRequest, replyLeave } from "@/foundation/ui/lib/desktopApp";
import { realTimers } from "@shared/foundation/time";
import { hideHoldCover, isAskingUser, showHoldCover } from "./holdCover";
import { createLeaveReceiver } from "./leaveRequests";

const receive = createLeaveReceiver({
  reply: replyLeave,
  hold: (text) => (text === null ? hideHoldCover() : showHoldCover(text)),
  askingUser: isAskingUser,
  timer: realTimers.timer,
});

/** メインからの書きかけの確かめの頼みを、このウィンドウで受ける（殻が置く） */
export function useLeaveRequests(): void {
  useEffect(() => onLeaveRequest((window, id, request) => void receive(window, id, request)), []);
}
