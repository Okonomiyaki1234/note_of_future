"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { hasAllowedEmailConfig, isAllowedEmail } from "@/lib/auth";
import { supabase, supabaseEnvError } from "@/lib/supabase";

type UserProfile = {
	name: string;
	grade: number | null;
	class: number | null;
	number: number | null;
	role: "student" | "teacher";
};

type StudentSummary = {
	id: string;
	name: string;
	number: number | null;
	grade: number | null;
	class: number | null;
};

const DEV_ROLE_SWITCH_EMAIL = "sshuku211156@shukutoku.ed.jp";

type TodoItem = {
	id: string;
	title: string;
	day: string;
	tag: string | null;
	is_week: boolean;
};

const gradeLabelMap: Record<number, string> = {
	1: "中学1年",
	2: "中学2年",
	3: "中学3年",
	4: "高校1年",
	5: "高校2年",
	6: "高校3年",
};

function formatGrade(grade: number | null | undefined) {
	if (!grade) return "未設定";
	return gradeLabelMap[grade] ?? `${grade}`;
}

function formatClass(classValue: number | null | undefined) {
	if (!classValue) return "未設定";
	if (classValue >= 101 && classValue <= 105) {
		return String.fromCharCode(64 + (classValue - 100)) + "組";
	}
	if (classValue >= 201 && classValue <= 210) {
		return `${classValue - 200}組`;
	}
	return `${classValue}`;
}

function formatDateLabel(dateValue: string) {
	const date = new Date(dateValue);
	if (Number.isNaN(date.getTime())) {
		return dateValue;
	}
	return new Intl.DateTimeFormat("ja-JP", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		weekday: "short",
	}).format(date);
}

function getLocalTodayDateString() {
	const now = new Date();
	const year = now.getFullYear();
	const month = String(now.getMonth() + 1).padStart(2, "0");
	const day = String(now.getDate()).padStart(2, "0");
	return `${year}-${month}-${day}`;
}

export default function HomePage() {
	const router = useRouter();
	const [isCheckingAuth, setIsCheckingAuth] = useState(true);
	const [email, setEmail] = useState<string | null>(null);
	const [profile, setProfile] = useState<UserProfile | null>(null);
	const [overdueTodos, setOverdueTodos] = useState<TodoItem[]>([]);
	const [todayTodos, setTodayTodos] = useState<TodoItem[]>([]);
	const [upcomingTodos, setUpcomingTodos] = useState<TodoItem[]>([]);
	const [todayDoneCount, setTodayDoneCount] = useState(0);
	const [todayTotalCount, setTodayTotalCount] = useState(0);
	const [overdueIncompleteCount, setOverdueIncompleteCount] = useState(0);
	const [isTeacher, setIsTeacher] = useState(false);
	const [homeroomStudents, setHomeroomStudents] = useState<StudentSummary[]>([]);
	const [studentLoadError, setStudentLoadError] = useState<string | null>(null);
	const [isRoleSwitching, setIsRoleSwitching] = useState(false);

	useEffect(() => {
		let isMounted = true;

		const guardRoute = async () => {
			if (supabaseEnvError) {
				router.replace("/auth/login?reason=env_missing");
				return;
			}

			const { data, error } = await supabase.auth.getUser();
			const user = data.user;

			if (!isMounted) {
				return;
			}

			if (error || !user) {
				router.replace("/auth/login");
				return;
			}

			if (!hasAllowedEmailConfig() || !isAllowedEmail(user.email)) {
				await supabase.auth.signOut();
				router.replace("/auth/login?reason=unauthorized");
				return;
			}

			const { data: userProfile, error: userProfileError } = await supabase
				.from("users")
				.select("name, grade, class, number, role")
				.eq("id", user.id)
				.maybeSingle();

			if (!isMounted) {
				return;
			}

			if (userProfileError || !userProfile) {
				router.replace("/mypage");
				return;
			}

			setEmail(user.email ?? null);
			setProfile(userProfile as UserProfile);

			if (userProfile.role === "teacher") {
				setIsTeacher(true);
				setStudentLoadError(null);
				if (userProfile.class) {
					const { data: students, error: studentsError } = await supabase
						.from("users")
						.select("id, name, number, grade, class")
						.eq("role", "student")
						.eq("class", userProfile.class)
						.order("number", { ascending: true })
						.order("name", { ascending: true });

					if (!isMounted) {
						return;
					}

					if (studentsError) {
						setStudentLoadError(`生徒一覧の取得に失敗しました: ${studentsError.message}`);
						setHomeroomStudents([]);
					} else {
						setHomeroomStudents((students as StudentSummary[] | null) ?? []);
					}
				} else {
					setHomeroomStudents([]);
				}
				setIsCheckingAuth(false);
				return;
			}

			setIsTeacher(false);
			const todayDate = getLocalTodayDateString();

			const [
				{ data: overdue },
				{ data: today },
				{ data: upcoming },
				{ count: doneTodayCount },
				{ count: totalTodayCount },
				{ count: overdueCount },
			] = await Promise.all([
				supabase
					.from("day_to_do")
					.select("id, title, day, tag, is_week")
					.eq("user_id", user.id)
					.eq("is_done", false)
					.lt("day", todayDate)
					.order("day", { ascending: true })
					.limit(50),
				supabase
					.from("day_to_do")
					.select("id, title, day, tag, is_week")
					.eq("user_id", user.id)
					.eq("is_done", false)
					.eq("day", todayDate)
					.order("day", { ascending: true }),
				supabase
					.from("day_to_do")
					.select("id, title, day, tag, is_week")
					.eq("user_id", user.id)
					.eq("is_done", false)
					.gt("day", todayDate)
					.order("day", { ascending: true })
					.limit(50),
				supabase
					.from("day_to_do")
					.select("id", { count: "exact", head: true })
					.eq("user_id", user.id)
					.eq("day", todayDate)
					.eq("is_done", true),
				supabase
					.from("day_to_do")
					.select("id", { count: "exact", head: true })
					.eq("user_id", user.id)
					.eq("day", todayDate),
				supabase
					.from("day_to_do")
					.select("id", { count: "exact", head: true })
					.eq("user_id", user.id)
					.eq("is_done", false)
					.lt("day", todayDate),
			]);

			setOverdueTodos((overdue as TodoItem[] | null) ?? []);
			setTodayTodos((today as TodoItem[] | null) ?? []);
			setUpcomingTodos((upcoming as TodoItem[] | null) ?? []);
			setTodayDoneCount(doneTodayCount ?? 0);
			setTodayTotalCount(totalTodayCount ?? 0);
			setOverdueIncompleteCount(overdueCount ?? 0);
			setIsCheckingAuth(false);
		};

		guardRoute();

		return () => {
			isMounted = false;
		};
	}, [router]);

	const handleLogout = async () => {
		await supabase.auth.signOut();
		router.replace("/auth/login");
	};

	const canUseDevRoleSwitch = (email ?? "").toLowerCase() === DEV_ROLE_SWITCH_EMAIL;

	const handleSwitchRole = async (nextRole: "student" | "teacher") => {
		if (!profile || profile.role === nextRole || !canUseDevRoleSwitch) {
			return;
		}

		setIsRoleSwitching(true);
		const { error } = await supabase
			.from("users")
			.update({ role: nextRole })
			.eq("id", (await supabase.auth.getUser()).data.user?.id ?? "");

		if (error) {
			setStudentLoadError(`モード切替に失敗しました: ${error.message}`);
			setIsRoleSwitching(false);
			return;
		}

		window.location.reload();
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
			<div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
				<header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
						<div>
							<h1 className="text-xl font-semibold text-slate-900">Home</h1>
							<p className="mt-1 text-sm text-slate-500">
								{isTeacher ? "教員ダッシュボード" : "ログインユーザー情報"}
							</p>
						</div>
						<div className="flex items-center gap-2">
							{isTeacher && (
								<Link
									href="/teacher/week"
									className="inline-flex items-center justify-center rounded-lg border border-emerald-300 px-4 py-2 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50"
								>
									教員用閲覧ページ
								</Link>
							)}
							<Link
								href="/mypage"
								className="inline-flex items-center justify-center rounded-lg border border-sky-300 px-4 py-2 text-sm font-semibold text-sky-700 transition hover:bg-sky-50"
							>
								マイページ
							</Link>
							<button
								type="button"
								onClick={handleLogout}
								className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
							>
								ログアウト
							</button>
						</div>
					</div>
					{canUseDevRoleSwitch && (
						<div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
							<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
								<div>
									<p className="text-xs font-semibold text-amber-700">開発/テスト用モード切替（削除前提）</p>
									<p className="mt-1 text-xs text-amber-700/80">
										対象メール: {DEV_ROLE_SWITCH_EMAIL} / 現在: {profile?.role === "teacher" ? "教員" : "生徒"}
									</p>
								</div>
								<div className="flex items-center gap-2">
									<button
										type="button"
										onClick={() => handleSwitchRole("student")}
										disabled={isRoleSwitching || profile?.role === "student"}
										className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
									>
										生徒モード
									</button>
									<button
										type="button"
										onClick={() => handleSwitchRole("teacher")}
										disabled={isRoleSwitching || profile?.role === "teacher"}
										className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
									>
										教員モード
									</button>
								</div>
							</div>
						</div>
					)}

					<div className={`mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 ${isTeacher ? "xl:grid-cols-4" : "xl:grid-cols-6"}`}>
						<div className="rounded-xl bg-slate-100 px-4 py-3">
							<p className="text-xs text-slate-500">ログイン中ユーザーネーム</p>
							<p className="mt-1 text-sm font-semibold text-slate-900">
								{profile?.name ?? (email ? email.split("@")[0] : "未設定")}
							</p>
						</div>
						<div className="rounded-xl bg-slate-100 px-4 py-3">
							<p className="text-xs text-slate-500">学年</p>
							<p className="mt-1 text-sm font-semibold text-slate-900">
								{formatGrade(profile?.grade)}
							</p>
						</div>
						<div className="rounded-xl bg-slate-100 px-4 py-3">
							<p className="text-xs text-slate-500">クラス</p>
							<p className="mt-1 text-sm font-semibold text-slate-900">
								{formatClass(profile?.class)}
							</p>
						</div>
						<div className="rounded-xl bg-slate-100 px-4 py-3">
							<p className="text-xs text-slate-500">出席番号</p>
							<p className="mt-1 text-sm font-semibold text-slate-900">
								{isTeacher ? "教員" : (profile?.number ?? "未設定")}
							</p>
						</div>
						{isTeacher ? (
							<div className="rounded-xl bg-emerald-50 px-4 py-3">
								<p className="text-xs text-slate-500">担任クラスの生徒数</p>
								<p className="mt-1 text-sm font-semibold text-slate-900">{homeroomStudents.length}</p>
							</div>
						) : (
							<>
								<div className="rounded-xl bg-sky-50 px-4 py-3">
									<p className="text-xs text-slate-500">今日の完了済みToDo / 今日の全ToDo</p>
									<p className="mt-1 text-sm font-semibold text-slate-900">
										{todayDoneCount} / {todayTotalCount}
									</p>
								</div>
								<div className="rounded-xl bg-rose-50 px-4 py-3">
									<p className="text-xs text-slate-500">過去の未完了ToDoの数</p>
									<p className="mt-1 text-sm font-semibold text-slate-900">{overdueIncompleteCount}</p>
								</div>
							</>
						)}
					</div>
				</header>

				{isTeacher ? (
					<>
						<section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
							<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
								<div>
									<h2 className="text-lg font-semibold text-slate-900">教員用: 週予定の閲覧</h2>
									<p className="mt-1 text-sm text-slate-600">
										担任クラスの生徒ごとに、個人予定・ToDo・反省を閲覧できます。
									</p>
								</div>
								<Link
									href="/teacher/week"
									className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700"
								>
									教員用閲覧ページへ
								</Link>
							</div>
						</section>

						<section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
							<h2 className="text-lg font-semibold text-slate-900">担任クラスの生徒</h2>
							<p className="mt-1 text-sm text-slate-500">
								登録クラス: {formatClass(profile?.class)}
							</p>
							{studentLoadError && (
								<p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
									{studentLoadError}
								</p>
							)}
							{!profile?.class ? (
								<p className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-500">
									教員プロフィールにクラスが未設定のため、生徒一覧を表示できません。
								</p>
							) : homeroomStudents.length === 0 ? (
								<p className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-500">
									このクラスに登録された生徒はいません。
								</p>
							) : (
								<div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
									{homeroomStudents.map((student) => (
										<div key={student.id} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
											<p className="text-sm font-semibold text-slate-900">{student.name}</p>
											<p className="mt-1 text-xs text-slate-600">
												{formatGrade(student.grade)} / {formatClass(student.class)} / 出席番号 {student.number ?? "未設定"}
											</p>
											<Link
												href={`/teacher/week?student=${student.id}`}
												className="mt-3 inline-flex items-center justify-center rounded-lg border border-emerald-300 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
											>
												この生徒の週予定を見る
											</Link>
										</div>
									))}
								</div>
							)}
						</section>
					</>
				) : (
					<>
						<section className="rounded-2xl border border-sky-200 bg-sky-50 p-5 shadow-sm">
							<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
								<div>
									<h2 className="text-lg font-semibold text-slate-900">メイン機能: 週予定</h2>
									<p className="mt-1 text-sm text-slate-600">
										週の予定確認・編集は週予定ページから行えます。
									</p>
								</div>
								<Link
									href="/week"
									className="inline-flex items-center justify-center rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-700"
								>
									週予定へ移動
								</Link>
							</div>
						</section>

					<section className="rounded-2xl border border-violet-200 bg-violet-50 p-5 shadow-sm">
						<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
							<div>
								<h2 className="text-lg font-semibold text-slate-900">読書記録</h2>
								<p className="mt-1 text-sm text-slate-600">
									読んだ本の記録・感想を残せます。
								</p>
							</div>
							<Link
								href="/reading"
								className="inline-flex items-center justify-center rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-violet-700"
							>
								読書記録へ移動
							</Link>
						</div>
					</section>

				<section className="grid gap-6 lg:grid-cols-2">
					<article className="rounded-2xl border border-sky-200 bg-white p-5 shadow-sm lg:col-span-2">
						<h2 className="text-lg font-semibold text-sky-700">今日が期限の未完了ToDo</h2>
						<p className="mt-1 text-sm text-slate-500">
							今日が期限の未完了ToDoを件数制限なしで表示します。
						</p>
						<div className="mt-4 space-y-2">
							{todayTodos.length === 0 ? (
								<p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-500">
									表示対象のToDoはありません。
								</p>
							) : (
								todayTodos.map((todo) => (
									<div key={todo.id} className="rounded-xl border border-sky-100 bg-sky-50/40 px-4 py-3">
										<p className="text-sm font-semibold text-slate-900">{todo.title}</p>
										<p className="mt-1 text-xs text-slate-600">
											期限: {formatDateLabel(todo.day)}
											{todo.tag ? ` / タグ: ${todo.tag}` : ""}
										</p>
									</div>
								))
							)}
						</div>
					</article>

					<article className="rounded-2xl border border-rose-200 bg-white p-5 shadow-sm">
						<h2 className="text-lg font-semibold text-rose-700">期限切れの未完了ToDo</h2>
						<p className="mt-1 text-sm text-slate-500">
							今日より過去の未完了ToDoを表示します（最大50件）。
						</p>
						<div className="mt-4 max-h-[320px] space-y-2 overflow-y-auto pr-1">
							{overdueTodos.length === 0 ? (
								<p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-500">
									表示対象のToDoはありません。
								</p>
							) : (
								overdueTodos.map((todo) => (
									<div key={todo.id} className="rounded-xl border border-rose-100 bg-rose-50/40 px-4 py-3">
										<p className="text-sm font-semibold text-slate-900">{todo.title}</p>
										<p className="mt-1 text-xs text-slate-600">
											期限: {formatDateLabel(todo.day)}
											{todo.tag ? ` / タグ: ${todo.tag}` : ""}
										</p>
									</div>
								))
							)}
						</div>
					</article>

					<article className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm">
						<h2 className="text-lg font-semibold text-amber-700">期限前の未完了ToDo</h2>
						<p className="mt-1 text-sm text-slate-500">
							今日より未来の未完了ToDoを時系列で表示します（最大50件）。
						</p>
						<div className="mt-4 max-h-[320px] space-y-2 overflow-y-auto pr-1">
							{upcomingTodos.length === 0 ? (
								<p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-500">
									表示対象のToDoはありません。
								</p>
							) : (
								upcomingTodos.map((todo) => (
									<div key={todo.id} className="rounded-xl border border-amber-100 bg-amber-50/40 px-4 py-3">
										<p className="text-sm font-semibold text-slate-900">{todo.title}</p>
										<p className="mt-1 text-xs text-slate-600">
											期限: {formatDateLabel(todo.day)}
											{todo.tag ? ` / タグ: ${todo.tag}` : ""}
										</p>
									</div>
								))
							)}
						</div>
					</article>
				</section>
					</>
				)}
			</div>
		</main>
	);
}
