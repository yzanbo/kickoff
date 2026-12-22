/**
 * もうすぐ消えるチャット（v39）。確認なしで消える組だけの、7 日の数え（行は組のいちばん上のチャットに 1 つ）。
 * basis = 数え始めた日時（組の中でいちばん新しいもの。変わったら 7 日を初めから数える）。listed_on = 一覧に出した日、seen_days = 行が見えていた日の数、
 * seen_on = 最後に見えていた日（日付は UTC ではなく、この Mac の暦の YYYY-MM-DD。利用者にとっての 1 日で数えるため）
 */
export const CHAT_EXPIRY_SCHEMA_V39 = `
CREATE TABLE chat_expiry_notices (
  chat_id INTEGER PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
  basis TEXT NOT NULL CHECK (basis <> ''),
  listed_on TEXT NOT NULL CHECK (listed_on <> ''),
  seen_days INTEGER NOT NULL DEFAULT 0 CHECK (seen_days >= 0),
  seen_on TEXT CHECK (seen_on <> '')
) STRICT;
`;
