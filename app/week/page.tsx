"use client";

import { MouseEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { hasAllowedEmailConfig, isAllowedEmail } from "@/lib/auth";
import { supabase, supabaseEnvError } from "@/lib/supabase";

const DAY_LABELS = ["月", "火", "水", "木", "金", "土", "日"];
const START_HOUR = 5;
const END_HOUR = 24;
const TOTAL_MINUTES = (END_HOUR - START_HOUR) * 60;
const HOUR_ROW_HEIGHT = 44;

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

type CalendarEvent = {
	id: string;
	title: string;
	dayIndex: number;
	day: string;
	startMinutes: number;
	endMinutes: number;
	color: string;
	source: "personal" | "group";
	scheduleRowId?: string;
	itemIndex?: number;
	subtitle?: string;
};

type PositionedCalendarEvent = CalendarEvent & {
	columnIndex: number;
	columnCount: number;
	hasOverlap: boolean;
	hasCrossSourceOverlap: boolean;
};

type Mode = "view" | "edit";

type EditorState = {
	open: boolean;
	dayIndex: number;
	title: string;
	start: string;
	end: string;
	color: string;
	rowId: string | null;
	itemIndex: number | null;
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

type TodoEditorState = {
	open: boolean;
	scope: "daily" | "weekly";
	dayIndex: number;
	todoId: string | null;
	title: string;
	tag: string;
	isDone: boolean;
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

function minutesToTimeText(minutes: number) {
	const safeMinutes = Math.max(0, Math.min(24 * 60, minutes));
	const hh = String(Math.floor(safeMinutes / 60)).padStart(2, "0");
	const mm = String(safeMinutes % 60).padStart(2, "0");
	return `${hh}:${mm}`;
}

function roundToNearest30Minutes(minutes: number) {
	return Math.round(minutes / 30) * 30;
}

const DEFAULT_PERSONAL_COLOR = "#2563eb";
const WEEK_TODO_UNTAGGED = "未分類";
const INTERNAL_SCROLL_STORAGE_KEY = "week:internalScrollEnabled";

export default function WeekPage() {
	const router = useRouter();
	const now = useMemo(() => new Date(), []);
	const currentWeekStart = useMemo(() => getStartOfWeekMonday(now), [now]);
	const maxAccessibleWeekStart = useMemo(() => {
		const isSunday = now.getDay() === 0;
		return isSunday ? addDays(currentWeekStart, 7) : currentWeekStart;
	}, [currentWeekStart, now]);

	const [isCheckingAuth, setIsCheckingAuth] = useState(true);
	const [isLoadingSchedule, setIsLoadingSchedule] = useState(false);
	const [isSaving, setIsSaving] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	const [selectedWeekStart, setSelectedWeekStart] = useState<Date>(currentWeekStart);
	const [currentUserId, setCurrentUserId] = useState<string | null>(null);
	const [mode, setMode] = useState<Mode>("view");
	const [isInternalScrollEnabled, setIsInternalScrollEnabled] = useState<boolean>(() => {
		if (typeof window === "undefined") {
			return true;
		}
		return window.localStorage.getItem(INTERNAL_SCROLL_STORAGE_KEY) !== "0";
	});
	const [quickJumpDate, setQuickJumpDate] = useState(() => formatDate(now));
	const [reloadKey, setReloadKey] = useState(0);
	const [personalRows, setPersonalRows] = useState<PersonalScheduleRow[]>([]);
	const [groupRows, setGroupRows] = useState<GroupScheduleRow[]>([]);
	const [groupMap, setGroupMap] = useState<Map<string, GroupRow>>(new Map());
	const [dayTodosByDate, setDayTodosByDate] = useState<Record<string, DayTodoRow[]>>({});
	const [weekTodosByTag, setWeekTodosByTag] = useState<Record<string, DayTodoRow[]>>({});
	const [dayReflectionsByDate, setDayReflectionsByDate] = useState<Record<string, DayReflectionRow | null>>({});
	const [dailyReflectionDrafts, setDailyReflectionDrafts] = useState<Record<string, string>>({});
	const [weekReflection, setWeekReflection] = useState<DayReflectionRow | null>(null);
	const [weekReflectionDraft, setWeekReflectionDraft] = useState("");
	const [savingReflectionKeys, setSavingReflectionKeys] = useState<string[]>([]);
	const [updatingTodoIds, setUpdatingTodoIds] = useState<string[]>([]);
	const [todoEditor, setTodoEditor] = useState<TodoEditorState>({
		open: false,
		scope: "daily",
		dayIndex: 0,
		todoId: null,
		title: "",
		tag: "",
		isDone: false,
	});
	const [editor, setEditor] = useState<EditorState>({
		open: false,
		dayIndex: 0,
		title: "",
		start: "09:00",
		end: "10:00",
		color: DEFAULT_PERSONAL_COLOR,
		rowId: null,
		itemIndex: null,
	});

	const selectedWeekEnd = useMemo(() => addDays(selectedWeekStart, 6), [selectedWeekStart]);
	const canGoNext = selectedWeekStart.getTime() < maxAccessibleWeekStart.getTime();
	const calendarGridTemplateColumns = isInternalScrollEnabled
		? "72px repeat(7, minmax(120px, 1fr))"
		: "56px repeat(7, minmax(0, 1fr))";
	const weekReflectionDayText = useMemo(() => formatDate(selectedWeekEnd), [selectedWeekEnd]);

	const weekDates = useMemo(
		() => Array.from({ length: 7 }, (_, idx) => addDays(selectedWeekStart, idx)),
		[selectedWeekStart]
	);

	const weekDateTexts = useMemo(() => weekDates.map((d) => formatDate(d)), [weekDates]);
	const weekTodoTags = useMemo(() => Object.keys(weekTodosByTag).sort((a, b) => a.localeCompare(b)), [weekTodosByTag]);

	useEffect(() => {
		let isMounted = true;

		const loadWeekSchedule = async () => {
			if (supabaseEnvError) {
				router.replace("/auth/login?reason=env_missing");
				return;
			}

			setErrorMessage(null);
			setIsLoadingSchedule(true);

			const { data, error } = await supabase.auth.getUser();
			const user = data.user;

			if (!isMounted) return;

			if (error || !user) {
				router.replace("/auth/login");
				return;
			}

			setCurrentUserId(user.id);

			if (!hasAllowedEmailConfig() || !isAllowedEmail(user.email)) {
				await supabase.auth.signOut();
				router.replace("/auth/login?reason=unauthorized");
				return;
			}

			const selectedStartText = formatDate(selectedWeekStart);
			const maxStartText = formatDate(maxAccessibleWeekStart);
			if (selectedStartText > maxStartText) {
				setSelectedWeekStart(maxAccessibleWeekStart);
				setIsLoadingSchedule(false);
				setIsCheckingAuth(false);
				return;
			}

			const weekStartText = formatDate(selectedWeekStart);
			const weekEndText = formatDate(selectedWeekEnd);

			const { data: memberships, error: membershipError } = await supabase
				.from("p_g")
				.select("group_id")
				.eq("user_id", user.id);

			if (!isMounted) return;

			if (membershipError) {
				setErrorMessage(`所属グループ取得に失敗しました: ${membershipError.message}`);
				setPersonalRows([]);
				setGroupRows([]);
				setGroupMap(new Map());
				setDayTodosByDate({});
				setWeekTodosByTag({});
				setIsLoadingSchedule(false);
				setIsCheckingAuth(false);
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
					.eq("user_id", user.id)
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
					.eq("user_id", user.id)
					.eq("is_week", false)
					.gte("day", weekStartText)
					.lte("day", weekEndText)
					.order("day", { ascending: true }),
				supabase
					.from("day_to_do")
					.select("id, day, title, tag, is_done")
					.eq("user_id", user.id)
					.eq("is_week", true)
					.eq("day", weekStartText)
					.order("tag", { ascending: true }),
				supabase
					.from("day_reflection")
					.select("id, day, text, is_week, comment")
					.eq("user_id", user.id)
					.eq("is_week", false)
					.gte("day", weekStartText)
					.lte("day", weekEndText)
					.order("day", { ascending: true }),
				supabase
					.from("day_reflection")
					.select("id, day, text, is_week, comment")
					.eq("user_id", user.id)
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
				setDailyReflectionDrafts({});
				setWeekReflection(null);
				setWeekReflectionDraft("");
				setIsLoadingSchedule(false);
				setIsCheckingAuth(false);
				return;
			}

			const personalRows = (personalResult.data as PersonalScheduleRow[] | null) ?? [];
			const groupRowsRaw = (groupResult.data as GroupScheduleRow[] | null) ?? [];
			const groupRows =
				groupIds.length === 0
					? []
					: groupRowsRaw.filter((row) => groupIds.includes(row.group_id));
			const groups = (groupsResult.data as GroupRow[] | null) ?? [];
			const todos = (todosResult.data as DayTodoRow[] | null) ?? [];
			const weekTodos = (weekTodosResult.data as DayTodoRow[] | null) ?? [];
			const dailyReflections = (dailyReflectionsResult.data as DayReflectionRow[] | null) ?? [];
			const weekReflectionRow = ((weekReflectionResult.data as DayReflectionRow[] | null) ?? [])[0] ?? null;
			const groupedTodos: Record<string, DayTodoRow[]> = {};
			const groupedWeekTodos: Record<string, DayTodoRow[]> = {};
			const groupedReflections: Record<string, DayReflectionRow | null> = {};
			const reflectionDrafts: Record<string, string> = {};
			for (const dateText of weekDateTexts) {
				groupedTodos[dateText] = [];
				groupedReflections[dateText] = null;
				reflectionDrafts[dateText] = "";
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
					reflectionDrafts[reflection.day] = reflection.text ?? "";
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
			setPersonalRows(personalRows);
			setGroupRows(groupRows);
			setGroupMap(new Map(groups.map((group) => [group.id, group])));
			setDayTodosByDate(groupedTodos);
			setWeekTodosByTag(groupedWeekTodos);
			setDayReflectionsByDate(groupedReflections);
			setDailyReflectionDrafts(reflectionDrafts);
			setWeekReflection(weekReflectionRow);
			setWeekReflectionDraft(weekReflectionRow?.text ?? "");
			setIsLoadingSchedule(false);
			setIsCheckingAuth(false);
		};

		loadWeekSchedule();

		return () => {
			isMounted = false;
		};
	}, [
		currentWeekStart,
		maxAccessibleWeekStart,
		reloadKey,
		router,
		selectedWeekEnd,
		selectedWeekStart,
		weekDateTexts,
		weekDates,
	]);

	const events = useMemo(() => {
		const nextEvents: CalendarEvent[] = [];

		for (const row of personalRows) {
			const dayIndex = weekDateTexts.indexOf(row.day);
			if (dayIndex < 0) continue;

			for (const [index, item] of (row.content ?? []).entries()) {
				const startMinutes = toMinutes(item.start);
				const endMinutes = toMinutes(item.end);
				if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) continue;

				nextEvents.push({
					id: `${row.id}-p-${index}`,
					title: item.event_name?.trim() || "個人予定",
					dayIndex,
					day: row.day,
					startMinutes,
					endMinutes,
					color: row.color || DEFAULT_PERSONAL_COLOR,
					source: "personal",
					scheduleRowId: row.id,
					itemIndex: index,
					subtitle: "個人",
				});
			}
		}

		for (const row of groupRows) {
			const dayIndex = weekDateTexts.indexOf(row.day);
			if (dayIndex < 0) continue;
			const group = groupMap.get(row.group_id);

			for (const [index, item] of (row.content ?? []).entries()) {
				const startMinutes = toMinutes(item.start);
				const endMinutes = toMinutes(item.end);
				if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) continue;

				nextEvents.push({
					id: `${row.id}-g-${index}`,
					title: item.event_name?.trim() || "グループ予定",
					dayIndex,
					day: row.day,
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

	const closeEditor = () => {
		setEditor((prev) => ({ ...prev, open: false }));
	};

	const closeTodoEditor = () => {
		setTodoEditor((prev) => ({ ...prev, open: false }));
	};

	const openEditorForCreate = (dayIndex: number, startMinutes: number) => {
		closeTodoEditor();
		const normalizedStart = Math.max(0, Math.min(23 * 60 + 30, roundToNearest30Minutes(startMinutes)));
		const normalizedEnd = Math.min(24 * 60, normalizedStart + 60);
		setEditor({
			open: true,
			dayIndex,
			title: "",
			start: minutesToTimeText(normalizedStart),
			end: minutesToTimeText(normalizedEnd),
			color: DEFAULT_PERSONAL_COLOR,
			rowId: null,
			itemIndex: null,
		});
	};

	const openEditorForEdit = (event: CalendarEvent) => {
		if (event.source !== "personal") return;
		closeTodoEditor();
		setEditor({
			open: true,
			dayIndex: event.dayIndex,
			title: event.title,
			start: minutesToTimeText(event.startMinutes),
			end: minutesToTimeText(event.endMinutes),
			color: event.color || DEFAULT_PERSONAL_COLOR,
			rowId: event.scheduleRowId ?? null,
			itemIndex: event.itemIndex ?? null,
		});
	};

	const handleDayColumnClick = (dayIndex: number, e: MouseEvent<HTMLDivElement>) => {
		if (mode !== "edit") return;
		const rect = e.currentTarget.getBoundingClientRect();
		const y = e.clientY - rect.top;
		const ratio = Math.max(0, Math.min(1, y / rect.height));
		const minutes = START_HOUR * 60 + ratio * TOTAL_MINUTES;
		openEditorForCreate(dayIndex, minutes);
	};

	const openTodoEditorForCreate = (dayIndex: number) => {
		closeEditor();
		setTodoEditor({
			open: true,
			scope: "daily",
			dayIndex,
			todoId: null,
			title: "",
			tag: "",
			isDone: false,
		});
	};

	const openTodoEditorForEdit = (todo: DayTodoRow, dayIndex: number) => {
		closeEditor();
		setTodoEditor({
			open: true,
			scope: "daily",
			dayIndex,
			todoId: todo.id,
			title: todo.title,
			tag: todo.tag ?? "",
			isDone: todo.is_done,
		});
	};

	const openWeekTodoEditorForCreate = () => {
		closeEditor();
		setTodoEditor({
			open: true,
			scope: "weekly",
			dayIndex: 0,
			todoId: null,
			title: "",
			tag: "",
			isDone: false,
		});
	};

	const openWeekTodoEditorForEdit = (todo: DayTodoRow) => {
		closeEditor();
		setTodoEditor({
			open: true,
			scope: "weekly",
			dayIndex: 0,
			todoId: todo.id,
			title: todo.title,
			tag: todo.tag ?? "",
			isDone: todo.is_done,
		});
	};

	const handleTodoCellClick = (dayIndex: number, e: MouseEvent<HTMLDivElement>) => {
		if (mode !== "edit") return;
		const target = e.target as HTMLElement;
		if (target.closest("input,button,a")) {
			return;
		}
		openTodoEditorForCreate(dayIndex);
	};

	const handleSavePersonalEvent = async () => {
		if (!currentUserId) {
			setErrorMessage("ユーザー情報が取得できないため保存できません。");
			return;
		}

		const day = weekDateTexts[editor.dayIndex];
		const title = editor.title.trim();
		const startMinutes = toMinutes(editor.start);
		const endMinutes = toMinutes(editor.end);

		if (!day) {
			setErrorMessage("対象日の取得に失敗しました。");
			return;
		}
		if (!title) {
			setErrorMessage("予定名を入力してください。");
			return;
		}
		if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
			setErrorMessage("時刻の入力が正しくありません。");
			return;
		}

		const dayPersonalRows = personalRows.filter((row) => row.day === day);
		let hasPersonalConflict = false;
		for (const row of dayPersonalRows) {
			const items = row.content ?? [];
			for (const [idx, item] of items.entries()) {
				if (editor.rowId === row.id && editor.itemIndex === idx) {
					continue;
				}
				const existingStart = toMinutes(item.start);
				const existingEnd = toMinutes(item.end);
				if (existingStart === null || existingEnd === null || existingEnd <= existingStart) {
					continue;
				}
				if (isTimeOverlap(startMinutes, endMinutes, existingStart, existingEnd)) {
					hasPersonalConflict = true;
					break;
				}
			}
			if (hasPersonalConflict) break;
		}

		if (hasPersonalConflict) {
			setErrorMessage("個人予定は同じ日の中で時間重複できません。時刻を調整してください。");
			return;
		}

		setErrorMessage(null);
		setIsSaving(true);

		const eventItem: ScheduleContentItem = {
			event_name: title,
			start: editor.start,
			end: editor.end,
		};

		let resultError: { message: string } | null = null;

		if (editor.rowId && editor.itemIndex !== null) {
			const targetRow = personalRows.find((row) => row.id === editor.rowId);
			if (!targetRow) {
				setIsSaving(false);
				setErrorMessage("編集対象の予定が見つかりませんでした。");
				return;
			}

			const updatedContent = [...(targetRow.content ?? [])];
			if (editor.itemIndex < 0 || editor.itemIndex >= updatedContent.length) {
				setIsSaving(false);
				setErrorMessage("編集対象の予定が見つかりませんでした。");
				return;
			}
			updatedContent[editor.itemIndex] = eventItem;

			const { error } = await supabase
				.from("personal_schedule")
				.update({
					content: updatedContent,
					color: editor.color || targetRow.color || DEFAULT_PERSONAL_COLOR,
				})
				.eq("id", targetRow.id);
			resultError = error;
		} else {
			const existingRow = personalRows.find((row) => row.day === day);
			if (existingRow) {
				const updatedContent = [...(existingRow.content ?? []), eventItem];
				const { error } = await supabase
					.from("personal_schedule")
					.update({
						content: updatedContent,
						color: editor.color || existingRow.color || DEFAULT_PERSONAL_COLOR,
					})
					.eq("id", existingRow.id);
				resultError = error;
			} else {
				const { error } = await supabase.from("personal_schedule").insert({
					user_id: currentUserId,
					day,
					is_study: false,
					color: editor.color || DEFAULT_PERSONAL_COLOR,
					content: [eventItem],
				});
				resultError = error;
			}
		}

		setIsSaving(false);

		if (resultError) {
			setErrorMessage(`予定の保存に失敗しました: ${resultError.message}`);
			return;
		}

		closeEditor();
		setReloadKey((prev) => prev + 1);
	};

	const handleDeletePersonalEvent = async () => {
		if (!editor.rowId || editor.itemIndex === null) return;

		const targetRow = personalRows.find((row) => row.id === editor.rowId);
		if (!targetRow) {
			setErrorMessage("削除対象の予定が見つかりませんでした。");
			return;
		}

		const updatedContent = [...(targetRow.content ?? [])];
		if (editor.itemIndex < 0 || editor.itemIndex >= updatedContent.length) {
			setErrorMessage("削除対象の予定が見つかりませんでした。");
			return;
		}

		updatedContent.splice(editor.itemIndex, 1);
		setErrorMessage(null);
		setIsSaving(true);

		let resultError: { message: string } | null = null;
		if (updatedContent.length === 0) {
			const { error } = await supabase.from("personal_schedule").delete().eq("id", targetRow.id);
			resultError = error;
		} else {
			const { error } = await supabase
				.from("personal_schedule")
				.update({ content: updatedContent })
				.eq("id", targetRow.id);
			resultError = error;
		}

		setIsSaving(false);
		if (resultError) {
			setErrorMessage(`予定の削除に失敗しました: ${resultError.message}`);
			return;
		}

		closeEditor();
		setReloadKey((prev) => prev + 1);
	};

	const handleToggleTodoDone = async (todoId: string, nextDone: boolean) => {
		if (!currentUserId || updatingTodoIds.includes(todoId)) {
			return;
		}

		setErrorMessage(null);
		setUpdatingTodoIds((prev) => [...prev, todoId]);

		setDayTodosByDate((prev) => {
			const updated: Record<string, DayTodoRow[]> = {};
			for (const key of Object.keys(prev)) {
				updated[key] = prev[key].map((todo) =>
					todo.id === todoId ? { ...todo, is_done: nextDone } : todo
				);
			}
			return updated;
		});

		setWeekTodosByTag((prev) => {
			const updated: Record<string, DayTodoRow[]> = {};
			for (const key of Object.keys(prev)) {
				updated[key] = prev[key].map((todo) =>
					todo.id === todoId ? { ...todo, is_done: nextDone } : todo
				);
			}
			return updated;
		});

		const { error } = await supabase
			.from("day_to_do")
			.update({ is_done: nextDone })
			.eq("id", todoId)
			.eq("user_id", currentUserId);

		setUpdatingTodoIds((prev) => prev.filter((id) => id !== todoId));

		if (error) {
			setErrorMessage(`ToDo更新に失敗しました: ${error.message}`);
			setReloadKey((prev) => prev + 1);
		}
	};

	const handleSaveTodo = async () => {
		if (!currentUserId) {
			setErrorMessage("ユーザー情報が取得できないため保存できません。");
			return;
		}

		const day =
			todoEditor.scope === "weekly"
				? formatDate(selectedWeekStart)
				: weekDateTexts[todoEditor.dayIndex];
		const title = todoEditor.title.trim();
		const tagText = todoEditor.tag.trim();
		if (!day) {
			setErrorMessage("対象日の取得に失敗しました。");
			return;
		}
		if (!title) {
			setErrorMessage("ToDo名を入力してください。");
			return;
		}

		setErrorMessage(null);
		setIsSaving(true);

		let resultError: { message: string } | null = null;
		if (todoEditor.todoId) {
			const { error } = await supabase
				.from("day_to_do")
				.update({
					title,
					tag: tagText || null,
					is_done: todoEditor.isDone,
				})
				.eq("id", todoEditor.todoId)
				.eq("user_id", currentUserId);
			resultError = error;
		} else {
			const { error } = await supabase.from("day_to_do").insert({
				user_id: currentUserId,
				day,
				title,
				tag: tagText || null,
				is_done: false,
				is_week: todoEditor.scope === "weekly",
			});
			resultError = error;
		}

		setIsSaving(false);
		if (resultError) {
			setErrorMessage(`ToDo保存に失敗しました: ${resultError.message}`);
			return;
		}

		closeTodoEditor();
		setReloadKey((prev) => prev + 1);
	};

	const handleDeleteTodo = async () => {
		if (!currentUserId || !todoEditor.todoId) {
			return;
		}

		setErrorMessage(null);
		setIsSaving(true);
		const { error } = await supabase
			.from("day_to_do")
			.delete()
			.eq("id", todoEditor.todoId)
			.eq("user_id", currentUserId);
		setIsSaving(false);

		if (error) {
			setErrorMessage(`ToDo削除に失敗しました: ${error.message}`);
			return;
		}

		closeTodoEditor();
		setReloadKey((prev) => prev + 1);
	};

	const handleSaveDailyReflection = async (dayText: string) => {
		if (!currentUserId) {
			setErrorMessage("ユーザー情報が取得できないため保存できません。");
			return;
		}

		const savingKey = `daily:${dayText}`;
		const text = dailyReflectionDrafts[dayText] ?? "";
		const target = dayReflectionsByDate[dayText];

		setErrorMessage(null);
		setSavingReflectionKeys((prev) => [...prev, savingKey]);

		let resultError: { message: string } | null = null;
		if (target) {
			const { error } = await supabase
				.from("day_reflection")
				.update({ text: text.trim() ? text : null })
				.eq("id", target.id)
				.eq("user_id", currentUserId);
			resultError = error;
		} else {
			const { error } = await supabase.from("day_reflection").insert({
				user_id: currentUserId,
				day: dayText,
				text: text.trim() ? text : null,
				is_week: false,
			});
			resultError = error;
		}

		setSavingReflectionKeys((prev) => prev.filter((key) => key !== savingKey));

		if (resultError) {
			setErrorMessage(`その日の反省の保存に失敗しました: ${resultError.message}`);
			return;
		}

		setReloadKey((prev) => prev + 1);
	};

	const handleSaveWeekReflection = async () => {
		if (!currentUserId) {
			setErrorMessage("ユーザー情報が取得できないため保存できません。");
			return;
		}

		const savingKey = "weekly";
		const text = weekReflectionDraft;

		setErrorMessage(null);
		setSavingReflectionKeys((prev) => [...prev, savingKey]);

		let resultError: { message: string } | null = null;
		if (weekReflection) {
			const { error } = await supabase
				.from("day_reflection")
				.update({ text: text.trim() ? text : null })
				.eq("id", weekReflection.id)
				.eq("user_id", currentUserId);
			resultError = error;
		} else {
			const { error } = await supabase.from("day_reflection").insert({
				user_id: currentUserId,
				day: weekReflectionDayText,
				text: text.trim() ? text : null,
				is_week: true,
			});
			resultError = error;
		}

		setSavingReflectionKeys((prev) => prev.filter((key) => key !== savingKey));

		if (resultError) {
			setErrorMessage(`週間の反省の保存に失敗しました: ${resultError.message}`);
			return;
		}

		setReloadKey((prev) => prev + 1);
	};

	const handleToggleInternalScroll = () => {
		setIsInternalScrollEnabled((prev) => {
			const next = !prev;
			localStorage.setItem(INTERNAL_SCROLL_STORAGE_KEY, next ? "1" : "0");
			return next;
		});
	};

	const handleQuickJumpWeek = () => {
		const trimmed = quickJumpDate.trim();
		if (!trimmed) {
			setErrorMessage("移動したい日付を入力してください。");
			return;
		}

		const targetDate = new Date(`${trimmed}T00:00:00`);
		if (Number.isNaN(targetDate.getTime())) {
			setErrorMessage("日付の形式が正しくありません。");
			return;
		}

		const targetWeekStart = getStartOfWeekMonday(targetDate);
		if (targetWeekStart.getTime() > maxAccessibleWeekStart.getTime()) {
			setSelectedWeekStart(maxAccessibleWeekStart);
			setErrorMessage("閲覧可能範囲を超えるため、移動可能な最新週を表示しました。");
			return;
		}

		setErrorMessage(null);
		setSelectedWeekStart(targetWeekStart);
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
				<header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
					<div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
						<div>
							<h1 className="text-xl font-semibold text-slate-900">週予定</h1>
							<p className="mt-1 text-sm text-slate-500">
								{displayDateLabel(selectedWeekStart)} - {displayDateLabel(selectedWeekEnd)}
							</p>
						</div>
						<div className="flex items-center gap-2">
							<div className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-2 py-1.5">
								<input
									type="date"
									value={quickJumpDate}
									onChange={(e) => setQuickJumpDate(e.target.value)}
									className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-700 outline-none focus:border-slate-400"
								/>
								<button
									type="button"
									onClick={handleQuickJumpWeek}
									className="rounded border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
								>
									日付移動
								</button>
							</div>
							<button
								type="button"
								onClick={handleToggleInternalScroll}
								className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
							>
								内部スクロール: {isInternalScrollEnabled ? "あり" : "なし"}
							</button>
							<button
								type="button"
								onClick={() => {
									setMode("view");
									setEditor((prev) => ({ ...prev, open: false }));
									setTodoEditor((prev) => ({ ...prev, open: false }));
								}}
								className={`rounded-lg px-3 py-2 text-sm font-semibold ${
									mode === "view"
										? "bg-slate-900 text-white"
										: "border border-slate-300 text-slate-700 hover:bg-slate-100"
								}`}
							>
								閲覧モード
							</button>
							<button
								type="button"
								onClick={() => setMode("edit")}
								className={`rounded-lg px-3 py-2 text-sm font-semibold ${
									mode === "edit"
										? "bg-sky-600 text-white"
										: "border border-slate-300 text-slate-700 hover:bg-slate-100"
								}`}
							>
								編集モード
							</button>
							<Link
								href="/home"
								className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
							>
								Homeへ
							</Link>
							<Link
								href="/mypage"
								className="rounded-lg border border-sky-300 px-3 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50"
							>
								マイページ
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
								onClick={() => canGoNext && setSelectedWeekStart((prev) => addDays(prev, 7))}
								disabled={!canGoNext}
								className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
							>
								次の週
							</button>
						</div>
					</div>
					<p className="mt-3 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600">
						閲覧・編集可能週: 通常日は今週まで、日曜日のみ来週まで選択可能
					</p>
					{mode === "edit" && (
						<p className="mt-2 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-700">
							時間グリッドクリックで予定追加、ToDo行クリックでToDo追加に自動切替されます。既存の個人予定やToDoをクリックすると編集できます。
						</p>
					)}
					<p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
						重複予定は横並びで表示されます。個人予定とグループ予定が重なる場合は白枠で強調表示されます。
					</p>
				</header>

				{errorMessage && (
					<section className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
						{errorMessage}
					</section>
				)}

				<section className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm">
					<div className="flex items-center justify-between gap-3">
						<h2 className="text-base font-semibold text-slate-900">週のToDo</h2>
						{mode === "edit" && (
							<button
								type="button"
								onClick={openWeekTodoEditorForCreate}
								className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
							>
								+ 週ToDoを追加
							</button>
						)}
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
											{todos.map((todo) => {
												const isUpdating = updatingTodoIds.includes(todo.id);
												return (
													<label
														key={todo.id}
														onClick={(e) => {
															e.stopPropagation();
															if (mode === "edit") {
																openWeekTodoEditorForEdit(todo);
															}
														}}
														className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm"
													>
														<input
															type="checkbox"
															checked={todo.is_done}
															disabled={isUpdating}
															onClick={(e) => e.stopPropagation()}
															onChange={(e) => handleToggleTodoDone(todo.id, e.target.checked)}
															className="mt-0.5 h-4 w-4"
														/>
														<span className={todo.is_done ? "text-slate-400 line-through" : "text-slate-700"}>
															{todo.title}
														</span>
													</label>
												);
											})}
										</div>
									</section>
								);
							})}
						</div>
					)}
				</section>

				{editor.open && (
					<section className="rounded-2xl border border-sky-200 bg-white p-4 shadow-sm">
						<div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
							<div>
								<h2 className="text-base font-semibold text-slate-900">
									{editor.rowId ? "個人予定を編集" : "個人予定を追加"}
								</h2>
								<p className="mt-1 text-xs text-slate-500">
									対象日: {displayDateLabel(weekDates[editor.dayIndex])}
								</p>
							</div>
							<div className="flex items-center gap-2">
								<button
									type="button"
									onClick={closeEditor}
									className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
								>
									キャンセル
								</button>
								{editor.rowId && (
									<button
										type="button"
										onClick={handleDeletePersonalEvent}
										disabled={isSaving}
										className="rounded-lg border border-rose-300 px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
									>
										削除
									</button>
								)}
								<button
									type="button"
									onClick={handleSavePersonalEvent}
									disabled={isSaving}
									className="rounded-lg bg-sky-600 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
								>
									{isSaving ? "保存中..." : "保存"}
								</button>
							</div>
						</div>

						<div className="mt-4 grid gap-3 md:grid-cols-4">
							<label className="block">
								<span className="mb-1 block text-xs font-semibold text-slate-600">予定名</span>
								<input
									type="text"
									value={editor.title}
									onChange={(e) => setEditor((prev) => ({ ...prev, title: e.target.value }))}
									className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400"
									placeholder="予定名"
								/>
							</label>
							<label className="block">
								<span className="mb-1 block text-xs font-semibold text-slate-600">開始</span>
								<input
									type="time"
									step={1800}
									value={editor.start}
									onChange={(e) => setEditor((prev) => ({ ...prev, start: e.target.value }))}
									className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400"
								/>
							</label>
							<label className="block">
								<span className="mb-1 block text-xs font-semibold text-slate-600">終了</span>
								<input
									type="time"
									step={1800}
									value={editor.end}
									onChange={(e) => setEditor((prev) => ({ ...prev, end: e.target.value }))}
									className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400"
								/>
							</label>
							<label className="block">
								<span className="mb-1 block text-xs font-semibold text-slate-600">色</span>
								<input
									type="color"
									value={editor.color}
									onChange={(e) => setEditor((prev) => ({ ...prev, color: e.target.value }))}
									className="h-10 w-full rounded-lg border border-slate-300 bg-white px-1 py-1"
								/>
							</label>
						</div>
					</section>
				)}

				{todoEditor.open && (
					<section className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm">
						<div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
							<div>
								<h2 className="text-base font-semibold text-slate-900">
									{todoEditor.todoId
										? todoEditor.scope === "weekly"
											? "週ToDoを編集"
											: "ToDoを編集"
										: todoEditor.scope === "weekly"
											? "週ToDoを追加"
											: "ToDoを追加"}
								</h2>
								<p className="mt-1 text-xs text-slate-500">
									{todoEditor.scope === "weekly"
										? `対象週: ${displayDateLabel(selectedWeekStart)} - ${displayDateLabel(selectedWeekEnd)}`
										: `対象日: ${displayDateLabel(weekDates[todoEditor.dayIndex])}`}
								</p>
							</div>
							<div className="flex items-center gap-2">
								<button
									type="button"
									onClick={closeTodoEditor}
									className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
								>
									キャンセル
								</button>
								{todoEditor.todoId && (
									<button
										type="button"
										onClick={handleDeleteTodo}
										disabled={isSaving}
										className="rounded-lg border border-rose-300 px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
									>
										削除
									</button>
								)}
								<button
									type="button"
									onClick={handleSaveTodo}
									disabled={isSaving}
									className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
								>
									{isSaving ? "保存中..." : "保存"}
								</button>
							</div>
						</div>

						<div className="mt-4 grid gap-3 md:grid-cols-3">
							<label className="block md:col-span-2">
								<span className="mb-1 block text-xs font-semibold text-slate-600">ToDo名</span>
								<input
									type="text"
									value={todoEditor.title}
									onChange={(e) => setTodoEditor((prev) => ({ ...prev, title: e.target.value }))}
									className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-400"
									placeholder="ToDo名"
								/>
							</label>
							<label className="block">
								<span className="mb-1 block text-xs font-semibold text-slate-600">タグ</span>
								<input
									type="text"
									value={todoEditor.tag}
									onChange={(e) => setTodoEditor((prev) => ({ ...prev, tag: e.target.value }))}
									className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-400"
									placeholder="任意"
								/>
							</label>
						</div>
					</section>
				)}

				<section
					className={`${
						isInternalScrollEnabled
							? "max-h-[78vh] overflow-auto"
							: "max-h-none overflow-visible"
					} rounded-2xl border border-slate-200 bg-white shadow-sm`}
				>
					<div className={`${isInternalScrollEnabled ? "w-full min-w-[860px]" : "w-full min-w-0"}`}>
						<div className="sticky top-0 z-40 bg-white">
							<div className="grid border-b border-slate-200" style={{ gridTemplateColumns: calendarGridTemplateColumns }}>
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

							<div className="grid border-b border-slate-200 bg-white" style={{ gridTemplateColumns: calendarGridTemplateColumns }}>
								<div className="sticky left-0 z-40 border-r border-slate-200 bg-slate-50 px-2 py-3 text-center text-xs font-semibold text-slate-500">
									ToDo
								</div>
								{weekDateTexts.map((dateText, dayIdx) => {
									const todos = dayTodosByDate[dateText] ?? [];
									return (
										<div
											key={`todo-${dateText}`}
											onClick={(e) => handleTodoCellClick(dayIdx, e)}
											className={`border-l border-slate-200 px-2 py-2 ${mode === "edit" ? "cursor-copy" : ""}`}
										>
											<div
												className={`${
													isInternalScrollEnabled ? "max-h-36 overflow-y-auto" : "max-h-none overflow-visible"
												} space-y-2 pr-1`}
											>
												{todos.length === 0 ? (
													<div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-400">
														ToDoなし
													</div>
												) : (
													todos.map((todo) => {
														const isUpdating = updatingTodoIds.includes(todo.id);
														return (
															<div
																key={todo.id}
																onClick={(e) => {
																	e.stopPropagation();
																	if (mode === "edit") {
																		openTodoEditorForEdit(todo, dayIdx);
																	}
																}}
																className={`rounded-lg border border-slate-200 bg-white px-2 py-1.5 shadow-sm ${mode === "edit" ? "cursor-pointer" : ""}`}
															>
																<div className="flex items-start gap-1.5 text-[11px] text-slate-700">
																	<input
																		type="checkbox"
																		checked={todo.is_done}
																		disabled={isUpdating}
																		onClick={(e) => e.stopPropagation()}
																		onChange={(e) => handleToggleTodoDone(todo.id, e.target.checked)}
																		className="mt-0.5 h-3.5 w-3.5"
																	/>
																	<span className={`${todo.is_done ? "line-through text-slate-400" : "text-slate-700"}`}>
																		{todo.title}
																		{todo.tag ? ` (${todo.tag})` : ""}
																	</span>
																</div>
															</div>
														);
													})
												)}
												<div
													className={`rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-400 ${
														mode === "edit" ? "hover:bg-slate-100" : ""
													}`}
												>
													{mode === "edit" ? "+ ToDoを追加" : " "}
												</div>
											</div>
										</div>
									);
								})}
							</div>
						</div>

						<div className="grid" style={{ gridTemplateColumns: calendarGridTemplateColumns }}>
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
									onClick={(e) => handleDayColumnClick(dayIdx, e)}
									className={`relative border-l border-slate-200 ${mode === "edit" ? "cursor-copy" : ""}`}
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
												onClick={(e) => {
													e.stopPropagation();
													if (mode === "edit" && event.source === "personal") {
														openEditorForEdit(event);
													}
												}}
												className={`absolute left-1 right-1 rounded-lg px-2 py-1 text-[11px] text-white shadow-sm ${
													mode === "edit" && event.source === "personal" ? "cursor-pointer ring-2 ring-white/40" : ""
												}`}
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
						{mode === "view" && <p className="text-xs text-slate-500">閲覧モードでは編集できません</p>}
					</div>
					<div className="mt-3 grid gap-2" style={{ gridTemplateColumns: calendarGridTemplateColumns }}>
						<div className="rounded-lg bg-slate-50 px-2 py-2 text-center text-xs font-semibold text-slate-500">反省</div>
						{weekDates.map((date, idx) => {
							const dayText = weekDateTexts[idx];
							const savingKey = `daily:${dayText}`;
							const isSavingReflection = savingReflectionKeys.includes(savingKey);
							const teacherComment = dayReflectionsByDate[dayText]?.comment ?? "";
							return (
								<div key={`reflection-${dayText}`} className="rounded-lg border border-slate-200 bg-slate-50/70 p-2">
									<p className={`text-xs font-semibold ${getWeekendHeaderClass(idx)}`}>{displayDateLabel(date)}</p>
									<textarea
										value={dailyReflectionDrafts[dayText] ?? ""}
										onChange={(e) =>
											setDailyReflectionDrafts((prev) => ({
												...prev,
												[dayText]: e.target.value,
											}))
										}
										disabled={mode !== "edit" || isSavingReflection}
										rows={5}
										className="mt-1 w-full resize-y rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs text-slate-700 outline-none focus:border-slate-500 disabled:bg-slate-100 disabled:text-slate-500"
										placeholder="その日の振り返りを入力"
									/>
									{teacherComment && (
										<p className="mt-1 rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-700">先生コメント: {teacherComment}</p>
									)}
									<button
										type="button"
										onClick={() => handleSaveDailyReflection(dayText)}
										disabled={mode !== "edit" || isSavingReflection}
										className="mt-2 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
									>
										{isSavingReflection ? "保存中..." : "保存"}
									</button>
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
						{mode === "view" && <p className="text-xs text-slate-500">閲覧モードでは編集できません</p>}
					</div>
					<textarea
						value={weekReflectionDraft}
						onChange={(e) => setWeekReflectionDraft(e.target.value)}
						disabled={mode !== "edit" || savingReflectionKeys.includes("weekly")}
						rows={6}
						className="mt-3 w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-slate-500 disabled:bg-slate-100 disabled:text-slate-500"
						placeholder="1週間の振り返りを入力"
					/>
					{weekReflection?.comment && (
						<p className="mt-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-700">先生コメント: {weekReflection.comment}</p>
					)}
					<div className="mt-2 flex justify-end">
						<button
							type="button"
							onClick={handleSaveWeekReflection}
							disabled={mode !== "edit" || savingReflectionKeys.includes("weekly")}
							className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
						>
							{savingReflectionKeys.includes("weekly") ? "保存中..." : "週間の反省を保存"}
						</button>
					</div>
				</section>

				{isLoadingSchedule && (
					<p className="text-center text-sm text-slate-500">予定を読み込み中...</p>
				)}
			</div>
		</main>
	);
}
