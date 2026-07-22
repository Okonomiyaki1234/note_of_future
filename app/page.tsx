import Link from "next/link";

export default function LandingPage() {
  return (
    <main className="relative flex min-h-screen items-center overflow-hidden bg-[radial-gradient(circle_at_top,_#e0f2fe,_#f8fbff_45%,_#eef6ff)] px-6 py-16">
      <div className="absolute inset-0 bg-[linear-gradient(120deg,rgba(125,211,252,0.16),transparent_35%,rgba(186,230,253,0.2))]" />
      <div className="absolute left-0 top-16 h-72 w-72 rounded-full bg-sky-200/40 blur-3xl" />
      <div className="absolute bottom-0 right-0 h-80 w-80 rounded-full bg-cyan-200/40 blur-3xl" />

      <section className="relative mx-auto grid w-full max-w-6xl gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
        <div>
          <p className="inline-flex rounded-full border border-sky-200 bg-white/80 px-4 py-1 text-sm font-semibold tracking-wide text-sky-700 backdrop-blur">
            Future Note
          </p>
          <h1 className="mt-6 max-w-3xl text-5xl font-semibold tracking-tight text-slate-950 sm:text-6xl">
            学校の予定と個人の手帳を、ひとつの画面に。
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600">
            未来手帳は、学校全体のスケジュールと個人の予定管理をつなげるためのアプリです。
            Googleアカウントで安全にログインし、日々の計画を整理できます。
          </p>

          <div className="mt-10 flex flex-col gap-4 sm:flex-row">
            <Link
              href="/auth/login"
              className="inline-flex items-center justify-center rounded-xl bg-sky-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-sky-700"
            >
              ログインへ
            </Link>
            <Link
              href="/auth/signup"
              className="inline-flex items-center justify-center rounded-xl border border-sky-200 bg-white/80 px-6 py-3 text-sm font-semibold text-sky-800 transition hover:bg-sky-50"
            >
              新規登録へ
            </Link>
          </div>
        </div>

        <div className="rounded-[2rem] border border-sky-100 bg-white/80 p-6 shadow-xl shadow-sky-100/60 backdrop-blur">
          <div className="rounded-[1.5rem] bg-sky-50 p-6">
            <div className="flex items-center justify-between rounded-2xl bg-white p-4 shadow-sm">
              <div>
                <p className="text-sm font-semibold text-slate-900">今週の予定</p>
                <p className="mt-1 text-sm text-slate-500">個人予定と学校行事をまとめて表示</p>
              </div>
              <div className="rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-700">
                共有中
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <p className="text-sm font-medium text-slate-900">7/24 ホームルーム</p>
                <p className="mt-1 text-sm text-slate-500">提出物確認・週予定整理</p>
              </div>
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <p className="text-sm font-medium text-slate-900">7/25 学年集会</p>
                <p className="mt-1 text-sm text-slate-500">全体予定と個人目標の接続</p>
              </div>
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <p className="text-sm font-medium text-slate-900">7/26 自習計画</p>
                <p className="mt-1 text-sm text-slate-500">放課後学習 16:00 - 18:00</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
