"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { hasAllowedEmailConfig, isAllowedEmail } from "@/lib/auth";
import { supabase, supabaseEnvError } from "@/lib/supabase";

type ReadRecord = {
	id: string;
	title: string;
	author: string | null;
	comment: string | null;
	is_public: boolean;
	read_at: string;
	created_at: string;
};

type RecordForm = {
	title: string;
	author: string;
	comment: string;
	read_at: string;
	is_public: boolean;
};

const PAGE_SIZE = 10;

const GRADE_LABEL: Record<number, string> = {
	1: "中1", 2: "中2", 3: "中3",
	4: "高1", 5: "高2", 6: "高3",
};

const RANKING_TABS = [
	{ key: "monthly" as const, label: "今月（全体）" },
	{ key: "total" as const, label: "累計（全体）" },
	{ key: "monthly_grade" as const, label: "今月（学年内）" },
	{ key: "grade_total" as const, label: "累計（学年内）" },
];

type RankingType = "monthly" | "total" | "monthly_grade" | "grade_total";

type RankingRow = {
	user_id: string;
	display_name: string;
	grade: number | null;
	cnt: number;
	rank: number;
	is_self: boolean;
};

type RankingDisplayItem = { type: "row"; data: RankingRow } | { type: "gap" };

type RecentRecord = {
	user_id: string;
	display_name: string;
	grade: number | null;
	title: string;
	author: string | null;
	read_at: string;
};

function buildDisplayItems(rows: RankingRow[]): RankingDisplayItem[] {
	const items: RankingDisplayItem[] = [];
	let prevRank = 0;
	for (const row of rows) {
		if (prevRank > 0 && row.rank > prevRank + 1) {
			items.push({ type: "gap" });
		}
		items.push({ type: "row", data: row });
		prevRank = row.rank;
	}
	return items;
}

function getLocalTodayDateString() {
	const now = new Date();
	const year = now.getFullYear();
	const month = String(now.getMonth() + 1).padStart(2, "0");
	const day = String(now.getDate()).padStart(2, "0");
	return `${year}-${month}-${day}`;
}

function makeEmptyForm(): RecordForm {
	return { title: "", author: "", comment: "", read_at: getLocalTodayDateString(), is_public: false };
}

function formatDate(dateStr: string) {
	const d = new Date(dateStr);
	if (Number.isNaN(d.getTime())) return dateStr;
	return new Intl.DateTimeFormat("ja-JP", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(d);
}

export default function ReadingPage() {
	const router = useRouter();
	const [isCheckingAuth, setIsCheckingAuth] = useState(true);
	const [userId, setUserId] = useState<string | null>(null);

	// Records
	const [records, setRecords] = useState<ReadRecord[]>([]);
	const [totalCount, setTotalCount] = useState(0);
	const [isLoading, setIsLoading] = useState(false);
	const [refreshKey, setRefreshKey] = useState(0);

	// Applied filters (activate on search button click)
	const [searchInput, setSearchInput] = useState("");
	const [fromInput, setFromInput] = useState("");
	const [toInput, setToInput] = useState("");
	const [appliedSearch, setAppliedSearch] = useState("");
	const [appliedFrom, setAppliedFrom] = useState("");
	const [appliedTo, setAppliedTo] = useState("");

	// Pagination
	const [page, setPage] = useState(0);

	// Add form
	const [showAddForm, setShowAddForm] = useState(false);
	const [addForm, setAddForm] = useState<RecordForm>(makeEmptyForm);
	const [isAdding, setIsAdding] = useState(false);
	const [addError, setAddError] = useState<string | null>(null);

	// Edit
	const [editingId, setEditingId] = useState<string | null>(null);
	const [editForm, setEditForm] = useState<RecordForm>(makeEmptyForm);
	const [isSavingEdit, setIsSavingEdit] = useState(false);
	const [editError, setEditError] = useState<string | null>(null);

	// Delete
	const [deletingId, setDeletingId] = useState<string | null>(null);

	// Global message
	const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

	// Ranking
	const [userGrade, setUserGrade] = useState<number | null>(null);
	const [selectedRanking, setSelectedRanking] = useState<RankingType>("monthly");
	const [rankingData, setRankingData] = useState<RankingRow[]>([]);
	const [isLoadingRanking, setIsLoadingRanking] = useState(false);
	const [rankingError, setRankingError] = useState<string | null>(null);

	// Recent records
	const [recentScope, setRecentScope] = useState<"all" | "grade">("all");
	const [recentRecords, setRecentRecords] = useState<RecentRecord[]>([]);
	const [isLoadingRecent, setIsLoadingRecent] = useState(false);
	const [recentError, setRecentError] = useState<string | null>(null);

	// Auth check
	useEffect(() => {
		let isMounted = true;
		const check = async () => {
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
			setUserId(user.id);
			const { data: profileData } = await supabase
				.from("users")
				.select("grade")
				.eq("id", user.id)
				.maybeSingle();
			if (!isMounted) return;
			setUserGrade((profileData as { grade: number | null } | null)?.grade ?? null);
			setIsCheckingAuth(false);
		};
		check();
		return () => {
			isMounted = false;
		};
	}, [router]);

	// Load records
	useEffect(() => {
		if (isCheckingAuth || !userId) return;
		let cancelled = false;

		const load = async () => {
			setIsLoading(true);

			const from = page * PAGE_SIZE;
			const to = from + PAGE_SIZE - 1;

			let query = supabase
				.from("read_record")
				.select("id, title, author, comment, is_public, read_at, created_at", { count: "exact" })
				.eq("user_id", userId)
				.order("read_at", { ascending: false })
				.order("created_at", { ascending: false })
				.range(from, to);

			if (appliedSearch.trim()) {
				query = query.or(
					`title.ilike.%${appliedSearch.trim()}%,author.ilike.%${appliedSearch.trim()}%`
				);
			}
			if (appliedFrom) query = query.gte("read_at", appliedFrom);
			if (appliedTo) query = query.lte("read_at", appliedTo);

			const { data, count, error } = await query;

			if (cancelled) return;
			if (!error) {
				setRecords((data as ReadRecord[]) ?? []);
				setTotalCount(count ?? 0);
			}
			setIsLoading(false);
		};

		load();
		return () => {
			cancelled = true;
		};
	}, [isCheckingAuth, userId, page, appliedSearch, appliedFrom, appliedTo, refreshKey]);

	// Load ranking
	useEffect(() => {
		if (isCheckingAuth || !userId) return;
		let cancelled = false;

		const load = async () => {
			if ((selectedRanking === "monthly_grade" || selectedRanking === "grade_total") && !userGrade) {
				setRankingData([]);
				return;
			}
			setIsLoadingRanking(true);
			setRankingError(null);

			const now = new Date();
			const y = now.getFullYear();
			const m = now.getMonth(); // 0-indexed
			const pad = (n: number) => String(n).padStart(2, "0");
			const pFrom = `${y}-${pad(m + 1)}-01`;
			const lastDay = new Date(y, m + 1, 0).getDate();
			const pTo = `${y}-${pad(m + 1)}-${pad(lastDay)}`;

			const { data, error } =
				selectedRanking === "monthly"
					? await supabase.rpc("ranking_monthly", { p_from: pFrom, p_to: pTo, p_user_id: userId })
					: selectedRanking === "total"
					? await supabase.rpc("ranking_total", { p_user_id: userId })
					: selectedRanking === "monthly_grade"
					? await supabase.rpc("ranking_monthly_grade", { p_from: pFrom, p_to: pTo, p_user_id: userId, p_grade: userGrade! })
					: await supabase.rpc("ranking_grade_total", { p_user_id: userId, p_grade: userGrade! });

			if (cancelled) return;
			if (error) setRankingError(error.message);
			else setRankingData((data as RankingRow[]) ?? []);
			setIsLoadingRanking(false);
		};

		load();
		return () => { cancelled = true; };
	}, [isCheckingAuth, userId, userGrade, selectedRanking]);

	// Load recent public records
	useEffect(() => {
		if (isCheckingAuth || !userId) return;
		let cancelled = false;

		const load = async () => {
			if (recentScope === "grade" && !userGrade) {
				setRecentRecords([]);
				return;
			}
			setIsLoadingRecent(true);
			setRecentError(null);

			const { data, error } =
				recentScope === "grade"
					? await supabase.rpc("recent_public_records", { p_grade: userGrade! })
					: await supabase.rpc("recent_public_records", {});

			if (cancelled) return;
			if (error) setRecentError(error.message);
			else setRecentRecords((data as RecentRecord[]) ?? []);
			setIsLoadingRecent(false);
		};

		load();
		return () => { cancelled = true; };
	}, [isCheckingAuth, userId, userGrade, recentScope]);

	const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
	const reload = () => setRefreshKey((k) => k + 1);

	const handleSearch = () => {
		setAppliedSearch(searchInput);
		setAppliedFrom(fromInput);
		setAppliedTo(toInput);
		setPage(0);
	};

	const handleClearFilters = () => {
		setSearchInput("");
		setFromInput("");
		setToInput("");
		setAppliedSearch("");
		setAppliedFrom("");
		setAppliedTo("");
		setPage(0);
	};

	const handleAdd = async () => {
		if (!userId) return;
		const trimmedTitle = addForm.title.trim();
		if (!trimmedTitle) {
			setAddError("タイトルを入力してください。");
			return;
		}
		setIsAdding(true);
		setAddError(null);

		const { error } = await supabase.from("read_record").insert({
			user_id: userId,
			title: trimmedTitle,
			author: addForm.author.trim() || null,
			comment: addForm.comment.trim() || null,
			read_at: addForm.read_at || getLocalTodayDateString(),
			is_public: addForm.is_public,
		});

		if (error) {
			setAddError(`追加に失敗しました: ${error.message}`);
			setIsAdding(false);
			return;
		}

		setAddForm(makeEmptyForm());
		setShowAddForm(false);
		setPage(0);
		setMessage({ type: "success", text: "読書記録を追加しました。" });
		reload();
		setIsAdding(false);
	};

	const startEdit = (record: ReadRecord) => {
		setEditingId(record.id);
		setEditForm({
			title: record.title,
			author: record.author ?? "",
			comment: record.comment ?? "",
			read_at: record.read_at,
			is_public: record.is_public,
		});
		setEditError(null);
		setMessage(null);
	};

	const handleSaveEdit = async () => {
		if (!editingId) return;
		const trimmedTitle = editForm.title.trim();
		if (!trimmedTitle) {
			setEditError("タイトルを入力してください。");
			return;
		}
		setIsSavingEdit(true);
		setEditError(null);

		const { error } = await supabase
			.from("read_record")
			.update({
				title: trimmedTitle,
				author: editForm.author.trim() || null,
				comment: editForm.comment.trim() || null,
				read_at: editForm.read_at,
				is_public: editForm.is_public,
			})
			.eq("id", editingId);

		if (error) {
			setEditError(`更新に失敗しました: ${error.message}`);
			setIsSavingEdit(false);
			return;
		}

		setEditingId(null);
		setMessage({ type: "success", text: "読書記録を更新しました。" });
		reload();
		setIsSavingEdit(false);
	};

	const handleDelete = async (id: string) => {
		setDeletingId(id);
		setMessage(null);
		const { error } = await supabase.from("read_record").delete().eq("id", id);
		if (error) {
			setMessage({ type: "error", text: `削除に失敗しました: ${error.message}` });
		} else {
			setMessage({ type: "success", text: "読書記録を削除しました。" });
			if (records.length === 1 && page > 0) {
				setPage((p) => p - 1);
			} else {
				reload();
			}
		}
		setDeletingId(null);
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
				{/* Header */}
				<header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<div className="flex items-start justify-between gap-3">
						<div>
							<h1 className="text-xl font-semibold text-slate-900">読書記録</h1>
							<p className="mt-1 text-sm text-slate-500">全 {totalCount} 冊</p>
						</div>
						<div className="flex items-center gap-2">
							<Link
								href="/home"
								className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
							>
								Homeへ
							</Link>
							<button
								type="button"
								onClick={() => {
									setShowAddForm((v) => !v);
									setAddError(null);
								}}
								className="inline-flex items-center justify-center rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-700"
							>
								{showAddForm ? "キャンセル" : "+ 追加"}
							</button>
						</div>
					</div>
				</header>

				{/* Global message */}
				{message && (
					<p
						className={`rounded-lg border px-3 py-2 text-sm ${
							message.type === "success"
								? "border-emerald-200 bg-emerald-50 text-emerald-700"
								: "border-rose-200 bg-rose-50 text-rose-700"
						}`}
					>
						{message.text}
					</p>
				)}

				{/* Add form */}
				{showAddForm && (
					<section className="rounded-2xl border border-sky-200 bg-white p-5 shadow-sm">
						<h2 className="text-base font-semibold text-slate-800">新しい読書記録を追加</h2>
						<div className="mt-4 grid gap-4 sm:grid-cols-2">
							<label className="block sm:col-span-2">
								<span className="mb-1 block text-sm font-medium text-slate-700">
									タイトル <span className="text-rose-500">*</span>
								</span>
								<input
									type="text"
									value={addForm.title}
									onChange={(e) => setAddForm((f) => ({ ...f, title: e.target.value }))}
									className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-300"
									placeholder="本のタイトル"
								/>
							</label>
							<label className="block">
								<span className="mb-1 block text-sm font-medium text-slate-700">著者</span>
								<input
									type="text"
									value={addForm.author}
									onChange={(e) => setAddForm((f) => ({ ...f, author: e.target.value }))}
									className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-300"
									placeholder="著者名"
								/>
							</label>
							<label className="block">
								<span className="mb-1 block text-sm font-medium text-slate-700">読んだ日</span>
								<input
									type="date"
									value={addForm.read_at}
									onChange={(e) => setAddForm((f) => ({ ...f, read_at: e.target.value }))}
									className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-300"
								/>
							</label>
							<label className="block sm:col-span-2">
								<span className="mb-1 block text-sm font-medium text-slate-700">感想・メモ</span>
								<textarea
									value={addForm.comment}
									onChange={(e) => setAddForm((f) => ({ ...f, comment: e.target.value }))}
									rows={4}
									className="w-full resize-y rounded-xl border border-sky-100 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-300"
									placeholder="感想やメモを自由に書こう"
								/>
							</label>
						</div>
						{addError && (
							<p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
								{addError}
							</p>
						)}
						<div className="mt-4 flex justify-end">
							<button
								type="button"
								onClick={handleAdd}
								disabled={isAdding}
								className="inline-flex items-center justify-center rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-sky-400"
							>
								{isAdding ? "追加中..." : "追加する"}
							</button>
						</div>
					</section>
				)}

				{/* Search & Filter */}
				<section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h2 className="text-sm font-semibold text-slate-700">絞り込み・検索</h2>
					<div className="mt-3 grid gap-3 sm:grid-cols-2">
						<input
							type="text"
							value={searchInput}
							onChange={(e) => setSearchInput(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter") handleSearch();
							}}
							placeholder="タイトル・著者で検索"
							className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-900 outline-none transition focus:border-sky-300 sm:col-span-2"
						/>
						<div className="flex flex-col gap-1">
							<span className="text-xs text-slate-500">期間（開始）</span>
							<input
								type="date"
								value={fromInput}
								onChange={(e) => setFromInput(e.target.value)}
								className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-900 outline-none transition focus:border-sky-300"
							/>
						</div>
						<div className="flex flex-col gap-1">
							<span className="text-xs text-slate-500">期間（終了）</span>
							<input
								type="date"
								value={toInput}
								onChange={(e) => setToInput(e.target.value)}
								className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-900 outline-none transition focus:border-sky-300"
							/>
						</div>
					</div>
					<div className="mt-3 flex gap-2">
						<button
							type="button"
							onClick={handleSearch}
							className="inline-flex items-center justify-center rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-700"
						>
							検索
						</button>
						<button
							type="button"
							onClick={handleClearFilters}
							className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
						>
							クリア
						</button>
					</div>
				</section>

				{/* Records list */}
				<section className="flex flex-col gap-3">
					{isLoading ? (
						<p className="rounded-xl border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500">
							読み込み中...
						</p>
					) : records.length === 0 ? (
						<p className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
							読書記録がありません。
						</p>
					) : (
						records.map((record) =>
							editingId === record.id ? (
								// Edit mode
								<div
									key={record.id}
									className="rounded-2xl border border-sky-200 bg-white p-5 shadow-sm"
								>
									<h3 className="text-sm font-semibold text-slate-700">編集中</h3>
									<div className="mt-3 grid gap-4 sm:grid-cols-2">
										<label className="block sm:col-span-2">
											<span className="mb-1 block text-sm font-medium text-slate-700">
												タイトル <span className="text-rose-500">*</span>
											</span>
											<input
												type="text"
												value={editForm.title}
												onChange={(e) =>
													setEditForm((f) => ({ ...f, title: e.target.value }))
												}
												className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-300"
											/>
										</label>
										<label className="block">
											<span className="mb-1 block text-sm font-medium text-slate-700">著者</span>
											<input
												type="text"
												value={editForm.author}
												onChange={(e) =>
													setEditForm((f) => ({ ...f, author: e.target.value }))
												}
												className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-300"
											/>
										</label>
										<label className="block">
											<span className="mb-1 block text-sm font-medium text-slate-700">
												読んだ日
											</span>
											<input
												type="date"
												value={editForm.read_at}
												onChange={(e) =>
													setEditForm((f) => ({ ...f, read_at: e.target.value }))
												}
												className="w-full rounded-xl border border-sky-100 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-300"
											/>
										</label>
										<label className="block sm:col-span-2">
											<span className="mb-1 block text-sm font-medium text-slate-700">
												感想・メモ
											</span>
											<textarea
												value={editForm.comment}
												onChange={(e) =>
													setEditForm((f) => ({ ...f, comment: e.target.value }))
												}
												rows={4}
												className="w-full resize-y rounded-xl border border-sky-100 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-300"
											/>
										</label>									<label className="flex cursor-pointer items-center gap-3 sm:col-span-2">
										<input
											type="checkbox"
											checked={editForm.is_public}
											onChange={(e) =>
												setEditForm((f) => ({ ...f, is_public: e.target.checked }))
											}
											className="h-4 w-4 rounded border-slate-300 accent-sky-600"
										/>
										<span className="text-sm text-slate-700">
											公開する
										</span>
									</label>									</div>
									{editError && (
										<p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
											{editError}
										</p>
									)}
									<div className="mt-4 flex justify-end gap-2">
										<button
											type="button"
											onClick={() => setEditingId(null)}
											className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
										>
											キャンセル
										</button>
										<button
											type="button"
											onClick={handleSaveEdit}
											disabled={isSavingEdit}
											className="inline-flex items-center justify-center rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-sky-400"
										>
											{isSavingEdit ? "保存中..." : "保存"}
										</button>
									</div>
								</div>
							) : (
								// View mode
								<div
									key={record.id}
									className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
								>
									<div className="flex items-start justify-between gap-3">
										<div className="min-w-0 flex-1">
											<p className="text-base font-semibold text-slate-900">{record.title}</p>
											{record.author && (
												<p className="mt-0.5 text-sm text-slate-500">{record.author}</p>
											)}
											<p className="mt-1 text-xs text-slate-400">
												読んだ日: {formatDate(record.read_at)}
											</p>
											<span
												className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
													record.is_public
														? "bg-sky-100 text-sky-700"
														: "bg-slate-100 text-slate-500"
												}`}
											>
												{record.is_public ? "公開" : "非公開"}
											</span>
										</div>
										<div className="flex shrink-0 items-center gap-2">
											<button
												type="button"
												onClick={() => startEdit(record)}
												className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
											>
												編集
											</button>
											<button
												type="button"
												onClick={() => handleDelete(record.id)}
												disabled={deletingId === record.id}
												className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:text-rose-300"
											>
												{deletingId === record.id ? "削除中..." : "削除"}
											</button>
										</div>
									</div>
									{record.comment && (
										<p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
											{record.comment}
										</p>
									)}
								</div>
							)
						)
					)}
				</section>

				{/* Pagination */}
				{totalPages > 1 && (
					<div className="flex items-center justify-center gap-3">
						<button
							type="button"
							onClick={() => setPage((p) => Math.max(0, p - 1))}
							disabled={page === 0}
							className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-400"
						>
							前へ
						</button>
						<span className="text-sm text-slate-600">
							{page + 1} / {totalPages}
						</span>
						<button
							type="button"
							onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
							disabled={page >= totalPages - 1}
							className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-400"
						>
							次へ
						</button>
					</div>
				)}
				{/* Ranking */}
				<section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h2 className="text-base font-semibold text-slate-800">読書数ランキング</h2>
					<p className="mt-1 text-xs text-slate-400">公開設定された読書記録のみが対象です。上作10名＋自分の順位を表示。</p>
					<div className="mt-4 flex flex-wrap gap-2">
						{RANKING_TABS.map((tab) => (
							<button
								key={tab.key}
								type="button"
								onClick={() => setSelectedRanking(tab.key)}
								className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
									selectedRanking === tab.key
										? "bg-sky-600 text-white"
										: "border border-slate-300 text-slate-600 hover:bg-slate-100"
								}`}
							>
								{tab.label}
							</button>
						))}
					</div>

					{(selectedRanking === "monthly_grade" || selectedRanking === "grade_total") && !userGrade ? (
						<p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-500">
							学年が設定されていません。マイページで設定してください。
						</p>
					) : isLoadingRanking ? (
						<p className="mt-4 text-sm text-slate-500">読み込み中...</p>
					) : rankingError ? (
						<p className="mt-4 text-sm text-rose-600">エラー: {rankingError}</p>
					) : rankingData.length === 0 ? (
						<p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-500">
							まだランキングデータがありません。
						</p>
					) : (
						<div className="mt-4 overflow-x-auto">
							<table className="w-full text-sm">
								<thead>
									<tr className="border-b border-slate-200 text-left text-xs text-slate-500">
										<th className="pb-2 pr-4 font-medium">順位</th>
										<th className="pb-2 pr-4 font-medium">名前</th>
										<th className="pb-2 pr-4 font-medium">学年</th>
										<th className="pb-2 text-right font-medium">冊数</th>
									</tr>
								</thead>
								<tbody>
									{buildDisplayItems(rankingData).map((item, i) =>
										item.type === "gap" ? (
											<tr key={`gap-${i}`}>
												<td colSpan={4} className="py-1 text-center text-xs text-slate-400">
													…
												</td>
											</tr>
										) : (
											<tr
												key={item.data.user_id}
												className={`border-b border-slate-100 ${
													item.data.is_self ? "bg-sky-50 font-semibold" : ""
												}`}
											>
												<td className="py-2 pr-4 text-slate-600">{item.data.rank}位</td>
												<td className="py-2 pr-4 text-slate-900">
													{item.data.display_name}
													{item.data.is_self && (
														<span className="ml-1.5 text-xs font-normal text-sky-500">（自分）</span>
													)}
												</td>
												<td className="py-2 pr-4 text-slate-600">
													{item.data.grade ? (GRADE_LABEL[item.data.grade] ?? "-") : "-"}
												</td>
												<td className="py-2 text-right text-slate-900">{item.data.cnt}冊</td>
											</tr>
										)
									)}
									{!rankingData.some((r) => r.is_self) && (
										<tr>
											<td colSpan={4} className="pt-3 text-center text-xs text-slate-400">
												あなたの公開記録はまだランクインしていません
											</td>
										</tr>
									)}
								</tbody>
							</table>
						</div>
					)}
				</section>

				{/* Recent public records */}
				<section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<h2 className="text-base font-semibold text-slate-800">直近の読書記録</h2>
					<p className="mt-1 text-xs text-slate-400">公開設定された記録から直近の10冊。</p>
					<div className="mt-4 flex gap-2">
						<button
							type="button"
							onClick={() => setRecentScope("all")}
							className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
								recentScope === "all"
									? "bg-sky-600 text-white"
									: "border border-slate-300 text-slate-600 hover:bg-slate-100"
							}`}
						>
							全体
						</button>
						<button
							type="button"
							onClick={() => setRecentScope("grade")}
							className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
								recentScope === "grade"
									? "bg-sky-600 text-white"
									: "border border-slate-300 text-slate-600 hover:bg-slate-100"
							}`}
						>
							学年内
						</button>
					</div>

					{recentScope === "grade" && !userGrade ? (
						<p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-500">
							学年が設定されていません。マイページで設定してください。
						</p>
					) : isLoadingRecent ? (
						<p className="mt-4 text-sm text-slate-500">読み込み中...</p>
					) : recentError ? (
						<p className="mt-4 text-sm text-rose-600">エラー: {recentError}</p>
					) : recentRecords.length === 0 ? (
						<p className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-500">
							公開された読書記録がまだありません。
						</p>
					) : (
						<div className="mt-4 flex flex-col gap-3">
							{recentRecords.map((rec, i) => (
								<div
									key={`${rec.user_id}-${rec.read_at}-${i}`}
									className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3"
								>
									<div className="min-w-0 flex-1">
										<p className="text-sm font-semibold text-slate-900">{rec.title}</p>
										{rec.author && (
											<p className="mt-0.5 text-xs text-slate-500">{rec.author}</p>
										)}
									</div>
									<div className="shrink-0 text-right">
										<p className="text-xs font-medium text-slate-700">
											{rec.display_name}
											{rec.grade && (
												<span className="ml-1 text-slate-400">({GRADE_LABEL[rec.grade] ?? rec.grade})</span>
											)}
										</p>
										<p className="mt-0.5 text-xs text-slate-400">{formatDate(rec.read_at)}</p>
									</div>
								</div>
							))}
						</div>
					)}
				</section>
			</div>
		</main>
	);
}
