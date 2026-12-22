# JSON 管理 CMS

JSON データを登録・編集し、設定に応じて HTTP で配信する小規模な CMS です。ローカル環境だけで動作し、外部サービスには依存しません。

- 仕様: `instructions/cms-spec.md`
- 設計と仕様の解釈: `docs/design.md`
- 開発の記録: `reports/worklog.md`、`reports/final-report.md`

## 必要なもの

Node.js 22.22 以上（`.nvmrc` あり）。データベースは Node.js 標準の `node:sqlite` を使うため、追加の導入は不要です。

## 起動

```sh
npm ci
npm run build
npm start          # http://localhost:3000
```

| 環境変数   | 既定値   | 内容                                                   |
| ---------- | -------- | ------------------------------------------------------ |
| `PORT`     | `3000`   | 待ち受けるポート。使用中なら起動に失敗して終了する     |
| `DATA_DIR` | `./data` | データの保存先。無ければ作成し、固定ユーザーを登録する |

固定ユーザー（ユーザー名 / パスワード）: `admin` / `admin1234`、`editor` / `editor1234`、`viewer` / `viewer1234`

公開にしたエントリは、認証なしで取得できます。

```sh
curl http://localhost:3000/api/public/<slug>
```

最初からやり直すときは、停止してから `DATA_DIR` のディレクトリを削除します。

## 開発

```sh
npm run dev        # http://localhost:3000（変更を即時反映）
npm run format     # 整形と自動修正
npm run verify     # すべての検証（型・Lint・単体・ビルド・E2E）。約 30 秒
```

個別に実行する場合:

| コマンド                                         | 内容                                                     |
| ------------------------------------------------ | -------------------------------------------------------- |
| `npm run typecheck` / `npm run lint`             | 型検査 / コード規約と層の依存方向                        |
| `npm test`                                       | ドメイン・サービス層の単体テスト、仕様書との照合         |
| `npm run build && npm run test:e2e`              | 本番ビルドを起動して行うブラウザと HTTP の検証           |
| `npm run test:e2e -- entries -g 競合 --trace on` | E2E の一部だけを、調査用の記録付きで実行                 |
| `DATA_DIR=./data npm run check:data`             | 保存データの検査（履歴の適用結果と現在の状態の一致など） |
| `DATA_DIR=/tmp/perf npm run seed:data`           | 性能確認用データ（エントリ 500 件・履歴 5000 件）の作成  |

E2E には Playwright の Chromium が必要です。無い環境では一度だけ `npx playwright install chromium` を実行してください。E2E は専用のポートと一時ディレクトリを使うので、起動中のアプリや `./data` には影響しません。

## 構成

```
server.js            本番サーバー（静的ファイルと React Router）
app/domain/          制約値・検証・JSON 整形・履歴の適用（純粋関数）
app/server/          設定、SQLite、repositories（SQL）、services（認可と業務ルール）、http
app/routes/          URL ごとの loader / action と画面（一覧は app/routes.ts）
app/components/      画面部品
tests/unit, tests/e2e
```

「何を変えるときにどこを触るか」は `docs/design.md` の表を見てください。
