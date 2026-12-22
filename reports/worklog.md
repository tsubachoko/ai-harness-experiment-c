# 作業ログ

## 1 [setup] 作業開始

- 日時: 2026-12-22T15:30:32Z
- 実施内容: `instructions/` の 3 文書を読了。detached HEAD だったため作業ブランチ `claude/json-cms` を作成。React Router 8.5.5 / Vite 8 / TypeScript 7 / Vitest / Biome / Playwright を導入。
- 判断と根拠: Playwright は環境に同梱のブラウザに合わせ 1.63.0 に固定（ブラウザの追加取得を不要にする）。`react-router-serve` は 3000 番使用中に黙って別ポートへ逃げるため使わず、`server.js` を自前で持つ（2.2 の契約）。
- 次にやること: 設計と実装順序の決定

## 2 [design] 要件一覧・実装順序・主要な設計判断

- 日時: 2026-12-22T15:30:33Z
- 実施内容: 実装順序を「domain（検証・整形・履歴の畳み込み）→ 永続化 → サービス（認可・不変条件）→ F-AUTH-1〜6 → F-ENTRY-1〜7 / F-LIST-1〜5 → F-HIST-1〜6 → F-USER-1〜5 → N-1〜6」とした。詳細と仕様解釈の一覧は [docs/design.md](../docs/design.md)。
- 判断と根拠: 永続化は Node 標準の `node:sqlite`（ネイティブビルド不要・トランザクションあり・優先順位 1 位のデータ整合性に直結）。依存方向は Biome の `noRestrictedImports` で強制する。
- 次にやること: domain 層とその単体テスト
