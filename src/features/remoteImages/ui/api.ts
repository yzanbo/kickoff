// チャット欄とノートの外の画像の呼び手（取り決めは @shared/remoteImages/contract.ts。コアのルートは core/routes/）
import { noteImagesContract, chatImagesContract } from "@shared/remoteImages/contract";
import { client } from "@/foundation/ui/api/client";

export const chatImagesApi = client(chatImagesContract);
export const noteImagesApi = client(noteImagesContract);
