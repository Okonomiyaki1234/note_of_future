-- =============================================
-- note_of_future DB Schema
-- =============================================

-- grade エンコード: 中1=1, 中2=2, 中3=3, 高1=4, 高2=5, 高3=6
-- class エンコード: 中等部 A=101, B=102, C=103, D=104, E=105
--                  高等部 1組=201, 2組=202, ..., 10組=210

-- =============================================
-- users テーブル
-- =============================================
CREATE TABLE public.users (
  id        UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name      TEXT        NOT NULL,
  number    INTEGER,                        -- 出席番号
  grade     INTEGER,                        -- 中1=1..中3=3, 高1=4..高3=6
  class     INTEGER,                        -- 中等部: A=101..E=105 / 高等部: 1組=201..10組=210
  role      TEXT        NOT NULL DEFAULT 'student' -- 'student' | 'teacher'
);

-- =============================================
-- groups テーブル
-- =============================================
CREATE TABLE public.groups (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  type       TEXT        NOT NULL,          -- '部活' | '委員会' | '学年' | 'クラス' など
  name       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =============================================
-- p_g (person-group) テーブル
-- =============================================
CREATE TABLE public.p_g (
  user_id   UUID NOT NULL REFERENCES public.users(id)  ON DELETE CASCADE,
  group_id  UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  role      TEXT,                           -- '部長' | '副部長' | 'メンバー' など
  PRIMARY KEY (user_id, group_id)
);

-- =============================================
-- personal_schedule テーブル
-- =============================================
-- content の jsonb 構造例:
-- [{"event_name": "数学", "start": "09:00", "end": "10:30"}, ...]
CREATE TABLE public.personal_schedule (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  day        DATE        NOT NULL,
  is_study   BOOLEAN     NOT NULL DEFAULT false,
  color      TEXT,
  content    JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =============================================
-- group_schedule テーブル (学年・クラス共用)
-- =============================================
CREATE TABLE public.group_schedule (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id   UUID        NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  day        DATE        NOT NULL,
  is_study   BOOLEAN     NOT NULL DEFAULT false,
  color      TEXT,
  content    JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =============================================
-- day_reflection テーブル
-- =============================================
-- is_week=true の場合は週間振り返り。day は対象週の日曜日で保存。
CREATE TABLE public.day_reflection (
  id      UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID    NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  day     DATE    NOT NULL,
  text    TEXT,
  is_week BOOLEAN NOT NULL DEFAULT false,
  comment TEXT                              -- 教員コメント
);

-- =============================================
-- day_to_do テーブル
-- =============================================
-- is_week=true の場合は週間ToDo。day は対象週の月曜日で保存。
CREATE TABLE public.day_to_do (
  id      UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID    NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  day     DATE    NOT NULL,
  title   TEXT    NOT NULL,
  tag     TEXT,
  is_done BOOLEAN NOT NULL DEFAULT false,
  is_week BOOLEAN NOT NULL DEFAULT false
);

-- =============================================
-- achievement テーブル
-- =============================================
CREATE TABLE public.achievement (
  id        UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   UUID    NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  day       DATE,
  title     TEXT    NOT NULL,
  level     TEXT,
  content   TEXT,
  is_public BOOLEAN NOT NULL DEFAULT false  -- true: 全ユーザーに公開
);

-- =============================================
-- read_record テーブル
-- =============================================
CREATE TABLE public.read_record (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title      TEXT        NOT NULL,
  author     TEXT,
  comment    TEXT,
  is_public  BOOLEAN     NOT NULL DEFAULT false,  -- true: 全ユーザーに公開
  read_at    DATE        NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =============================================
-- personal_memo テーブル
-- =============================================
CREATE TABLE public.personal_memo (
  id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  content TEXT
);

-- =============================================
-- updated_at 自動更新トリガー
-- =============================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_personal_schedule_updated_at
  BEFORE UPDATE ON public.personal_schedule
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_group_schedule_updated_at
  BEFORE UPDATE ON public.group_schedule
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =============================================
-- Row Level Security (RLS)
-- =============================================
ALTER TABLE public.users           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.groups          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p_g             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_schedule ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_schedule  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.day_reflection  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.day_to_do       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.achievement     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.read_record     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_memo   ENABLE ROW LEVEL SECURITY;

-- ヘルパー: 教員かどうか判定
CREATE OR REPLACE FUNCTION public.is_teacher()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid() AND role = 'teacher'
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- users: 本人 または 教員
CREATE POLICY "users: own or teacher" ON public.users
  USING (id = auth.uid() OR public.is_teacher());

-- personal_schedule: 本人 または 教員
CREATE POLICY "personal_schedule: own or teacher" ON public.personal_schedule
  USING (user_id = auth.uid() OR public.is_teacher());

-- day_reflection: 本人 または 教員
CREATE POLICY "day_reflection: own or teacher" ON public.day_reflection
  USING (user_id = auth.uid() OR public.is_teacher());

-- day_to_do: 本人 または 教員
CREATE POLICY "day_to_do: own or teacher" ON public.day_to_do
  USING (user_id = auth.uid() OR public.is_teacher());

-- achievement: 本人・教員は全操作可 / is_public=true なら誰でも閲覧可
CREATE POLICY "achievement: own or teacher" ON public.achievement
  USING (user_id = auth.uid() OR public.is_teacher());

CREATE POLICY "achievement: public read" ON public.achievement
  FOR SELECT USING (is_public = true);

-- read_record: 本人・教員は全操作可 / is_public=true なら誰でも閲覧可
CREATE POLICY "read_record: own or teacher" ON public.read_record
  USING (user_id = auth.uid() OR public.is_teacher());

CREATE POLICY "read_record: public read" ON public.read_record
  FOR SELECT USING (is_public = true);

-- personal_memo: 本人のみ (教員も不可)
CREATE POLICY "personal_memo: own only" ON public.personal_memo
  USING (user_id = auth.uid());

-- groups / group_schedule / p_g: グループメンバー または 教員
CREATE POLICY "groups: member or teacher" ON public.groups
  USING (
    public.is_teacher()
    OR EXISTS (
      SELECT 1 FROM public.p_g
      WHERE p_g.group_id = groups.id
        AND p_g.user_id = auth.uid()
    )
  );

CREATE POLICY "p_g: member or teacher" ON public.p_g
  USING (user_id = auth.uid() OR public.is_teacher());

CREATE POLICY "group_schedule: member or teacher" ON public.group_schedule
  USING (
    public.is_teacher()
    OR EXISTS (
      SELECT 1 FROM public.p_g
      WHERE p_g.group_id = group_schedule.group_id
        AND p_g.user_id = auth.uid()
    )
  );

-- =============================================
-- ランキング関数（SECURITY DEFINER でRLSをバイパスして集計）
-- =============================================

-- 今月の読書数ランキング（全体）
CREATE OR REPLACE FUNCTION public.ranking_monthly(p_from DATE, p_to DATE, p_user_id UUID)
RETURNS TABLE(user_id UUID, display_name TEXT, grade INT, cnt BIGINT, rank BIGINT, is_self BOOLEAN)
LANGUAGE sql SECURITY DEFINER STABLE AS $$
  WITH counts AS (
    SELECT r.user_id, u.name AS display_name, u.grade, COUNT(*) AS cnt
    FROM public.read_record r JOIN public.users u ON u.id = r.user_id
    WHERE r.is_public = true AND r.read_at >= p_from AND r.read_at <= p_to
    GROUP BY r.user_id, u.name, u.grade
  ), ranked AS (
    SELECT user_id, display_name, grade, cnt,
           RANK() OVER (ORDER BY cnt DESC) AS rank_num
    FROM counts
  )
  SELECT user_id, display_name, grade, cnt, rank_num AS rank, (user_id = p_user_id) AS is_self
  FROM ranked WHERE rank_num <= 10 OR user_id = p_user_id ORDER BY rank_num;
$$;

-- 累計読書数ランキング（全体）
CREATE OR REPLACE FUNCTION public.ranking_total(p_user_id UUID)
RETURNS TABLE(user_id UUID, display_name TEXT, grade INT, cnt BIGINT, rank BIGINT, is_self BOOLEAN)
LANGUAGE sql SECURITY DEFINER STABLE AS $$
  WITH counts AS (
    SELECT r.user_id, u.name AS display_name, u.grade, COUNT(*) AS cnt
    FROM public.read_record r JOIN public.users u ON u.id = r.user_id
    WHERE r.is_public = true
    GROUP BY r.user_id, u.name, u.grade
  ), ranked AS (
    SELECT user_id, display_name, grade, cnt,
           RANK() OVER (ORDER BY cnt DESC) AS rank_num
    FROM counts
  )
  SELECT user_id, display_name, grade, cnt, rank_num AS rank, (user_id = p_user_id) AS is_self
  FROM ranked WHERE rank_num <= 10 OR user_id = p_user_id ORDER BY rank_num;
$$;

-- 今月の読書数ランキング（学年内）
CREATE OR REPLACE FUNCTION public.ranking_monthly_grade(p_from DATE, p_to DATE, p_user_id UUID, p_grade INT)
RETURNS TABLE(user_id UUID, display_name TEXT, grade INT, cnt BIGINT, rank BIGINT, is_self BOOLEAN)
LANGUAGE sql SECURITY DEFINER STABLE AS $$
  WITH counts AS (
    SELECT r.user_id, u.name AS display_name, u.grade, COUNT(*) AS cnt
    FROM public.read_record r JOIN public.users u ON u.id = r.user_id
    WHERE r.is_public = true AND u.grade = p_grade
      AND r.read_at >= p_from AND r.read_at <= p_to
    GROUP BY r.user_id, u.name, u.grade
  ), ranked AS (
    SELECT user_id, display_name, grade, cnt,
           RANK() OVER (ORDER BY cnt DESC) AS rank_num
    FROM counts
  )
  SELECT user_id, display_name, grade, cnt, rank_num AS rank, (user_id = p_user_id) AS is_self
  FROM ranked WHERE rank_num <= 10 OR user_id = p_user_id ORDER BY rank_num;
$$;

-- 累計読書数ランキング（学年内）
CREATE OR REPLACE FUNCTION public.ranking_grade_total(p_user_id UUID, p_grade INT)
RETURNS TABLE(user_id UUID, display_name TEXT, grade INT, cnt BIGINT, rank BIGINT, is_self BOOLEAN)
LANGUAGE sql SECURITY DEFINER STABLE AS $$
  WITH counts AS (
    SELECT r.user_id, u.name AS display_name, u.grade, COUNT(*) AS cnt
    FROM public.read_record r JOIN public.users u ON u.id = r.user_id
    WHERE r.is_public = true AND u.grade = p_grade
    GROUP BY r.user_id, u.name, u.grade
  ), ranked AS (
    SELECT user_id, display_name, grade, cnt,
           RANK() OVER (ORDER BY cnt DESC) AS rank_num
    FROM counts
  )
  SELECT user_id, display_name, grade, cnt, rank_num AS rank, (user_id = p_user_id) AS is_self
  FROM ranked WHERE rank_num <= 10 OR user_id = p_user_id ORDER BY rank_num;
$$;

-- 直近の公開読書記録（全体または学年内）
CREATE OR REPLACE FUNCTION public.recent_public_records(p_grade INT DEFAULT NULL)
RETURNS TABLE(user_id UUID, display_name TEXT, grade INT, title TEXT, author TEXT, read_at DATE)
LANGUAGE sql SECURITY DEFINER STABLE AS $$
  SELECT r.user_id, u.name AS display_name, u.grade, r.title, r.author, r.read_at
  FROM public.read_record r JOIN public.users u ON u.id = r.user_id
  WHERE r.is_public = true
    AND (p_grade IS NULL OR u.grade = p_grade)
  ORDER BY r.read_at DESC, r.created_at DESC
  LIMIT 10;
$$;

