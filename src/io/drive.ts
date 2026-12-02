import { GOOGLE_CLIENT_ID } from '../config';

/** このアプリで作成・開いたファイルだけを読み書きできる権限 */
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_NAME = 'UML Studio';
const TOKEN_KEY = 'uml-studio:drive-token';
const FOLDER_KEY = 'uml-studio:drive-folder';
const SIGNED_IN_KEY = 'uml-studio:drive-signed-in';

export class DriveAuthError extends Error {}
export class DriveNotFoundError extends Error {}

export interface DriveFileMeta {
  id: string;
  name: string;
  modifiedTime: string;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
}
interface TokenClient {
  callback: (r: TokenResponse) => void;
  error_callback?: (e: { type: string }) => void;
  requestAccessToken(o?: { prompt?: string }): void;
}
interface GoogleOAuth {
  accounts: {
    oauth2: {
      initTokenClient(c: {
        client_id: string;
        scope: string;
        callback: (r: TokenResponse) => void;
        error_callback?: (e: { type: string }) => void;
      }): TokenClient;
      revoke(token: string, done: () => void): void;
    };
  };
}

let gisPromise: Promise<GoogleOAuth> | null = null;
let tokenClient: TokenClient | null = null;
let token: { value: string; expiresAt: number } | null = null;

try {
  const raw = sessionStorage.getItem(TOKEN_KEY);
  if (raw) token = JSON.parse(raw);
} catch {
  token = null;
}

function loadGis(): Promise<GoogleOAuth> {
  const w = window as unknown as { google?: GoogleOAuth };
  if (w.google?.accounts?.oauth2) return Promise.resolve(w.google);
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => (w.google ? resolve(w.google) : reject(new Error('Google のログイン機能を読み込めませんでした')));
      s.onerror = () => {
        gisPromise = null;
        reject(new Error('Google のログイン機能を読み込めませんでした。インターネット接続を確認してください。'));
      };
      document.head.appendChild(s);
    });
  }
  return gisPromise;
}

export function hasValidToken(): boolean {
  return !!token && token.expiresAt - 60_000 > Date.now();
}

/** 以前ログインしたことがあるか */
export function wasSignedIn(): boolean {
  try {
    return localStorage.getItem(SIGNED_IN_KEY) === '1';
  } catch {
    return false;
  }
}

/** Google にログインしてアクセス権を得る。ボタン操作の中から呼ぶこと（ポップアップのため） */
export async function signIn(): Promise<void> {
  const google = await loadGis();
  await new Promise<void>((resolve, reject) => {
    const onResponse = (r: TokenResponse) => {
      if (r.error || !r.access_token) {
        reject(new DriveAuthError('Google へのログインが完了しませんでした。'));
        return;
      }
      token = { value: r.access_token, expiresAt: Date.now() + Number(r.expires_in ?? 3600) * 1000 };
      try {
        sessionStorage.setItem(TOKEN_KEY, JSON.stringify(token));
        localStorage.setItem(SIGNED_IN_KEY, '1');
      } catch {
        // 保存できなくても続行する
      }
      resolve();
    };
    const onError = (e: { type: string }) =>
      reject(
        new DriveAuthError(
          e.type === 'popup_closed' ? 'ログイン画面が閉じられました。' : 'Google へのログインに失敗しました（ポップアップがブロックされていないか確認してください）。',
        ),
      );
    if (!tokenClient) {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: SCOPE,
        callback: onResponse,
        error_callback: onError,
      });
    }
    tokenClient.callback = onResponse;
    tokenClient.error_callback = onError;
    tokenClient.requestAccessToken({ prompt: wasSignedIn() ? '' : 'consent' });
  });
}

export async function signOut(): Promise<void> {
  const t = token?.value;
  token = null;
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(SIGNED_IN_KEY);
    localStorage.removeItem(FOLDER_KEY);
  } catch {
    // 無視
  }
  if (t) {
    try {
      const google = await loadGis();
      google.accounts.oauth2.revoke(t, () => undefined);
    } catch {
      // 無視
    }
  }
}

async function api(url: string, init: RequestInit = {}): Promise<Response> {
  if (!hasValidToken()) throw new DriveAuthError('Google へのログインが必要です。');
  const res = await fetch(url, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token!.value}` },
  });
  if (res.status === 401) {
    token = null;
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // 無視
    }
    throw new DriveAuthError('Google へのログインの有効期限が切れました。');
  }
  if (res.status === 404) throw new DriveNotFoundError('Drive 上のファイルが見つかりません（削除された可能性があります）。');
  if (!res.ok) throw new Error(`Google Drive との通信に失敗しました（${res.status}）。`);
  return res;
}

async function ensureFolder(): Promise<string> {
  try {
    const cached = localStorage.getItem(FOLDER_KEY);
    if (cached) {
      const r = await fetch(`${API}/files/${cached}?fields=id,trashed`, {
        headers: { Authorization: `Bearer ${token?.value ?? ''}` },
      });
      if (r.ok && !(await r.json()).trashed) return cached;
    }
  } catch {
    // 作り直す
  }
  const q = encodeURIComponent(`name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const list = await (await api(`${API}/files?q=${q}&fields=files(id)&spaces=drive`)).json();
  let id: string | undefined = list.files?.[0]?.id;
  if (!id) {
    const created = await (
      await api(`${API}/files?fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
      })
    ).json();
    id = created.id as string;
  }
  try {
    localStorage.setItem(FOLDER_KEY, id);
  } catch {
    // 無視
  }
  return id;
}

function multipart(meta: object, content: string): { body: Blob; type: string } {
  const boundary = `umlstudio${Math.random().toString(36).slice(2)}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n`,
    `--${boundary}--`,
  ]);
  return { body, type: `multipart/related; boundary=${boundary}` };
}

const META_FIELDS = 'id,name,modifiedTime';

/** このアプリで作った図の一覧（新しい順） */
export async function listFiles(): Promise<DriveFileMeta[]> {
  const q = encodeURIComponent(`trashed=false and mimeType='application/json'`);
  const res = await api(`${API}/files?q=${q}&orderBy=modifiedTime desc&pageSize=100&fields=files(${META_FIELDS})&spaces=drive`);
  const json = await res.json();
  return (json.files ?? []) as DriveFileMeta[];
}

export async function getMeta(id: string): Promise<DriveFileMeta & { trashed?: boolean }> {
  const res = await api(`${API}/files/${id}?fields=${META_FIELDS},trashed`);
  const m = await res.json();
  if (m.trashed) throw new DriveNotFoundError('Drive 上のファイルはゴミ箱に移動されています。');
  return m;
}

export async function download(id: string): Promise<string> {
  const res = await api(`${API}/files/${id}?alt=media`);
  return res.text();
}

export async function createFile(name: string, content: string): Promise<DriveFileMeta> {
  const folder = await ensureFolder();
  const { body, type } = multipart({ name, mimeType: 'application/json', parents: [folder] }, content);
  const res = await api(`${UPLOAD}/files?uploadType=multipart&fields=${META_FIELDS}`, {
    method: 'POST',
    headers: { 'Content-Type': type },
    body,
  });
  return res.json();
}

export async function updateFile(id: string, name: string, content: string): Promise<DriveFileMeta> {
  const { body, type } = multipart({ name }, content);
  const res = await api(`${UPLOAD}/files/${id}?uploadType=multipart&fields=${META_FIELDS}`, {
    method: 'PATCH',
    headers: { 'Content-Type': type },
    body,
  });
  return res.json();
}
