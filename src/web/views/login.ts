// アクセスコード入力画面
import { must } from "../dom";

export interface LoginView {
  show(): void;
  hide(): void;
}

export function initLoginView(onSuccess: () => void): LoginView {
  const view = must<HTMLDivElement>("view-login");
  const form = must<HTMLFormElement>("login-form");
  const codeInput = must<HTMLInputElement>("login-code");
  const errorEl = must<HTMLParagraphElement>("login-error");
  const submitBtn = must<HTMLButtonElement>("login-submit");

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    void submit();
  });

  async function submit(): Promise<void> {
    const code = codeInput.value;
    if (!code) return;
    submitBtn.disabled = true;
    submitBtn.textContent = "確認中…";
    errorEl.hidden = true;
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (res.ok) {
        codeInput.value = "";
        onSuccess();
        return;
      }
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      errorEl.textContent = data?.error ?? "アクセスコードの確認に失敗しました";
      errorEl.hidden = false;
    } catch {
      errorEl.textContent = "通信エラーが発生しました";
      errorEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "入室する";
    }
  }

  return {
    show() {
      view.hidden = false;
      codeInput.focus();
    },
    hide() {
      view.hidden = true;
    },
  };
}
