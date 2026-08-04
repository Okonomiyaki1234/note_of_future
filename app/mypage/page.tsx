"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { hasAllowedEmailConfig, isAllowedEmail } from "@/lib/auth";
import { supabase, supabaseEnvError } from "@/lib/supabase";

type UserProfileRow = {
	id: string;
	name: string;
	grade: number | null;
	class: number | null;
	number: number | null;
	role: "student" | "teacher";
};

type ProfileFormState = {
	name: string;
	grade: string;
	classValue: string;
	number: string;
};

const GRADE_OPTIONS = [
	{ label: "中学1年", value: 1 },
	{ label: "中学2年", value: 2 },
	{ label: "中学3年", value: 3 },
	{ label: "高校1年", value: 4 },
	{ label: "高校2年", value: 5 },
	{ label: "高校3年", value: 6 },
];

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

const ROLE_LABEL: Record<"student" | "teacher", string> = {
	student: "生徒",
	teacher: "教員",
};

const EMPTY_FORM: ProfileFormState = {
	name: "",
	grade: "",
	classValue: "",
	number: "",
};

function getClassOptions(gradeValue: number) {
	return gradeValue >= 1 && gradeValue <= 3 ? MIDDLE_CLASS_OPTIONS : HIGH_CLASS_OPTIONS;
}

function toInitialFormState(profile: UserProfileRow): ProfileFormState {
	return {
		name: profile.name ?? "",
		grade: profile.grade ? String(profile.grade) : "",
		classValue: profile.class ? String(profile.class) : "",
		number: profile.number ? String(profile.number) : "",
	};
}

function isSameForm(left: ProfileFormState, right: ProfileFormState) {
	return (
		left.name === right.name &&
		left.grade === right.grade &&
		left.classValue === right.classValue &&
		left.number === right.number
	);
}

export default function MyPage() {
	const router = useRouter();
	const [isCheckingAuth, setIsCheckingAuth] = useState(true);
	const [isSaving, setIsSaving] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	const [successMessage, setSuccessMessage] = useState<string | null>(null);
	const [email, setEmail] = useState<string | null>(null);
	const [profile, setProfile] = useState<UserProfileRow | null>(null);
	const [initialForm, setInitialForm] = useState<ProfileFormState>(EMPTY_FORM);
	const [form, setForm] = useState<ProfileFormState>(EMPTY_FORM);

	const [memoContent, setMemoContent] = useState("");
	const [memoId, setMemoId] = useState<string | null>(null);
	const [isMemoSaving, setIsMemoSaving] = useState(false);
	const [memoMessage, setMemoMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

	useEffect(() => {
		let isMounted = true;

		const loadProfile = async () => {
			if (supabaseEnvError) {
				router.replace("/auth/login?reason=env_missing");
				return;
			}

			const { data, error } = await supabase.auth.getUser();
			const user = data.user;

			if (!isMounted) return;

			if (error || !user) {
				router.replace("/auth/login");
				return;
			}

			if (!hasAllowedEmailConfig() || !isAllowedEmail(user.email)) {
				await supabase.auth.signOut();
				router.replace("/auth/login?reason=unauthorized");
				return;
			}

			const { data: profileData, error: profileError } = await supabase
				.from("users")
				.select("id, name, grade, class, number, role")
				.eq("id", user.id)
				.maybeSingle();

			if (!isMounted) return;

			setEmail(user.email ?? null);

			if (profileError) {
				setErrorMessage(`プロフィールの取得に失敗しました: ${profileError.message}`);
				setIsCheckingAuth(false);
				return;
			}

			if (!profileData) {
				setErrorMessage("プロフィールが未登録です。新規登録ページで登録してください。");
				setIsCheckingAuth(false);
				return;
			}

			const loaded = profileData as UserProfileRow;
			const initial = toInitialFormState(loaded);
			setProfile(loaded);
			setInitialForm(initial);
			setForm(initial);

			const { data: memoData } = await supabase
				.from("personal_memo")
				.select("id, content")
				.eq("user_id", user.id)
				.maybeSingle();

			if (!isMounted) return;

			if (memoData) {
				setMemoId(memoData.id as string);
				setMemoContent((memoData.content as string) ?? "");
			}

			setIsCheckingAuth(false);
		};

		loadProfile();

		return () => {
			isMounted = false;
		};
	}, [router]);

	const selectedGrade = form.grade ? Number.parseInt(form.grade, 10) : null;
	const classOptions = useMemo(
		() => (selectedGrade ? getClassOptions(selectedGrade) : []),
		[selectedGrade]
	);
	const isDirty = !isSameForm(form, initialForm);

	const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!profile) return;

		setErrorMessage(null);
		setSuccessMessage(null);

		const trimmedName = form.name.trim();
		if (!trimmedName) {
			setErrorMessage("名前を入力してください。");
			return;
		}

		if (!form.grade || !form.classValue) {
			setErrorMessage("学年とクラスを選択してください。");
			return;
		}

		const parsedNumber = form.number.trim() ? Number.parseInt(form.number, 10) : null;
		if (form.number.trim() && (!parsedNumber || parsedNumber <= 0)) {
			setErrorMessage("出席番号は1以上の数値で入力してください。");
			return;
		}

		setIsSaving(true);

		const payload = {
			name: trimmedName,
			grade: Number.parseInt(form.grade, 10),
			class: Number.parseInt(form.classValue, 10),
			number: parsedNumber,
		};

		const { error } = await supabase.from("users").update(payload).eq("id", profile.id);

		if (error) {
			setErrorMessage(`更新に失敗しました: ${error.message}`);
			setIsSaving(false);
			return;
		}

		const updatedProfile = {
			...profile,
			...payload,
		};
		const nextInitialForm = toInitialFormState(updatedProfile);
		setProfile(updatedProfile);
		setInitialForm(nextInitialForm);
		setForm(nextInitialForm);
		setSuccessMessage("登録情報を更新しました。");
		setIsSaving(false);
	};

	const handleReset = () => {
		setForm(initialForm);
		setErrorMessage(null);
		setSuccessMessage(null);
	};

	const handleMemoSave = async () => {
		if (!profile) return;
		setIsMemoSaving(true);
		setMemoMessage(null);

		let error: { message: string } | null = null;

		if (memoId) {
			const res = await supabase
				.from("personal_memo")
				.update({ content: memoContent })
				.eq("id", memoId);
			error = res.error;
		} else {
			const res = await supabase
				.from("personal_memo")
				.insert({ user_id: profile.id, content: memoContent })
				.select("id")
				.single();
			error = res.error;
			if (!error && res.data) {
				setMemoId((res.data as { id: string }).id);
			}
		}

		if (error) {
			setMemoMessage({ type: "error", text: `保存に失敗しました: ${error.message}` });
		} else {
			setMemoMessage({ type: "success", text: "メモを保存しました。" });
		}
		setIsMemoSaving(false);
	};

	if (isCheckingAuth) {
		return (
			<main className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
				<p className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm text-slate-700 shadow-sm">
					認証を確認中...
				</p>
			</main>
		);
	}

	return (
		<main className="min-h-screen bg-slate-50 px-6 py-8">
			<div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
				<header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
						<div>
							<h1 className="text-xl font-semibold text-slate-900">マイページ</h1>
							<p className="mt-1 text-sm text-slate-500">登録情報の確認と編集</p>
						</div>
						<div className="flex items-center gap-2">
							<Link
								href="/home"
								className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
							>
								Homeへ
							</Link>
							<Link
								href="/week"
								className="inline-flex items-center justify-center rounded-lg border border-sky-300 px-4 py-2 text-sm font-semibold text-sky-700 transition hover:bg-sky-50"
							>
								週予定へ
							</Link>
						</div>
					</div>

					<div className="mt-4 grid gap-3 sm:grid-cols-2">
						<div className="rounded-xl bg-slate-100 px-4 py-3">
							<p className="text-xs text-slate-500">ログインメール</p>
							<p className="mt-1 text-sm font-semibold text-slate-900">{email ?? "未取得"}</p>
						</div>
						<div className="rounded-xl bg-slate-100 px-4 py-3">
							<p className="text-xs text-slate-500">役職</p>
							<p className="mt-1 text-sm font-semibold text-slate-900">
								{profile ? ROLE_LABEL[profile.role] : "未設定"}
							</p>
						</div>
					</div>
				</header>

				<form
					onSubmit={handleSubmit}
					className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
				>
					<div className="grid gap-4 sm:grid-cols-2">
						<label className="block sm:col-span-2">
							<span className="mb-2 block text-sm font-medium text-slate-700">名前</span>
							<input
								type="text"
								value={form.name}
								onChange={(event) => {
									setForm((prev) => ({ ...prev, name: event.target.value }));
									setErrorMessage(null);
									setSuccessMessage(null);
								}}
								className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-sky-300"
								placeholder="山田 太郎"
								required
							/>
						</label>

						<label className="block">
							<span className="mb-2 block text-sm font-medium text-slate-700">学年</span>
							<select
								value={form.grade}
								onChange={(event) => {
									setForm((prev) => ({
										...prev,
										grade: event.target.value,
										classValue: "",
									}));
									setErrorMessage(null);
									setSuccessMessage(null);
								}}
								className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-sky-300"
								required
							>
								<option value="" disabled>
									選択
								</option>
								{GRADE_OPTIONS.map((opt) => (
									<option key={opt.value} value={opt.value}>
										{opt.label}
									</option>
								))}
							</select>
						</label>

						<label className="block">
							<span className="mb-2 block text-sm font-medium text-slate-700">クラス</span>
							<select
								value={form.classValue}
								onChange={(event) => {
									setForm((prev) => ({ ...prev, classValue: event.target.value }));
									setErrorMessage(null);
									setSuccessMessage(null);
								}}
								className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-sky-300 disabled:bg-slate-50 disabled:text-slate-400"
								required
								disabled={!selectedGrade}
							>
								<option value="" disabled>
									選択
								</option>
								{classOptions.map((opt) => (
									<option key={opt.value} value={opt.value}>
										{opt.label}
									</option>
								))}
							</select>
						</label>

						<label className="block sm:col-span-2">
							<span className="mb-2 block text-sm font-medium text-slate-700">出席番号（任意）</span>
							<input
								type="number"
								min={1}
								inputMode="numeric"
								value={form.number}
								onChange={(event) => {
									setForm((prev) => ({ ...prev, number: event.target.value }));
									setErrorMessage(null);
									setSuccessMessage(null);
								}}
								className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-slate-900 outline-none transition focus:border-sky-300"
								placeholder="例: 12"
							/>
						</label>
					</div>

					{errorMessage && (
						<p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
							{errorMessage}
						</p>
					)}
					{successMessage && (
						<p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
							{successMessage}
						</p>
					)}

					<div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-end">
						<button
							type="button"
							onClick={handleReset}
							disabled={!isDirty || isSaving}
							className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-400"
						>
							変更を取り消す
						</button>
						<button
							type="submit"
							disabled={isSaving || !isDirty}
							className="inline-flex items-center justify-center rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-sky-400"
						>
							{isSaving ? "保存中..." : "変更を保存"}
						</button>
					</div>
				</form>

				<section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h2 className="text-base font-semibold text-slate-800">個人メモ</h2>
					<p className="mt-1 text-xs text-slate-400">自分だけが閲覧・編集できるメモです。</p>
					<textarea
						value={memoContent}
						onChange={(e) => {
							setMemoContent(e.target.value);
							setMemoMessage(null);
						}}
						rows={8}
						className="mt-3 w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-300 resize-y"
						placeholder="自由に書き留めておきたいことをメモしよう…"
					/>
					{memoMessage && (
						<p
							className={`mt-2 rounded-lg border px-3 py-2 text-sm ${
								memoMessage.type === "success"
									? "border-emerald-200 bg-emerald-50 text-emerald-700"
									: "border-rose-200 bg-rose-50 text-rose-700"
							}`}
						>
							{memoMessage.text}
						</p>
					)}
					<div className="mt-3 flex justify-end">
						<button
							type="button"
							onClick={handleMemoSave}
							disabled={isMemoSaving}
							className="inline-flex items-center justify-center rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-sky-400"
						>
							{isMemoSaving ? "保存中..." : "メモを保存"}
						</button>
					</div>
				</section>
			</div>
		</main>
	);
}