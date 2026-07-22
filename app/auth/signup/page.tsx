"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { hasAllowedEmailConfig, isAllowedEmail } from "@/lib/auth";
import { supabase, supabaseEnvError } from "@/lib/supabase";

// --- grade エンコード: 中1=1..中3=3, 高1=4..高3=6
const GRADE_OPTIONS = [
	{ label: "中学1年", value: 1 },
	{ label: "中学2年", value: 2 },
	{ label: "中学3年", value: 3 },
	{ label: "高校1年", value: 4 },
	{ label: "高校2年", value: 5 },
	{ label: "高校3年", value: 6 },
];

// --- class エンコード: 中等部 A=101..E=105 / 高等部 1組=201..10組=210
const MIDDLE_CLASS_OPTIONS = [
	{ label: "A組", value: 101 },
	{ label: "B組", value: 102 },
	{ label: "C組", value: 103 },
	{ label: "D組", value: 104 },
	{ label: "E組", value: 105 },
];
const HIGH_CLASS_OPTIONS = Array.from({ length: 10 }, (_, i) => ({
	label: `${i + 1}組`,
	value: 201 + i,
}));

function getClassOptions(gradeValue: number) {
	return gradeValue >= 1 && gradeValue <= 3 ? MIDDLE_CLASS_OPTIONS : HIGH_CLASS_OPTIONS;
}

// role 自動判定
// "sshuku" を含む → student
// "pshuku" を含む → student（将来的な分類のため別ブランチ）
// どちらも含まない → teacher
function deriveRole(email: string): "student" | "teacher" {
	const lower = email.toLowerCase();
	if (lower.includes("sshuku")) return "student";
	if (lower.includes("pshuku")) return "student";
	return "teacher";
}

const ROLE_LABEL: Record<"student" | "teacher", string> = {
	student: "生徒",
	teacher: "教員",
};

type SignupFormState = {
	name: string;
	grade: string;
	classValue: string;
	number: string;
	emailConfirm: string;
};

const initialFormState: SignupFormState = {
	name: "",
	grade: "",
	classValue: "",
	number: "",
	emailConfirm: "",
};

export default function SignupPage() {
	const router = useRouter();
	const [isCheckingAuth, setIsCheckingAuth] = useState(true);
	const [isLoading, setIsLoading] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	const [userId, setUserId] = useState<string | null>(null);
	const [userEmail, setUserEmail] = useState<string | null>(null);
	const [form, setForm] = useState<SignupFormState>(initialFormState);

	useEffect(() => {
		let isMounted = true;

		const verifyCurrentUser = async () => {
			if (supabaseEnvError) {
				setErrorMessage(
					"Supabase設定が不足しています。NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY を設定してください。"
				);
				setIsCheckingAuth(false);
				return;
			}

			const { data, error } = await supabase.auth.getUser();
			const user = data.user;

			if (!isMounted) return;

			if (error || !user) {
				setIsCheckingAuth(false);
				return;
			}

			if (!hasAllowedEmailConfig() || !isAllowedEmail(user.email)) {
				await supabase.auth.signOut();
				setErrorMessage("許可されていないアカウントのため登録できません。");
				setIsCheckingAuth(false);
				return;
			}

			// すでに users テーブルに登録済みなら /home へ
			const { data: profile } = await supabase
				.from("users")
				.select("id")
				.eq("id", user.id)
				.maybeSingle();

			if (!isMounted) return;

			if (profile) {
				router.replace("/home");
				return;
			}

			setUserId(user.id);
			setUserEmail(user.email ?? null);
			setIsCheckingAuth(false);
		};

		verifyCurrentUser();

		return () => {
			isMounted = false;
		};
	}, [router]);

	const handleGoogleSignup = async () => {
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
				redirectTo: `${window.location.origin}/auth/callback?next=/auth/signup`,
			},
		});

		if (error) {
			setErrorMessage("Google認証に失敗しました。時間をおいて再試行してください。");
			setIsLoading(false);
		}
	};

	const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!userId || !userEmail) return;

		if (form.emailConfirm.trim().toLowerCase() !== userEmail.toLowerCase()) {
			setErrorMessage("メールアドレスが一致しません。再確認してください。");
			return;
		}

		setIsLoading(true);
		setErrorMessage(null);

		const role = deriveRole(userEmail);

		const { error } = await supabase.from("users").insert({
			id: userId,
			name: form.name.trim(),
			number: form.number ? parseInt(form.number) : null,
			grade: parseInt(form.grade),
			class: parseInt(form.classValue),
			role,
		});

		if (error) {
			setErrorMessage(`登録に失敗しました: ${error.message}`);
			setIsLoading(false);
			return;
		}

		router.replace("/home");
	};

	const handleGradeChange = (value: string) => {
		setForm((s) => ({ ...s, grade: value, classValue: "" }));
	};

	const selectedGrade = form.grade ? parseInt(form.grade) : null;
	const classOptions = selectedGrade ? getClassOptions(selectedGrade) : [];
	const derivedRole = userEmail ? deriveRole(userEmail) : null;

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
			<div className="pointer-events-none absolute -left-16 top-8 h-72 w-72 rounded-full bg-sky-300/35 blur-3xl" />
			<div className="pointer-events-none absolute -right-16 bottom-0 h-80 w-80 rounded-full bg-cyan-300/30 blur-3xl" />

			<main className="relative z-10 w-full max-w-xl rounded-3xl border border-sky-100 bg-white/90 p-8 shadow-xl shadow-sky-200/40 backdrop-blur">
				<div className="flex items-start justify-between gap-4">
					<div>
						<p className="inline-flex rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold tracking-wide text-sky-700">
							Future Note
						</p>
						<h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
							新規登録
						</h1>
						<p className="mt-2 text-sm leading-6 text-slate-600">
							{!userEmail
								? "まずGoogleアカウントで認証し、その後に基本情報を入力してください。"
								: "基本情報を入力して登録を完了してください。"}
						</p>
					</div>
					<Link href="/auth/login" className="text-sm font-semibold text-sky-700 hover:text-sky-800">
						ログインへ
					</Link>
				</div>

				{!userEmail ? (
					<div className="mt-8 rounded-2xl border border-sky-100 bg-sky-50/60 p-6">
						<button
							type="button"
							onClick={handleGoogleSignup}
							disabled={isLoading}
							className="inline-flex w-full items-center justify-center gap-3 rounded-xl bg-sky-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-sky-400"
						>
							<span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-bold text-sky-600">
								G
							</span>
							{isLoading ? "Googleへ接続中..." : "Googleで認証して登録を開始"}
						</button>
					</div>
				) : (
					<form onSubmit={handleSubmit} className="mt-8 space-y-5">
						{/* 認証済みメール */}
						<div className="rounded-2xl border border-sky-100 bg-sky-50/60 p-4 text-sm text-slate-700">
							認証済みアカウント: <span className="font-semibold">{userEmail}</span>
						</div>

						{/* 名前 */}
						<label className="block">
							<span className="mb-2 block text-sm font-medium text-slate-700">名前</span>
							<input
								type="text"
								value={form.name}
								onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))}
								className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-sky-300"
								placeholder="山田 太郎"
								required
							/>
						</label>

{/* 役職（メールアドレスから自動判定） */}
					<div>
						<span className="mb-2 block text-sm font-medium text-slate-700">役職（自動判定）</span>
						<div className="flex items-center gap-2 rounded-xl border border-sky-100 bg-slate-50 px-4 py-3 text-sm text-slate-700">
							<span className="inline-flex rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-700">
								{derivedRole ? ROLE_LABEL[derivedRole] : "―"}
							</span>
							<span className="text-slate-400">メールアドレスをもとに自動で設定されます</span>
						</div>
					</div>

						<div className="grid gap-4 sm:grid-cols-3">
							{/* 学年 */}
							<label className="block">
								<span className="mb-2 block text-sm font-medium text-slate-700">学年</span>
								<select
									value={form.grade}
									onChange={(e) => handleGradeChange(e.target.value)}
									className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-sky-300"
									required
								>
									<option value="" disabled>選択</option>
									{GRADE_OPTIONS.map((opt) => (
										<option key={opt.value} value={opt.value}>
											{opt.label}
										</option>
									))}
								</select>
							</label>

							{/* クラス */}
							<label className="block">
								<span className="mb-2 block text-sm font-medium text-slate-700">クラス</span>
								<select
									value={form.classValue}
									onChange={(e) => setForm((s) => ({ ...s, classValue: e.target.value }))}
									className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-sky-300 disabled:bg-slate-50 disabled:text-slate-400"
									required
									disabled={!selectedGrade}
								>
									<option value="" disabled>選択</option>
									{classOptions.map((opt) => (
										<option key={opt.value} value={opt.value}>
											{opt.label}
										</option>
									))}
								</select>
							</label>

							{/* 出席番号 */}
							<label className="block">
								<span className="mb-2 block text-sm font-medium text-slate-700">出席番号</span>
								<input
									type="number"
									min="1"
									value={form.number}
									onChange={(e) => setForm((s) => ({ ...s, number: e.target.value }))}
									className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-sky-300"
									placeholder="15"
								/>
							</label>
						</div>

						{/* メールアドレス確認 */}
						<label className="block">
							<span className="mb-2 block text-sm font-medium text-slate-700">
								メールアドレス確認
								<span className="ml-1 text-xs font-normal text-slate-400">（登録情報の確認のため再入力）</span>
							</span>
							<input
								type="email"
								value={form.emailConfirm}
								onChange={(e) => setForm((s) => ({ ...s, emailConfirm: e.target.value }))}
								className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-sky-300"
								placeholder={userEmail ?? ""}
								required
							/>
						</label>

						<button
							type="submit"
							disabled={isLoading}
							className="inline-flex w-full items-center justify-center rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-500"
						>
							{isLoading ? "登録中..." : "登録を完了する"}
						</button>
					</form>
				)}

				{userEmail && (
					<div className="mt-6 flex justify-end text-sm">
						<button
							type="button"
							onClick={async () => {
								await supabase.auth.signOut();
								router.replace("/auth/login");
							}}
							className="font-semibold text-sky-700 hover:text-sky-800"
						>
							サインアウト
						</button>
					</div>
				)}
			</main>
		</div>
	);
}
