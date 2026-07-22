"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";

export default function AuthCallbackPage() {
	const router = useRouter();
	const searchParams = useSearchParams();

	useEffect(() => {
		const code = searchParams.get("code");
		const next = searchParams.get("next") ?? "/auth/login";

		if (!code) {
			router.replace("/auth/login");
			return;
		}

		supabase.auth.exchangeCodeForSession(code).then(({ error }) => {
			if (error) {
				router.replace("/auth/login");
			} else {
				router.replace(next);
			}
		});
	}, [router, searchParams]);

	return (
		<div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-sky-100 via-blue-50 to-cyan-50 px-6">
			<p className="rounded-xl bg-white/80 px-5 py-3 text-sm font-medium text-slate-700 shadow-sm">
				認証処理中...
			</p>
		</div>
	);
}
