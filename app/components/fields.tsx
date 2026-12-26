import type { ComponentProps, ReactNode } from "react";

interface FieldProps {
  name: string;
  label: string;
  testId: string;
  hint?: ReactNode;
  error?: string | undefined;
}

function describedBy({ name, hint, error }: FieldProps): string | undefined {
  const ids = [hint ? `${name}-hint` : "", error ? `${name}-error` : ""].filter(Boolean);
  return ids.join(" ") || undefined;
}

/** 入力要素に共通の属性。id は name と同じで、エラー一覧からのリンク先になる。 */
function inputProps(field: FieldProps) {
  return {
    id: field.name,
    name: field.name,
    "data-testid": field.testId,
    "aria-describedby": describedBy(field),
    "aria-invalid": field.error ? true : undefined,
  };
}

function Field({ field, children }: { field: FieldProps; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={field.name}>{field.label}</label>
      {children}
      <Notes {...field} />
    </div>
  );
}

function Notes({ name, hint, error }: FieldProps) {
  return (
    <>
      {error && (
        <p id={`${name}-error`} className="field-error">
          {error}
        </p>
      )}
      {hint && (
        <p id={`${name}-hint`} className="hint">
          {hint}
        </p>
      )}
    </>
  );
}

export function TextField({
  testId,
  label,
  hint,
  error,
  ...input
}: FieldProps & Omit<ComponentProps<"input">, "name">) {
  const field = { name: input.name, testId, label, hint, error };
  return (
    <Field field={field}>
      <input type="text" {...input} {...inputProps(field)} />
    </Field>
  );
}

export function TextAreaField({
  testId,
  label,
  hint,
  error,
  ...input
}: FieldProps & Omit<ComponentProps<"textarea">, "name">) {
  const field = { name: input.name, testId, label, hint, error };
  return (
    <Field field={field}>
      <textarea {...input} {...inputProps(field)} />
    </Field>
  );
}

export function SelectField({
  testId,
  label,
  hint,
  error,
  options,
  ...input
}: FieldProps &
  Omit<ComponentProps<"select">, "name"> & {
    options: readonly { value: string; label: string }[];
  }) {
  const field = { name: input.name, testId, label, hint, error };
  return (
    <Field field={field}>
      <select {...input} {...inputProps(field)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function CheckboxField({
  testId,
  label,
  hint,
  error,
  ...input
}: FieldProps & Omit<ComponentProps<"input">, "name">) {
  const field = { name: input.name, testId, label, hint, error };
  return (
    <div className="field checkbox">
      <label>
        <input type="checkbox" {...input} {...inputProps(field)} />
        {label}
      </label>
      <Notes {...field} />
    </div>
  );
}
