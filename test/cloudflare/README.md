# KURO SNS test backend

このディレクトリは \`test/kuro-sns.html\` 専用です。リポジトリ直下のWorker・wrangler設定・SNS APIは変更しません。

## 構成
- Supabase Auth: ユーザー認証とUUID発行
- Supabase \`public.profiles\`: 表示名、ユーザーネーム、自己紹介、プロフィール画像、ウェブサイト、SNSリンクなどプロフィールの唯一の保存先
- Cloudflare D1: 投稿、コメント、リアクション、DM、グループチャット、コミュニティ、交流データ。各レコードにはSupabase AuthのUUIDだけを保存し、プロフィール情報は複製しない
- Cloudflare Durable Objects: WebSocketによる入力中・presence等のリアルタイムイベント
- Cloudinary: メディアアップロード（unsigned upload preset）
- Cloudflare Worker: \`kuro-sns-worker.js\`

## プロフィールとユーザーID
- \`auth.users.id\` と \`public.profiles.id\` は同じUUIDです。
- 新規登録時はSupabase Authの \`on_auth_user_created_kuro_profile\` トリガーが \`public.profiles\` を作成します。
- WorkerはBearer access tokenをSupabase Authで検証し、本人のプロフィールを \`public.profiles\` から取得・更新します。
- 公開プロフィールの参照もSupabase Data API経由で行い、D1の \`user_profiles\` テーブルは使用しません。
- D1の投稿・DM・メンバーなどはSupabase UUIDでユーザーを参照します。プロフィール項目をD1に書き込まないでください。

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

マイグレーションSQLは \`cloudflare/migrations/\` に機能別で保存。D1間のJOIN/トランザクションは使わず、API側でUUIDを介して整合性を保ちます。

## Worker secrets
\`test/\` を作業ディレクトリとして次を設定してください:
- \`SUPABASE_URL\`
- \`SUPABASE_ANON_KEY\`（publishable/anon key）
- \`CLOUDINARY_CLOUD_NAME\`
- \`CLOUDINARY_UPLOAD_PRESET\`

service role keyやsecret keyをブラウザに置かないでください。プロフィール更新はログイン中ユーザーのJWTと \`public.profiles\` のRLSで制御します。

## デプロイ
\`\`\`sh
cd test
npx wrangler deploy --config wrangler.toml
npx wrangler d1 execute kuro-sns-social --remote --file=cloudflare/migrations/social/0008_retire_d1_user_profiles.sql --config wrangler.toml
\`\`\`

初期7DBのスキーマはCloudflare側に直接適用済みです。D1のmigration履歴が未作成の場合は、既存SQLを一括で再適用せず、追加マイグレーションを個別に適用してください。

## フロントエンド接続
\`kuro-sns-config.js\` の \`apiBase\` にWorkerのURL（末尾に \`/api\`）を、\`supabaseUrl\` と \`supabaseAnonKey\` にSupabaseのURLと公開用publishable keyを設定します。ログイン欄にはSupabase Authのメールアドレスとパスワードを入力します。設定が空のままなら既存のローカルモードが維持されます。

## API
\`/api/health\` は公開、その他はSupabase access tokenをBearerで受け取り、Supabase Authの \`/auth/v1/user\` で検証します。プロフィールは \`/rest/v1/profiles\` から取得し、本人の行だけ更新します。未対応のAPIは404、認証失敗は401です。
