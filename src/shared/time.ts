// JST(UTC+9、DST なし)と UTC エポックミリ秒の相互変換

export const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

// datetime-local の値(YYYY-MM-DDTHH:mm)を JST として解釈し、UTC エポックミリ秒へ変換する
export function jstInputToEpochMs(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const epoch =
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) - JST_OFFSET_MS;
  // Date.UTC は範囲外の値を繰り上げてしまうため、逆変換して一致することを確認する
  if (epochMsToJstInput(epoch) !== value) return null;
  return epoch;
}

// UTC エポックミリ秒 → datetime-local 用の JST 文字列(YYYY-MM-DDTHH:mm)
export function epochMsToJstInput(epochMs: number): string {
  const d = new Date(epochMs + JST_OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

// UTC エポックミリ秒 → 表示用 JST 文字列(YYYY/MM/DD HH:mm)
export function epochMsToJstDisplay(epochMs: number): string {
  const d = new Date(epochMs + JST_OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}/${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
