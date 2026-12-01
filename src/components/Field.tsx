import { Input } from "./ui/input";
import { useId } from "react";
interface Props {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  unit?: string;
  error?: string;
  hint?: string;
  integer?: boolean;
}
export function Field({
  label,
  value,
  onChange,
  unit,
  error,
  hint,
  integer,
}: Props) {
  const id = useId();
  const hasHint = Boolean(hint && hint.toLowerCase() !== label.toLowerCase());
  const describedBy =
    [error ? `${id}-error` : null, unit ? `${id}-unit` : null, hasHint ? `${id}-help` : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="field">
      <div className="field-heading">
        <label htmlFor={id}>{label}</label>
        {unit && <span className="unit-label" id={`${id}-unit`}>{unit}</span>}
      </div>
      <Input
        id={id}
        type="text"
        inputMode={integer ? "numeric" : "decimal"}
        value={value}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        readOnly={!onChange}
        aria-invalid={!!error}
        aria-describedby={describedBy}
        autoComplete="off"
        spellCheck={false}
      />
      {hasHint && <p id={`${id}-help`} className="hint field-help">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
