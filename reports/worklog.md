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

## 3 [implement] domain・永続化・サービス層

- 日時: 2026-12-22T15:41:25Z（実施は直前のコミット 146a455 の時点。まとめて記録）
- 実施内容: 検証・JSON 整形・履歴の畳み込み、SQLite スキーマ、認可と不変条件を持つサービス層、単体テスト 85 件（F-ENTRY / F-LIST / F-HIST / F-USER / F-AUTH の業務ルール）。
- 判断と根拠: `node:sqlite` は NUL 以降を切り捨てることを実測したため、制御文字は検証で拒否する。
- 検出した問題: 同じミリ秒に更新した 2 件の並びが逆転（F-LIST-4）。同時刻は履歴番号で決着させた。単体テストで即座に検出できたため、フローの改善は不要と判断。
- 次にやること: HTTP 層と画面

## 4 [implement] HTTP 層・全画面・本番サーバー

- 日時: 2026-12-22T15:41:25Z
- 実施内容: ルート一式、認証 middleware、フォーム処理、画面部品、`server.js`。
- 検出した問題: 型検査・Lint・単体テスト・ビルドがすべて成功しているのに、本番起動では全画面が 500。`server.js` の静的 import が `NODE_ENV` の設定より先に React の development 版を読み込んでいた。production に固定してから動的 import する形へ修正。→ improvements/001
- 判断と根拠: `NODE_ENV=production` の環境でも `npm ci && npm run build` が通るよう、ビルドに必要な `vite` と `@react-router/dev` は dependencies に置く。
- 次にやること: 本番ビルドを起動する検証基盤

## 5 [improve] 追加: 本番ビルドを起動し、エラー出力も検査する E2E 基盤

- 日時: 2026-12-22T15:41:25Z
- 実施内容: [improvements/001-e2e-on-production-build.md](improvements/001-e2e-on-production-build.md)
- 次にやること: 要件ごとの E2E と直接リクエストの検証
