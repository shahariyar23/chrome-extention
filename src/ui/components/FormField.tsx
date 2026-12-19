import { useId, type ReactNode } from "react";

type InputType = "text" | "email" | "tel" | "date" | "number" | "password";

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: InputType;
  error?: string;
  hint?: ReactNode;
  disabled?: boolean;
  lang?: string;
  min?: number;
  max?: number;
  step?: number;
  minLength?: number;
  maxLength?: number;
  autoComplete?: string;
}

export function TextField({
  label,
  value,
  onChange,
  type = "text",
  error,
  hint,
  disabled = false,
  lang,
  min,
  max,
  step,
  minLength,
  maxLength,
  autoComplete,
}: TextFieldProps) {
  const id = useId();
  const helpId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className="min-w-0">
      <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <input
        aria-describedby={helpId}
        aria-invalid={Boolean(error)}
        autoComplete={autoComplete}
        className={`min-h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 ${
          error ? "border-red-300" : "border-slate-200"
        }`}
        disabled={disabled}
        id={id}
        lang={lang}
        max={max}
        maxLength={maxLength}
        min={min}
        minLength={minLength}
        onChange={(event) => onChange(event.currentTarget.value)}
        step={step}
        type={type}
        value={value}
      />
      {error && (
        <p className="mt-1 text-xs text-red-700" id={`${id}-error`}>
          {error}
        </p>
      )}
      {!error && hint && (
        <p className="mt-1 text-xs text-slate-500" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}

interface CheckboxFieldProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
}

interface SelectFieldProps {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}

export function SelectField({ label, value, options, onChange }: SelectFieldProps) {
  const id = useId();

  return (
    <div className="min-w-0">
      <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <select
        className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
        id={id}
        onChange={(event) => onChange(event.currentTarget.value)}
        value={value}
      >
        <option value="">Not specified</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function CheckboxField({ label, checked, onChange, hint }: CheckboxFieldProps) {
  const id = useId();

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <label className="flex cursor-pointer items-start gap-3" htmlFor={id}>
        <input
          checked={checked}
          className="mt-0.5 size-4 rounded border-slate-300 accent-teal-700 focus:ring-teal-600"
          id={id}
          onChange={(event) => onChange(event.currentTarget.checked)}
          type="checkbox"
        />
        <span>
          <span className="block text-sm font-medium text-slate-800">{label}</span>
          {hint && <span className="mt-1 block text-xs leading-5 text-slate-500">{hint}</span>}
        </span>
      </label>
    </div>
  );
}
