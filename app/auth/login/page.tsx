"use client";

import { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { hasAllowedEmailConfig, isAllowedEmail } from "@/lib/auth";
import { supabase, supabaseEnvError } from "@/lib/supabase";

function LoginPageInner() {
	const router = useRouter();
	const searchParams = useSearchParams();
	const [isLoading, setIsLoading] = useState(false);
	const [isCheckingAuth, setIsCheckingAuth] = useState(true);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	const queryReason = searchParams.get("reason");
	const reasonError =
		queryReason === "unauthorized"
			? "許可されていないアカウントのためログインできません。"
			: queryReason === "env_missing"
			? "Supabase設定が不足しています。NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY を設定してください。"
			: null;

	useEffect(() => {
		let isMounted = true;

		const verifyCurrentUser = async () => {
			if (supabaseEnvError) {
				setIsCheckingAuth(false);
				return;
			}

			const { data, error } = await supabase.auth.getUser();
			const user = data.user;

			if (!isMounted) {
				return;
			}

			if (error || !user) {
				setIsCheckingAuth(false);
				return;
			}

			if (!hasAllowedEmailConfig() || !isAllowedEmail(user.email)) {
				await supabase.auth.signOut();
				setErrorMessage("許可されていないアカウントのためログインできません。");
				setIsCheckingAuth(false);
				return;
			}

			router.replace("/home");
		};

		verifyCurrentUser();

		return () => {
			isMounted = false;
		};
	}, [router]);

	const handleGoogleLogin = async () => {
		setIsLoading(true);
		setErrorMessage(null);

		if (supabaseEnvError) {
			setErrorMessage(
				"Supabase設定が不足しています。NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY を設定してください。"
			);
			setIsLoading(false);
			return;
		}

		if (!hasAllowedEmailConfig()) {
			setErrorMessage(
				"許可メールが設定されていません。NEXT_PUBLIC_ALLOWED_EMAILS を設定してください。"
			);
			setIsLoading(false);
			return;
		}

		const { error } = await supabase.auth.signInWithOAuth({
			provider: "google",
			options: {
				redirectTo: `${window.location.origin}/auth/callback?next=/home`,
			},
		});

		if (error) {
			setErrorMessage("ログインに失敗しました。時間をおいて再試行してください。");
			setIsLoading(false);
		}
	};

	if (isCheckingAuth) {
		return (
			<div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-sky-100 via-blue-50 to-cyan-50 px-6">
				<p className="rounded-xl bg-white/80 px-5 py-3 text-sm font-medium text-slate-700 shadow-sm">
					セッションを確認中...
				</p>
			</div>
		);
	}

	return (
		<div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-b from-sky-100 via-blue-50 to-cyan-50 px-6 py-10">
			<div className="pointer-events-none absolute -left-20 -top-14 h-64 w-64 rounded-full bg-sky-300/40 blur-3xl" />
			<div className="pointer-events-none absolute -right-16 bottom-0 h-72 w-72 rounded-full bg-cyan-300/35 blur-3xl" />

			<main className="relative z-10 w-full max-w-md rounded-3xl border border-sky-100 bg-white/90 p-8 shadow-xl shadow-sky-200/40 backdrop-blur">
				<p className="mb-3 inline-flex rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold tracking-wide text-sky-700">
					Future Note
				</p>
				<h1 className="text-3xl font-semibold tracking-tight text-slate-900">
					ログイン
				</h1>
				<p className="mt-2 text-sm leading-6 text-slate-600">
					Googleアカウントでサインインして、手帳データにアクセスします。
				</p>

				<button
					type="button"
					onClick={handleGoogleLogin}
					disabled={isLoading}
					className="mt-7 inline-flex w-full items-center justify-center gap-3 rounded-xl bg-sky-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-sky-400"
				>
					<span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-bold text-sky-600">
						G
					</span>
					{isLoading ? "Googleへ接続中..." : "Googleでログイン"}
				</button>

				<p className="mt-5 text-center text-sm text-slate-500">
					初めて使う場合は
					<Link href="/auth/signup" className="ml-1 font-semibold text-sky-700 hover:text-sky-800">
						新規登録
					</Link>
				</p>

				{(errorMessage || reasonError) && (
					<p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
						{errorMessage ?? reasonError}
					</p>
				)}
			</main>
		</div>
	);
}

export default function LoginPage() {
	return (
		<Suspense
			fallback={
				<div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-sky-100 via-blue-50 to-cyan-50 px-6">
					<p className="rounded-xl bg-white/80 px-5 py-3 text-sm font-medium text-slate-700 shadow-sm">
						読み込み中...
					</p>
				</div>
			}
		>
			<LoginPageInner />
		</Suspense>
	);
}
