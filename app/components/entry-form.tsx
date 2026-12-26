import type { ReactNode } from "react";
import { Form, useNavigation } from "react-router";
import { ENTRY_LIMITS } from "../domain/constraints.ts";
import { ENTRY_ATTRIBUTES, type EntryContent } from "../domain/entry.ts";
import type { Failure } from "../domain/errors.ts";
import type { RawFields } from "../domain/fields.ts";
import { CheckboxField, SelectField, TextAreaField, TextField } from "./fields.tsx";
import { FailureMessage } from "./messages.tsx";

export const ENTRY_LABELS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(ENTRY_ATTRIBUTES).map(([key, { label }]) => [key, label])),
  version: "version",
};

const FORMAT_OPTIONS = [
  { value: "pretty", label: "pretty（インデント 2 で整形）" },
  { value: "minified", label: "minified（空白なし）" },
];

interface EntryFormProps {
  entry: EntryContent & { version?: number };
  /** 拒否された送信の値。あれば entry より優先し、入力内容と読み込み時点の version を保つ。 */
  submitted?: RawFields | undefined;
  failure?: Failure | undefined;
  readOnly?: boolean;
  conflictHelp?: ReactNode;
}

function initialValues({ entry, submitted }: EntryFormProps) {
  if (!submitted) return { ...entry, version: String(entry.version ?? "") };
  return {
    name: submitted.name,
    slug: submitted.slug,
    description: submitted.description,
    body: submitted.body,
    published: Boolean(submitted.published),
    outputFormat: submitted.outputFormat,
    outputEnvelope: Boolean(submitted.outputEnvelope),
    version: submitted.version ?? "",
  };
}

export function EntryForm(props: EntryFormProps) {
  const { failure, readOnly = false, conflictHelp } = props;
  const values = initialValues(props);
  const submitting = useNavigation().state !== "idle";
  return (
    <>
      <FailureMessage failure={failure} labels={ENTRY_LABELS}>
        {failure?.code === "conflict" && conflictHelp}
      </FailureMessage>
      <Form method="post" noValidate autoComplete="off" className="panel">
        <input type="hidden" name="version" value={values.version} />
        <ContentFields values={values} errors={failure?.fieldErrors} readOnly={readOnly} />
        <OutputFields values={values} errors={failure?.fieldErrors} readOnly={readOnly} />
        {!readOnly && (
          <button type="submit" className="primary" data-testid="entry-save" disabled={submitting}>
            {submitting ? "保存中…" : "保存"}
          </button>
        )}
      </Form>
    </>
  );
}

interface FieldGroupProps {
  values: ReturnType<typeof initialValues>;
  errors: Record<string, string> | undefined;
  readOnly: boolean;
}

function ContentFields({ values, errors, readOnly }: FieldGroupProps) {
  return (
    <>
      <TextField
        name="name"
        label={ENTRY_ATTRIBUTES.name.label}
        testId="entry-name"
        hint={`必須。1〜${ENTRY_LIMITS.nameMax} 文字`}
        error={errors?.name}
        defaultValue={values.name}
        readOnly={readOnly}
      />
      <TextField
        name="slug"
        label={ENTRY_ATTRIBUTES.slug.label}
        testId="entry-slug"
        hint={`必須。公開 URL の一部。英小文字・数字をハイフンで区切る（例: site-config）。${ENTRY_LIMITS.slugMax} 文字以下`}
        error={errors?.slug}
        defaultValue={values.slug}
        readOnly={readOnly}
        spellCheck={false}
      />
      <TextAreaField
        name="description"
        label={ENTRY_ATTRIBUTES.description.label}
        testId="entry-description"
        hint={`任意。${ENTRY_LIMITS.descriptionMax} 文字以下`}
        error={errors?.description}
        defaultValue={values.description}
        readOnly={readOnly}
        rows={2}
      />
      <TextAreaField
        name="body"
        label={ENTRY_ATTRIBUTES.body.label}
        testId="entry-body"
        hint="必須。正しい JSON。1 MB 以下"
        error={errors?.body}
        defaultValue={values.body}
        readOnly={readOnly}
        rows={16}
        spellCheck={false}
        className="code"
      />
    </>
  );
}

function OutputFields({ values, errors, readOnly }: FieldGroupProps) {
  return (
    <fieldset>
      <legend>公開と出力</legend>
      <CheckboxField
        name="published"
        label="公開する"
        testId="entry-publish"
        hint="保存すると、すぐに公開エンドポイントへ反映されます"
        error={errors?.published}
        defaultChecked={values.published}
        disabled={readOnly}
      />
      <SelectField
        name="outputFormat"
        label={ENTRY_ATTRIBUTES.outputFormat.label}
        testId="output-format"
        options={FORMAT_OPTIONS}
        error={errors?.outputFormat}
        defaultValue={values.outputFormat}
        disabled={readOnly}
      />
      <CheckboxField
        name="outputEnvelope"
        label="エンベロープで包む"
        testId="output-envelope"
        hint="slug・version・更新日時を添え、本文を data に入れて返します"
        error={errors?.outputEnvelope}
        defaultChecked={values.outputEnvelope}
        disabled={readOnly}
      />
    </fieldset>
  );
}
