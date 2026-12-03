# KURO SNS test backend

このディレクトリは `test/kuro-sns.html` 専用です。リポジトリ直下のWorker・wrangler設定・SNS APIは変更しません。

## 構成
- Supabase Auth: ユーザー認証とユーザーIDの発行（D1にはユーザーパスワードを保存しない）
- Cloudflare D1: 投稿、コメント、リアクション、DM、グループチャット、コミュニティ、交流データを7DBに分離
- Cloudflare Durable Objects: WebSocketによる入力中・presence等のリアルタイムイベント
- Cloudinary: メディアアップロード（unsigned upload preset）
- Cloudflare Worker: `kuro-sns-worker.js`

## データベース
| Binding | D1 |
|---|---|
| DB_POSTS | kuro-sns-posts |
| DB_COMMENTS | kuro-sns-comments |
| DB_LIKES | kuro-sns-likes |
| DB_DM | kuro-sns-dm |
| DB_GROUP | kuro-sns-group-chat |
| DB_COMMUNITY | kuro-sns-community |
| DB_SOCIAL | kuro-sns-social |

マイグレーションSQLは `migrations/` に機能別で保存。D1間のJOIN/トランザクションは使わず、API側でIDを介して整合性を保ちます。

## Worker secrets
`test/` を作業ディレクトリとして次を設定してください:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_UPLOAD_PRESET`

`SUPABASE_ANON_KEY` は公開可能なanon/publishable keyのみ。service role keyやJWT signing secretをブラウザに置かないでください。

## デプロイ
```sh
cd test
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_ANON_KEY
npx wrangler secret put CLOUDINARY_CLOUD_NAME
npx wrangler secret put CLOUDINARY_UPLOAD_PRESET
npx wrangler deploy --config wrangler.toml
```

初回のみ各DBのmigrationを適用:
```sh
npx wrangler d1 migrations apply kuro-sns-posts --remote --config wrangler.toml
```
他のDBは各SQLをCloudflare D1 migrations APIまたはCloudflare DashboardのConsoleで適用してください。すでに作成済みの7DBにはこの変更で初期スキーマを直接適用済みです。

## API
`/api/health` は公開、その他はSupabase access tokenをBearerで受け取り、Supabase Authの `/auth/v1/user` で検証します。未対応のAPIは404を返し、認証失敗は401です。
