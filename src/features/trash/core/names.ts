// Kickoff のゴミ箱の純粋な決まり（置き場の ID の形。元に戻すときの名前は共有の numberedName）

/** 置き場の ID の形（uuid。AI の kickoff-trash は uuidgen を小文字にして付ける） */
export const isTrashId = (id: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
