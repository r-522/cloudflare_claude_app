// アクセスコード認証と署名付き Cookie
// - コード照合は SHA-256 ダイジェスト同士を crypto.subtle.timingSafeEqual で比較(定数時間・長さも揃う)
// - Cookie 値は「有効期限エポックms.HMAC署名」。署名鍵は ACCESS_CODE から SHA-256 で導出する
//   (シークレットを増やさないための取り決め。ACCESS_CODE を変えると既存セッションは無効になる)

export const SESSION_COOKIE = "session";
export const SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7日

const encoder = new TextEncoder();

// Workers 拡張の timingSafeEqual(標準の SubtleCrypto 型に無い場合に備えた型付け)
interface TimingSafeSubtleCrypto extends SubtleCrypto {
  timingSafeEqual(a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView): boolean;
}

function sha256(text: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", encoder.encode(text));
}

async function hmacKey(accessCode: string): Promise<CryptoKey> {
  const raw = await sha256(accessCode);
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

function base64UrlEncode(buf: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(s: string): ArrayBuffer | null {
  try {
    const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  } catch {
    return null;
  }
}

// アクセスコードの照合(定数時間比較)
export async function verifyAccessCode(input: string, accessCode: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(input), sha256(accessCode)]);
  return (crypto.subtle as TimingSafeSubtleCrypto).timingSafeEqual(a, b);
}

export async function createSessionCookieValue(accessCode: string): Promise<string> {
  const exp = String(Date.now() + SESSION_TTL_SEC * 1000);
  const key = await hmacKey(accessCode);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(exp));
  return `${exp}.${base64UrlEncode(sig)}`;
}

export async function verifySessionCookieValue(
  value: string | undefined,
  accessCode: string,
): Promise<boolean> {
  if (!value) return false;
  const dot = value.indexOf(".");
  if (dot <= 0) return false;
  const exp = value.slice(0, dot);
  if (!/^\d{10,16}$/.test(exp) || Number(exp) < Date.now()) return false;
  const sig = base64UrlDecode(value.slice(dot + 1));
  if (!sig) return false;
  const key = await hmacKey(accessCode);
  return crypto.subtle.verify("HMAC", key, sig, encoder.encode(exp)); // 内部で定数時間比較
}
