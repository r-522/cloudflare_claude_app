// モデル・エフォート・シンキングの選択 UI(チャットとタスク予約フォームで共用)
// モデルにより選択肢を動的に変える:
// - エフォート: 対応レベルのみ表示。Haiku 4.5 は選択欄を無効化(パラメータ自体を送らない)
// - シンキング: Fable 5 は ON 固定と表示し変更不可
import { MODELS, coerceEffort, getModel, type EffortLevel, type ModelDef } from "../shared/models";
import type { GenSettings } from "./store";

export interface GenControls {
  getSettings(): GenSettings;
}

export function wireGenControls(opts: {
  modelSelect: HTMLSelectElement;
  effortSelect: HTMLSelectElement;
  thinkingCheckbox: HTMLInputElement;
  thinkingNote: HTMLElement;
  initial: GenSettings;
  onChange?: (settings: GenSettings) => void;
}): GenControls {
  const { modelSelect, effortSelect, thinkingCheckbox, thinkingNote } = opts;
  const current: GenSettings = { ...opts.initial };

  modelSelect.innerHTML = "";
  for (const m of MODELS) {
    const option = document.createElement("option");
    option.value = m.id;
    option.textContent = m.label;
    modelSelect.append(option);
  }

  function currentModel(): ModelDef {
    return getModel(current.model) ?? MODELS[0];
  }

  function sync(): void {
    const model = currentModel();
    current.model = model.id;
    modelSelect.value = model.id;

    effortSelect.innerHTML = "";
    if (model.efforts) {
      for (const level of model.efforts) {
        const option = document.createElement("option");
        option.value = level;
        option.textContent = level;
        effortSelect.append(option);
      }
      current.effort = coerceEffort(model, current.effort) ?? current.effort;
      effortSelect.value = current.effort;
      effortSelect.disabled = false;
    } else {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "非対応";
      effortSelect.append(option);
      effortSelect.disabled = true;
    }

    if (model.thinking === "fixed-adaptive-summarized") {
      thinkingCheckbox.checked = true;
      thinkingCheckbox.disabled = true;
      thinkingNote.textContent = "ON固定";
    } else {
      thinkingCheckbox.checked = current.thinking;
      thinkingCheckbox.disabled = false;
      thinkingNote.textContent = "";
    }
  }

  modelSelect.addEventListener("change", () => {
    current.model = modelSelect.value;
    sync();
    opts.onChange?.({ ...current });
  });
  effortSelect.addEventListener("change", () => {
    if (effortSelect.value !== "") current.effort = effortSelect.value as EffortLevel;
    opts.onChange?.({ ...current });
  });
  thinkingCheckbox.addEventListener("change", () => {
    current.thinking = thinkingCheckbox.checked;
    opts.onChange?.({ ...current });
  });

  sync();

  return {
    getSettings: () => ({ ...current }),
  };
}

// 設定から API リクエスト用のフィールドを作る
export function payloadFromSettings(settings: GenSettings): {
  model: string;
  effort?: EffortLevel;
  thinking: boolean;
} {
  const model = getModel(settings.model) ?? MODELS[0];
  return {
    model: model.id,
    // エフォート非対応モデルには effort フィールド自体を含めない
    ...(model.efforts ? { effort: coerceEffort(model, settings.effort) } : {}),
    thinking: model.thinking === "fixed-adaptive-summarized" ? true : settings.thinking,
  };
}
