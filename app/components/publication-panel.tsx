import type { ReactNode } from "react";
import { Form, useNavigation } from "react-router";
import type { Entry } from "../domain/entry.ts";
import { PublicStateBadge } from "./public-state.tsx";

/** 公開状態と、公開・非公開の操作。対象は保存済みの内容で、入力途中の内容は含まない。 */
export function PublicationPanel({ entry, canChange }: { entry: Entry; canChange: boolean }) {
  const path = `/api/public/${entry.slug}`;
  const { version, publishedVersion } = entry;
  return (
    <section className="panel" aria-labelledby="publication">
      <h2 id="publication">公開</h2>
      <dl className="meta">
        <dt>状態</dt>
        <dd>
          <PublicStateBadge entry={entry} />
        </dd>
        {publishedVersion !== null && (
          <>
            <dt>公開版</dt>
            <dd>version {publishedVersion}</dd>
            <dt>公開 URL</dt>
            <dd>
              <a href={path}>{path}</a>
            </dd>
          </>
        )}
      </dl>
      {canChange && (
        <>
          <div className="actions">
            <IntentButton intent="publish" version={version} testId="entry-publish">
              version {version} を公開
            </IntentButton>
            {publishedVersion !== null && (
              <IntentButton intent="unpublish" version={version} testId="entry-unpublish">
                非公開にする
              </IntentButton>
            )}
          </div>
          <p className="hint">
            公開されるのは保存済みの内容です。本文を変更して保存しても、もう一度公開するまで配信される本文は変わりません。
          </p>
        </>
      )}
    </section>
  );
}

function IntentButton({
  intent,
  version,
  testId,
  children,
}: {
  intent: string;
  version: number;
  testId: string;
  children: ReactNode;
}) {
  const submitting = useNavigation().state !== "idle";
  return (
    <Form method="post" className="inline">
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="version" value={version} />
      <button type="submit" data-testid={testId} disabled={submitting}>
        {children}
      </button>
    </Form>
  );
}
