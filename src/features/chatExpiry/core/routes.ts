// もうすぐ消えるチャットのルート（取り決め @shared/chatExpiry/contract.ts）
import { z } from "zod";
import { chatExpiryContract } from "@shared/chatExpiry/contract";
import { implement } from "@/foundation/core/http/implement";
import type { ExpiryKeeper } from "./keeper";

const chosen = z.object({ chat_ids: z.array(z.number().int().positive()).max(10_000) });

export function chatExpiryRoutes(keeper: ExpiryKeeper) {
  return implement(chatExpiryContract, {
    context: {},
    "GET /api/chat-expiry": { run: () => keeper.list() },
    "POST /api/chat-expiry/keep": { body: chosen, run: ({ body }) => keeper.keep(body.chat_ids) },
    "POST /api/chat-expiry/trash": { body: chosen, run: ({ body }) => keeper.trash(body.chat_ids) },
    "POST /api/chat-expiry/seen": { body: chosen, run: ({ body }) => keeper.seen(body.chat_ids) },
  });
}
