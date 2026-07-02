import { MODELS, getModelInfo, type Effort } from "../../shared/models";

const EFFORT_LABELS: Record<Effort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "X-High",
  max: "Max",
};

export interface GenerationSettings {
  model: string;
  thinking: boolean;
  effort: Effort;
}

interface Props {
  value: GenerationSettings;
  onChange: (value: GenerationSettings) => void;
  disabled?: boolean;
}

/** モデル / Thinking / Effort の選択 UI(モデルごとの対応差を反映) */
export function ModelControls({ value, onChange, disabled }: Props) {
  const info = getModelInfo(value.model);
  const thinkingAlwaysOn = info?.thinking === "always_on";
  const effortSupported =
    info !== undefined &&
    (info.efforts.length > 0 || info.thinking === "budget");
  const effortOptions: readonly Effort[] =
    info && info.efforts.length > 0 ? info.efforts : ["low", "medium", "high"];

  const handleModelChange = (model: string) => {
    const next = getModelInfo(model);
    const efforts =
      next && next.efforts.length > 0
        ? next.efforts
        : (["low", "medium", "high"] as const);
    onChange({
      model,
      thinking: next?.thinking === "always_on" ? true : value.thinking,
      effort: efforts.includes(value.effort) ? value.effort : "high",
    });
  };

  return (
    <>
      <div className="chat-toolbar-group">
        <span className="chat-toolbar-label">モデル</span>
        <select
          className="select"
          value={value.model}
          disabled={disabled}
          onChange={(e) => handleModelChange(e.target.value)}
        >
          {MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </div>
      <div className="chat-toolbar-group">
        <span className="chat-toolbar-label">Thinking</span>
        <label
          className="toggle"
          title={
            thinkingAlwaysOn ? "このモデルでは Thinking は常時有効です" : ""
          }
        >
          <input
            type="checkbox"
            checked={thinkingAlwaysOn ? true : value.thinking}
            disabled={disabled || thinkingAlwaysOn}
            onChange={(e) => onChange({ ...value, thinking: e.target.checked })}
          />
          <span className="toggle-track" />
        </label>
      </div>
      {effortSupported && (
        <div className="chat-toolbar-group">
          <span className="chat-toolbar-label">Effort</span>
          <select
            className="select"
            value={value.effort}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...value, effort: e.target.value as Effort })
            }
          >
            {effortOptions.map((effort) => (
              <option key={effort} value={effort}>
                {EFFORT_LABELS[effort]}
              </option>
            ))}
          </select>
        </div>
      )}
    </>
  );
}
