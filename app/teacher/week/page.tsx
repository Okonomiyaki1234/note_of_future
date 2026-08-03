"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { hasAllowedEmailConfig, isAllowedEmail } from "@/lib/auth";
import { supabase, supabaseEnvError } from "@/lib/supabase";

const DAY_LABELS = ["月", "火", "水", "木", "金", "土", "日"];
const START_HOUR = 5;
const END_HOUR = 24;
const TOTAL_MINUTES = (END_HOUR - START_HOUR) * 60;
const HOUR_ROW_HEIGHT = 44;
const DEFAULT_PERSONAL_COLOR = "#2563eb";
const WEEK_TODO_UNTAGGED = "未分類";

type UserProfile = {
	id: string;
	name: string;
	class: number | null;
	role: "student" | "teacher";
};

type StudentSummary = {
	id: string;
	name: string;
	number: number | null;
	grade: number | null;
	class: number | null;
};

type ScheduleContentItem = {
	event_name?: string;
	start?: string;
	end?: string;
};

type PersonalScheduleRow = {
	id: string;
	day: string;
	color: string | null;
	content: ScheduleContentItem[] | null;
};

type GroupScheduleRow = {
	id: string;
	group_id: string;
	day: string;
	color: string | null;
	content: ScheduleContentItem[] | null;
};

type GroupRow = {
	id: string;
	name: string | null;
	type: string;
};

type DayTodoRow = {
	id: string;
	day: string;
	title: string;
	tag: string | null;
	is_done: boolean;
};

type DayReflectionRow = {
	id: string;
	day: string;
	text: string | null;
	is_week: boolean;
	comment: string | null;
};

type CalendarEvent = {
	id: string;
	title: string;
	dayIndex: number;
	startMinutes: number;
	endMinutes: number;
	color: string;
	source: "personal" | "group";
	subtitle?: string;
};

type PositionedCalendarEvent = CalendarEvent & {
	columnIndex: number;
	columnCount: number;
	hasOverlap: boolean;
	hasCrossSourceOverlap: boolean;
};

function formatDate(date: Date) {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, "0");
	const d = String(date.getDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

function getStartOfWeekMonday(baseDate: Date) {
	const date = new Date(baseDate);
	date.setHours(0, 0, 0, 0);
	const day = date.getDay();
	const diff = day === 0 ? -6 : 1 - day;
	date.setDate(date.getDate() + diff);
	return date;
}

function addDays(base: Date, days: number) {
	const date = new Date(base);
	date.setDate(date.getDate() + days);
	return date;
}

function toMinutes(timeText?: string) {
	if (!timeText) return null;
	const match = timeText.match(/^(\d{1,2}):(\d{2})$/);
	if (!match) return null;
	const hours = Number(match[1]);
	const minutes = Number(match[2]);
	if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
	if (hours < 0 || hours > 24 || minutes < 0 || minutes > 59) return null;
	if (hours === 24 && minutes > 0) return null;
	return hours * 60 + minutes;
}

function toViewRange(startMinutes: number, endMinutes: number) {
	const min = START_HOUR * 60;
	const max = END_HOUR * 60;
	const clampedStart = Math.max(min, Math.min(max, startMinutes));
	const clampedEnd = Math.max(min, Math.min(max, endMinutes));
	if (clampedEnd <= clampedStart) {
		return null;
	}
	return {
		topPercent: ((clampedStart - min) / TOTAL_MINUTES) * 100,
		heightPercent: ((clampedEnd - clampedStart) / TOTAL_MINUTES) * 100,
	};
}

function displayDateLabel(date: Date) {
	return new Intl.DateTimeFormat("ja-JP", {
		month: "2-digit",
		day: "2-digit",
		weekday: "short",
	}).format(date);
}

function getWeekendHeaderClass(dayIndex: number) {
	if (dayIndex === 5) return "text-sky-600";
	if (dayIndex === 6) return "text-rose-600";
	return "text-slate-500";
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

function isTimeOverlap(startA: number, endA: number, startB: number, endB: number) {
	return startA < endB && startB < endA;
}

function layoutEventsForDay(dayEvents: CalendarEvent[]): PositionedCalendarEvent[] {
	const sorted = [...dayEvents].sort((a, b) => {
		if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
		return a.endMinutes - b.endMinutes;
	});

	const positioned: Array<{
		event: CalendarEvent;
		columnIndex: number;
		columnCount: number;
	}> = [];

	let active: Array<{ idx: number; endMinutes: number; columnIndex: number }> = [];
	let clusterIndices: number[] = [];
	let clusterMaxColumn = 0;

	const flushCluster = () => {
		if (clusterIndices.length === 0) return;
		const columnCount = clusterMaxColumn + 1;
		for (const idx of clusterIndices) {
			positioned[idx].columnCount = columnCount;
		}
		clusterIndices = [];
		clusterMaxColumn = 0;
	};

	for (const event of sorted) {
		active = active.filter((item) => item.endMinutes > event.startMinutes);
		if (active.length === 0) {
			flushCluster();
		}

		const usedColumns = new Set(active.map((item) => item.columnIndex));
		let columnIndex = 0;
		while (usedColumns.has(columnIndex)) {
			columnIndex += 1;
		}

		const idx = positioned.length;
		positioned.push({
			event,
			columnIndex,
			columnCount: 1,
		});

		active.push({
			idx,
			endMinutes: event.endMinutes,
			columnIndex,
		});
		clusterIndices.push(idx);
		clusterMaxColumn = Math.max(clusterMaxColumn, columnIndex);
	}

	flushCluster();

	return positioned.map((item, i) => {
		let hasOverlap = false;
		let hasCrossSourceOverlap = false;
		for (let j = 0; j < positioned.length; j += 1) {
			if (i === j) continue;
			const other = positioned[j].event;
			if (
				isTimeOverlap(
					item.event.startMinutes,
					item.event.endMinutes,
					other.startMinutes,
					other.endMinutes
				)
			) {
				hasOverlap = true;
				if (item.event.source !== other.source) {
					hasCrossSourceOverlap = true;
				}
			}
		}

		return {
			...item.event,
			columnIndex: item.columnIndex,
			columnCount: item.columnCount,
			hasOverlap,
			hasCrossSourceOverlap,
		};
	});
}

export default function TeacherWeekViewPage() {
	const router = useRouter();
	const now = useMemo(() => new Date(), []);
	const currentWeekStart = useMemo(() => getStartOfWeekMonday(now), [now]);
	const [isCheckingAuth, setIsCheckingAuth] = useState(true);
	const [isLoading, setIsLoading] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	const [teacherProfile, setTeacherProfile] = useState<UserProfile | null>(null);
	const [students, setStudents] = useState<StudentSummary[]>([]);
	const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
	const [selectedWeekStart, setSelectedWeekStart] = useState<Date>(currentWeekStart);
	const [personalRows, setPersonalRows] = useState<PersonalScheduleRow[]>([]);
	const [groupRows, setGroupRows] = useState<GroupScheduleRow[]>([]);
	const [groupMap, setGroupMap] = useState<Map<string, GroupRow>>(new Map());
	const [dayTodosByDate, setDayTodosByDate] = useState<Record<string, DayTodoRow[]>>({});
	const [weekTodosByTag, setWeekTodosByTag] = useState<Record<string, DayTodoRow[]>>({});
	const [dayReflectionsByDate, setDayReflectionsByDate] = useState<Record<string, DayReflectionRow | null>>({});
	const [weekReflection, setWeekReflection] = useState<DayReflectionRow | null>(null);

	const selectedWeekEnd = useMemo(() => addDays(selectedWeekStart, 6), [selectedWeekStart]);
	const weekDates = useMemo(
		() => Array.from({ length: 7 }, (_, idx) => addDays(selectedWeekStart, idx)),
		[selectedWeekStart]
	);
	const weekDateTexts = useMemo(() => weekDates.map((d) => formatDate(d)), [weekDates]);
	const weekTodoTags = useMemo(() => Object.keys(weekTodosByTag).sort((a, b) => a.localeCompare(b)), [weekTodosByTag]);

	useEffect(() => {
		let isMounted = true;

		const loadTeacherAndStudents = async () => {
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
				.select("id, name, class, role")
				.eq("id", user.id)
				.maybeSingle();

			if (!isMounted) return;

			if (profileError || !profileData) {
				setErrorMessage("教員プロフィールの取得に失敗しました。");
				setIsCheckingAuth(false);
				return;
			}

			const profile = profileData as UserProfile;
			if (profile.role !== "teacher") {
				router.replace("/home");
				return;
			}

			setTeacherProfile(profile);

			if (!profile.class) {
				setStudents([]);
				setSelectedStudentId(null);
				setIsCheckingAuth(false);
				return;
			}

			const { data: studentRows, error: studentError } = await supabase
				.from("users")
				.select("id, name, number, grade, class")
				.eq("role", "student")
				.eq("class", profile.class)
				.order("number", { ascending: true })
				.order("name", { ascending: true });

			if (!isMounted) return;

			if (studentError) {
				setErrorMessage(`生徒一覧取得に失敗しました: ${studentError.message}`);
				setStudents([]);
				setSelectedStudentId(null);
				setIsCheckingAuth(false);
				return;
			}

			const list = (studentRows as StudentSummary[] | null) ?? [];
			setStudents(list);

			const studentFromQuery =
				typeof window === "undefined"
					? null
					: new URLSearchParams(window.location.search).get("student");
			const selectedInClass =
				studentFromQuery && list.some((row) => row.id === studentFromQuery)
					? studentFromQuery
					: list[0]?.id ?? null;
			setSelectedStudentId(selectedInClass);
			setIsCheckingAuth(false);
		};

		loadTeacherAndStudents();

		return () => {
			isMounted = false;
		};
	}, [router]);

	useEffect(() => {
		let isMounted = true;

		const loadStudentWeekData = async () => {
			if (isCheckingAuth || !selectedStudentId) {
				return;
			}

			setIsLoading(true);
			setErrorMessage(null);

			const weekStartText = formatDate(selectedWeekStart);
			const weekEndText = formatDate(selectedWeekEnd);

			const { data: memberships, error: membershipError } = await supabase
				.from("p_g")
				.select("group_id")
				.eq("user_id", selectedStudentId);

			if (!isMounted) return;

			if (membershipError) {
				setErrorMessage(`所属グループ取得に失敗しました: ${membershipError.message}`);
				setPersonalRows([]);
				setGroupRows([]);
				setGroupMap(new Map());
				setDayTodosByDate({});
				setWeekTodosByTag({});
				setDayReflectionsByDate({});
				setWeekReflection(null);
				setIsLoading(false);
				return;
			}

			const groupIds = (memberships ?? []).map((row: { group_id: string }) => row.group_id);

			const [
				personalResult,
				groupResult,
				groupsResult,
				todosResult,
				weekTodosResult,
				dailyReflectionsResult,
				weekReflectionResult,
			] = await Promise.all([
				supabase
					.from("personal_schedule")
					.select("id, day, color, content")
					.eq("user_id", selectedStudentId)
					.gte("day", weekStartText)
					.lte("day", weekEndText)
					.order("day", { ascending: true }),
				supabase
					.from("group_schedule")
					.select("id, group_id, day, color, content")
					.gte("day", weekStartText)
					.lte("day", weekEndText)
					.order("day", { ascending: true }),
				groupIds.length === 0
					? Promise.resolve({ data: [], error: null })
					: supabase.from("groups").select("id, name, type").in("id", groupIds),
				supabase
					.from("day_to_do")
					.select("id, day, title, tag, is_done")
					.eq("user_id", selectedStudentId)
					.eq("is_week", false)
					.gte("day", weekStartText)
					.lte("day", weekEndText)
					.order("day", { ascending: true }),
				supabase
					.from("day_to_do")
					.select("id, day, title, tag, is_done")
					.eq("user_id", selectedStudentId)
					.eq("is_week", true)
					.eq("day", weekStartText)
					.order("tag", { ascending: true }),
				supabase
					.from("day_reflection")
					.select("id, day, text, is_week, comment")
					.eq("user_id", selectedStudentId)
					.eq("is_week", false)
					.gte("day", weekStartText)
					.lte("day", weekEndText)
					.order("day", { ascending: true }),
				supabase
					.from("day_reflection")
					.select("id, day, text, is_week, comment")
					.eq("user_id", selectedStudentId)
					.eq("is_week", true)
					.eq("day", weekEndText)
					.limit(1),
			]);

			if (!isMounted) return;

			if (
				personalResult.error ||
				groupResult.error ||
				groupsResult.error ||
				todosResult.error ||
				weekTodosResult.error ||
				dailyReflectionsResult.error ||
				weekReflectionResult.error
			) {
				setErrorMessage(
					personalResult.error?.message ??
						groupResult.error?.message ??
						groupsResult.error?.message ??
						todosResult.error?.message ??
						weekTodosResult.error?.message ??
						dailyReflectionsResult.error?.message ??
						weekReflectionResult.error?.message ??
						"予定取得に失敗しました"
				);
				setPersonalRows([]);
				setGroupRows([]);
				setGroupMap(new Map());
				setDayTodosByDate({});
				setWeekTodosByTag({});
				setDayReflectionsByDate({});
				setWeekReflection(null);
				setIsLoading(false);
				return;
			}

			const personalData = (personalResult.data as PersonalScheduleRow[] | null) ?? [];
			const groupRaw = (groupResult.data as GroupScheduleRow[] | null) ?? [];
			const groupData =
				groupIds.length === 0
					? []
					: groupRaw.filter((row) => groupIds.includes(row.group_id));
			const groups = (groupsResult.data as GroupRow[] | null) ?? [];
			const todos = (todosResult.data as DayTodoRow[] | null) ?? [];
			const weekTodos = (weekTodosResult.data as DayTodoRow[] | null) ?? [];
			const dailyReflections = (dailyReflectionsResult.data as DayReflectionRow[] | null) ?? [];
			const weekReflectionRow = ((weekReflectionResult.data as DayReflectionRow[] | null) ?? [])[0] ?? null;

			const groupedTodos: Record<string, DayTodoRow[]> = {};
			const groupedWeekTodos: Record<string, DayTodoRow[]> = {};
			const groupedReflections: Record<string, DayReflectionRow | null> = {};
			for (const dateText of weekDateTexts) {
				groupedTodos[dateText] = [];
				groupedReflections[dateText] = null;
			}
			for (const todo of todos) {
				if (!groupedTodos[todo.day]) {
					groupedTodos[todo.day] = [];
				}
				groupedTodos[todo.day].push(todo);
			}
			for (const todo of weekTodos) {
				const tagKey = todo.tag?.trim() ? todo.tag.trim() : WEEK_TODO_UNTAGGED;
				if (!groupedWeekTodos[tagKey]) {
					groupedWeekTodos[tagKey] = [];
				}
				groupedWeekTodos[tagKey].push(todo);
			}
			for (const reflection of dailyReflections) {
				if (reflection.day in groupedReflections) {
					groupedReflections[reflection.day] = reflection;
				}
			}
			for (const tagKey of Object.keys(groupedWeekTodos)) {
				groupedWeekTodos[tagKey].sort((a, b) => {
					if (a.is_done !== b.is_done) {
						return Number(a.is_done) - Number(b.is_done);
					}
					return a.title.localeCompare(b.title);
				});
			}

			setPersonalRows(personalData);
			setGroupRows(groupData);
			setGroupMap(new Map(groups.map((group) => [group.id, group])));
			setDayTodosByDate(groupedTodos);
			setWeekTodosByTag(groupedWeekTodos);
			setDayReflectionsByDate(groupedReflections);
			setWeekReflection(weekReflectionRow);
			setIsLoading(false);
		};

		loadStudentWeekData();

		return () => {
			isMounted = false;
		};
	}, [isCheckingAuth, selectedStudentId, selectedWeekEnd, selectedWeekStart, weekDateTexts]);

	const selectedStudent = useMemo(
		() => students.find((student) => student.id === selectedStudentId) ?? null,
		[selectedStudentId, students]
	);

	const events = useMemo(() => {
		const nextEvents: CalendarEvent[] = [];

		for (const row of personalRows) {
			const dayIndex = weekDateTexts.indexOf(row.day);
			if (dayIndex < 0) continue;
			for (const item of row.content ?? []) {
				const startMinutes = toMinutes(item.start);
				const endMinutes = toMinutes(item.end);
				if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) continue;
				nextEvents.push({
					id: `${row.id}-p-${startMinutes}-${endMinutes}-${item.event_name ?? ""}`,
					title: item.event_name?.trim() || "個人予定",
					dayIndex,
					startMinutes,
					endMinutes,
					color: row.color || DEFAULT_PERSONAL_COLOR,
					source: "personal",
					subtitle: "個人",
				});
			}
		}

		for (const row of groupRows) {
			const dayIndex = weekDateTexts.indexOf(row.day);
			if (dayIndex < 0) continue;
			const group = groupMap.get(row.group_id);
			for (const item of row.content ?? []) {
				const startMinutes = toMinutes(item.start);
				const endMinutes = toMinutes(item.end);
				if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) continue;
				nextEvents.push({
					id: `${row.id}-g-${startMinutes}-${endMinutes}-${item.event_name ?? ""}`,
					title: item.event_name?.trim() || "グループ予定",
					dayIndex,
					startMinutes,
					endMinutes,
					color: row.color || "#16a34a",
					source: "group",
					subtitle: group?.name ? `グループ: ${group.name}` : "グループ",
				});
			}
		}

		nextEvents.sort((a, b) => {
			if (a.dayIndex !== b.dayIndex) return a.dayIndex - b.dayIndex;
			if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
			return a.endMinutes - b.endMinutes;
		});

		return nextEvents;
	}, [groupMap, groupRows, personalRows, weekDateTexts]);

	const eventColumns = useMemo(() => {
		return Array.from({ length: 7 }, (_, dayIndex) => {
			const dayEvents = events.filter((event) => event.dayIndex === dayIndex);
			return layoutEventsForDay(dayEvents);
		});
	}, [events]);

	const timeLabels = useMemo(() => {
		return Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, idx) => {
			const hour = START_HOUR + idx;
			return `${String(hour).padStart(2, "0")}:00`;
		});
	}, []);

	const handleStudentChange = (nextId: string) => {
		setSelectedStudentId(nextId);
		router.replace(`/teacher/week?student=${nextId}`);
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
		<main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6">
			<div className="mx-auto flex w-full max-w-none flex-col gap-5">
				<header className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
					<div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
						<div>
							<h1 className="text-xl font-semibold text-slate-900">教員用 週予定閲覧</h1>
							<p className="mt-1 text-sm text-slate-500">
								{displayDateLabel(selectedWeekStart)} - {displayDateLabel(selectedWeekEnd)}
							</p>
						</div>
						<div className="flex flex-wrap items-center gap-2">
							<Link
								href="/home"
								className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
							>
								Homeへ
							</Link>
							<button
								type="button"
								onClick={() => setSelectedWeekStart((prev) => addDays(prev, -7))}
								className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
							>
								前の週
							</button>
							<button
								type="button"
								onClick={() => setSelectedWeekStart((prev) => addDays(prev, 7))}
								className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
							>
								次の週
							</button>
						</div>
					</div>
					<p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
						担任クラス: {formatClass(teacherProfile?.class)} / 教員: {teacherProfile?.name ?? "未設定"}
					</p>
				</header>

				<section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
					<div className="grid gap-3 md:grid-cols-[320px_1fr] md:items-end">
						<label className="block">
							<span className="mb-1 block text-xs font-semibold text-slate-600">生徒を選択</span>
							<select
								value={selectedStudentId ?? ""}
								onChange={(e) => handleStudentChange(e.target.value)}
								disabled={students.length === 0}
								className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-400 disabled:bg-slate-100"
							>
								{students.length === 0 ? (
									<option value="">担任クラスの生徒がいません</option>
								) : (
									students.map((student) => (
										<option key={student.id} value={student.id}>
											{student.number ?? "-"}番 {student.name}
										</option>
									))
								)}
							</select>
						</label>
						<div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
							{selectedStudent
								? `${selectedStudent.name} / ${formatClass(selectedStudent.class)} / 出席番号 ${selectedStudent.number ?? "未設定"}`
								: "生徒を選択すると表示されます"}
						</div>
					</div>
				</section>

				{errorMessage && (
					<section className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
						{errorMessage}
					</section>
				)}

				{selectedStudentId && (
					<>
						<section className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm">
							<div className="flex items-center justify-between gap-3">
								<h2 className="text-base font-semibold text-slate-900">週のToDo</h2>
								<p className="text-xs text-slate-500">閲覧専用</p>
							</div>
							{weekTodoTags.length === 0 ? (
								<p className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-500">
									この週のToDoはありません。
								</p>
							) : (
								<div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
									{weekTodoTags.map((tag) => {
										const todos = weekTodosByTag[tag] ?? [];
										return (
											<section key={tag} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
												<h3 className="text-sm font-semibold text-slate-800">#{tag}</h3>
												<div className="mt-2 space-y-2">
													{todos.map((todo) => (
														<label
															key={todo.id}
															className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm"
														>
															<input type="checkbox" checked={todo.is_done} readOnly className="mt-0.5 h-4 w-4" />
															<span className={todo.is_done ? "text-slate-400 line-through" : "text-slate-700"}>
																{todo.title}
															</span>
														</label>
													))}
												</div>
											</section>
										);
									})}
								</div>
							)}
						</section>

						<section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
							<div className="w-full min-w-[860px]">
								<div className="sticky top-0 z-40 bg-white">
									<div className="grid border-b border-slate-200" style={{ gridTemplateColumns: "72px repeat(7, minmax(120px, 1fr))" }}>
										<div className="sticky left-0 z-50 bg-slate-50 px-2 py-3 text-center text-xs font-semibold text-slate-500">時刻</div>
										{weekDates.map((date, idx) => (
											<div key={idx} className="border-l border-slate-200 bg-slate-50 px-2 py-3 text-center">
												<p className={`text-xs font-semibold ${getWeekendHeaderClass(idx)}`}>{DAY_LABELS[idx]}</p>
												<p className={`mt-1 text-xs ${idx === 5 ? "text-sky-500" : idx === 6 ? "text-rose-500" : "text-slate-600"}`}>
													{displayDateLabel(date)}
												</p>
											</div>
										))}
									</div>

									<div className="grid border-b border-slate-200 bg-white" style={{ gridTemplateColumns: "72px repeat(7, minmax(120px, 1fr))" }}>
										<div className="sticky left-0 z-40 border-r border-slate-200 bg-slate-50 px-2 py-3 text-center text-xs font-semibold text-slate-500">
											ToDo
										</div>
										{weekDateTexts.map((dateText) => {
											const todos = dayTodosByDate[dateText] ?? [];
											return (
												<div key={`todo-${dateText}`} className="border-l border-slate-200 px-2 py-2">
													<div className="max-h-36 space-y-2 overflow-y-auto pr-1">
														{todos.length === 0 ? (
															<div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-400">
																ToDoなし
															</div>
														) : (
															todos.map((todo) => (
																<div key={todo.id} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 shadow-sm">
																	<div className="flex items-start gap-1.5 text-[11px] text-slate-700">
																		<input type="checkbox" checked={todo.is_done} readOnly className="mt-0.5 h-3.5 w-3.5" />
																		<span className={`${todo.is_done ? "line-through text-slate-400" : "text-slate-700"}`}>
																			{todo.title}
																			{todo.tag ? ` (${todo.tag})` : ""}
																		</span>
																	</div>
																</div>
															))
														)}
													</div>
												</div>
											);
										})}
									</div>
								</div>

								<div className="grid" style={{ gridTemplateColumns: "72px repeat(7, minmax(120px, 1fr))" }}>
									<div className="sticky left-0 z-20 relative border-r border-slate-200 bg-slate-50" style={{ height: `${(END_HOUR - START_HOUR) * HOUR_ROW_HEIGHT}px` }}>
										{timeLabels.map((label, idx) => (
											<div
												key={label}
												className={`absolute left-0 right-0 border-t border-slate-200 px-2 text-[10px] text-slate-500 ${
													idx === timeLabels.length - 1 ? "-translate-y-full" : ""
												}`}
												style={{ top: `${idx * HOUR_ROW_HEIGHT}px` }}
											>
												{label}
											</div>
										))}
									</div>

									{eventColumns.map((columnEvents, dayIdx) => (
										<div
											key={dayIdx}
											className="relative border-l border-slate-200"
											style={{ height: `${(END_HOUR - START_HOUR) * HOUR_ROW_HEIGHT}px` }}
										>
											{timeLabels.map((label, idx) => (
												<div
													key={`${dayIdx}-${label}`}
													className="pointer-events-none absolute left-0 right-0 border-t border-slate-100"
													style={{ top: `${idx * HOUR_ROW_HEIGHT}px` }}
												/>
											))}

											{columnEvents.map((event) => {
												const range = toViewRange(event.startMinutes, event.endMinutes);
												if (!range) return null;
												const horizontalPadding = 4;
												const widthPercent = 100 / event.columnCount;
												const leftPercent = widthPercent * event.columnIndex;
												return (
													<div
														key={event.id}
														className="absolute left-1 right-1 rounded-lg px-2 py-1 text-[11px] text-white shadow-sm"
														style={{
															left: `calc(${leftPercent}% + ${horizontalPadding}px)`,
															width: `calc(${widthPercent}% - ${horizontalPadding * 2}px)`,
															top: `${range.topPercent}%`,
															height: `${range.heightPercent}%`,
															minHeight: "26px",
															backgroundColor: event.color,
															border: event.hasCrossSourceOverlap ? "2px solid rgba(255,255,255,0.95)" : undefined,
															opacity: event.hasOverlap ? 0.97 : 1,
														}}
													>
														<p className="truncate font-semibold">{event.title}</p>
														<p className="truncate opacity-90">
															{event.subtitle}
															{event.hasCrossSourceOverlap ? " / 重複" : ""}
														</p>
													</div>
												);
											})}
										</div>
									))}
								</div>
							</div>
						</section>

						<section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
							<div className="flex items-center justify-between gap-3">
								<h2 className="text-base font-semibold text-slate-900">その日の反省</h2>
								<p className="text-xs text-slate-500">閲覧専用</p>
							</div>
							<div className="mt-3 grid gap-2" style={{ gridTemplateColumns: "72px repeat(7, minmax(120px, 1fr))" }}>
								<div className="rounded-lg bg-slate-50 px-2 py-2 text-center text-xs font-semibold text-slate-500">反省</div>
								{weekDates.map((date, idx) => {
									const dayText = weekDateTexts[idx];
									const reflection = dayReflectionsByDate[dayText];
									const teacherComment = reflection?.comment ?? "";
									return (
										<div key={`reflection-${dayText}`} className="rounded-lg border border-slate-200 bg-slate-50/70 p-2">
											<p className={`text-xs font-semibold ${getWeekendHeaderClass(idx)}`}>{displayDateLabel(date)}</p>
											<textarea
												value={reflection?.text ?? ""}
												readOnly
												rows={5}
												className="mt-1 w-full resize-y rounded-lg border border-slate-300 bg-slate-100 px-2 py-2 text-xs text-slate-700 outline-none"
												placeholder="その日の振り返りは未入力"
											/>
											{teacherComment && (
												<p className="mt-1 rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-700">先生コメント: {teacherComment}</p>
											)}
										</div>
									);
								})}
							</div>
						</section>

						<section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
							<div className="flex items-center justify-between gap-3">
								<div>
									<h2 className="text-base font-semibold text-slate-900">週間の反省</h2>
									<p className="mt-1 text-xs text-slate-500">保存日: この週の日曜日 ({displayDateLabel(selectedWeekEnd)})</p>
								</div>
								<p className="text-xs text-slate-500">閲覧専用</p>
							</div>
							<textarea
								value={weekReflection?.text ?? ""}
								readOnly
								rows={6}
								className="mt-3 w-full resize-y rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-sm text-slate-700 outline-none"
								placeholder="1週間の振り返りは未入力"
							/>
							{weekReflection?.comment && (
								<p className="mt-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-700">先生コメント: {weekReflection.comment}</p>
							)}
						</section>
					</>
				)}

				{isLoading && <p className="text-center text-sm text-slate-500">予定を読み込み中...</p>}
			</div>
		</main>
	);
}
