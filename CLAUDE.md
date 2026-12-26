# 開発の手引き

- 仕様は `instructions/cms-spec.md` と `instructions/cms-spec-change-1.md`（食い違いは後者を優先）、設計と仕様の解釈は `docs/design.md`。`instructions/`、`.claude/settings.json`、`.claude/hooks/` は変更しない。
- 変更したら `npm run verify`（約 30 秒、失敗した検証の出力だけを表示）。型・Lint・単体が緑でも本番起動で壊れることがあるため、E2E まで必ず流す（improvements/001）。
- 書き込みは `app/server/services/` に置き、1 つの `transaction` の中で `authorize` → `assertCanChange`（既存エントリの担当者）→ 検証 → 変更 → `appendHistory` を行う。`transaction` の中で `await` しない（ハッシュ計算は外で済ませる）。
- 利用者に理由を示す拒否は `DomainError` を投げる。それ以外の例外は 500 として扱われ、理由は画面に出ない。
- テスト名には要件 ID を含める（`tests/unit/contract.test.ts` が仕様書と変更書の両方と照合する）。
- 編集フォームは失敗時に読み直さない（`reloadAfterSuccess`）。読み直すと version が新しくなり、競合を見逃して上書きする。
- `server.js` では React に依存するモジュールを静的に import しない（`NODE_ENV` の設定が間に合わない）。
- version を増やすのは内容の保存（`CONTENT_ACTIONS`）だけ。公開・担当者の変更は version では競合を検出できないので、必要なら読み込み時点の値を送って比べる（`loadedOwner`）。
- データの構造を変えるときは `SCHEMA_VERSION` を上げて `MIGRATIONS` に追記し、旧版の実データを `tests/fixtures/` に採ってから実装する（improvements/006）。
