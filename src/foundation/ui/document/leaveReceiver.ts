import { onLeaveRequest, replyLeave } from "@/foundation/ui/lib/desktopApp";
import { realTimers } from "@shared/foundation/time";
import { hideHoldCover, showHoldCover, watchDialogs } from "./holdCover";
import { createLeaveReceiver } from "./leaveRequests";

const receive = createLeaveReceiver({
  reply: replyLeave,
  hold: (text) => (text === null ? hideHoldCover() : showHoldCover(text)),
  watchDialogs,
  timer: realTimers.timer,
});

/** メインからの書きかけの確かめの頼みを、このウィンドウで受ける（殻が始める） */
export const receiveLeaveRequests = () => onLeaveRequest((window, id, request) => void receive(window, id, request));
