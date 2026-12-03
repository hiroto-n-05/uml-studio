/**
 * Google Drive 連携に使う OAuth クライアント ID。
 * 取得手順は docs/setup-google-drive.md を参照。
 * ビルド時の環境変数 VITE_GOOGLE_CLIENT_ID でも指定できる。
 */
export const GOOGLE_CLIENT_ID: string =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ||
  '647518510311-2vk9hs2npkjm5q5paqeio3oha4o6fgub.apps.googleusercontent.com';

export const driveConfigured = (): boolean => GOOGLE_CLIENT_ID.endsWith('.apps.googleusercontent.com');
