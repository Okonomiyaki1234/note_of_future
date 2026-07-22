This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## 方針

このアプリは、自校専用の「未来手帳」アプリです。

簡単に言えば、週ごとにスケジュールを個人で記入・管理できるものです。
それに加えて、組織で共有される予定も反映し、学校全体の動きと個人の計画を一つにまとめます。

「予定管理をデジタル化したい」「個人と組織の予定をつなげたい」という思いで、このアプリを作成します。

また、データ基盤にはSupabaseを利用する予定です。
ユーザー認証にはSupabase Authを利用し、安全に個人ごとの予定と組織の予定を扱える構成を目指します。

## Getting Started

## Authentication Settings

Googleログインを利用する場合、`.env` に以下を設定してください。

```bash
NEXT_PUBLIC_SUPABASE_URL=your-supabase-url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
NEXT_PUBLIC_ALLOWED_EMAILS=@example.com,user2@example.com
```

`NEXT_PUBLIC_ALLOWED_EMAILS` はカンマ区切りで複数指定できます。
`@example.com` のように書くとドメイン許可、`user2@example.com` のように書くと個別メール許可です。

画面構成は以下です。

- `/` : サービス説明トップページ
- `/auth/login` : Googleログインページ
- `/auth/signup` : 仮の新規登録ページ
- `/home` : ログイン後のページ

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
