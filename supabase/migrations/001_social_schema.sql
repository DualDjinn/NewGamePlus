-- ============================================================================
-- NewGame+ (gameFlixV3) — Social, 1-on-1 Chat, Friend Profiles & Privacy Schema
-- Ejecutar completo en Supabase -> SQL Editor
-- ============================================================================

-- 1. PERFILES Y PRIVACIDAD GRANULAR
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  handle TEXT UNIQUE NOT NULL CHECK (handle ~ '^[a-z0-9_]{3,24}$'),
  friend_code TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 40),
  avatar_url TEXT,
  bio TEXT NOT NULL DEFAULT '' CHECK (char_length(bio) <= 200),
  status_mode TEXT NOT NULL DEFAULT 'online'
    CHECK (status_mode IN ('online', 'away', 'invisible')),

  -- Privacidad granular ('friends' | 'nobody')
  vis_online_status TEXT NOT NULL DEFAULT 'friends' CHECK (vis_online_status IN ('friends', 'nobody')),
  vis_current_game  TEXT NOT NULL DEFAULT 'friends' CHECK (vis_current_game  IN ('friends', 'nobody')),
  vis_library       TEXT NOT NULL DEFAULT 'friends' CHECK (vis_library       IN ('friends', 'nobody')),
  vis_recent_games  TEXT NOT NULL DEFAULT 'friends' CHECK (vis_recent_games  IN ('friends', 'nobody')),
  vis_achievements  TEXT NOT NULL DEFAULT 'friends' CHECK (vis_achievements  IN ('friends', 'nobody')),
  allow_friend_requests BOOLEAN NOT NULL DEFAULT true,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. AMISTADES Y BLOQUEOS
CREATE TABLE IF NOT EXISTS public.friendships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  addressee_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'blocked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);

CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON public.friendships (addressee_id, status);
CREATE INDEX IF NOT EXISTS idx_friendships_requester ON public.friendships (requester_id, status);

-- 3. MENSAJES 1 A 1 (texto, tarjeta de juego, y preparado para netplay_invite)
CREATE TABLE IF NOT EXISTS public.direct_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  message_type TEXT NOT NULL DEFAULT 'text'
    CHECK (message_type IN ('text', 'game_share', 'netplay_invite')),
  payload JSONB,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dm_pair_created
  ON public.direct_messages (LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id), created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dm_unread
  ON public.direct_messages (recipient_id, sender_id) WHERE read_at IS NULL;

-- 4. LIBRERÍA SINCRONIZADA (solo metadata pública, NUNCA rutas locales)
CREATE TABLE IF NOT EXISTS public.user_library_games (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  game_key TEXT NOT NULL,
  title TEXT NOT NULL,
  platform TEXT NOT NULL,
  cover_url TEXT,
  is_favorite BOOLEAN NOT NULL DEFAULT false,
  play_time_secs BIGINT NOT NULL DEFAULT 0,
  last_played_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, game_key)
);

CREATE INDEX IF NOT EXISTS idx_user_library_recent
  ON public.user_library_games (user_id, last_played_at DESC NULLS LAST);

-- 5. LOGROS SINCRONIZADOS (resumen de RetroAchievements por juego)
CREATE TABLE IF NOT EXISTS public.user_game_achievements (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ra_game_id INTEGER NOT NULL,
  game_title TEXT NOT NULL,
  console_name TEXT NOT NULL,
  icon_url TEXT,
  total INTEGER NOT NULL DEFAULT 0,
  unlocked INTEGER NOT NULL DEFAULT 0,
  unlocked_hc INTEGER NOT NULL DEFAULT 0,
  completion_pct REAL NOT NULL DEFAULT 0,
  total_points INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ra_game_id)
);

-- ============================================================================
-- FUNCIONES HELPER & TRIGGER DE ALTA DE USUARIO
-- ============================================================================

CREATE OR REPLACE FUNCTION public.generate_friend_code()
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  chars TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code TEXT;
  i INT;
BEGIN
  LOOP
    code := 'NG-';
    FOR i IN 1..4 LOOP
      code := code || substr(chars, floor(random() * length(chars) + 1)::int, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.profiles WHERE friend_code = code);
  END LOOP;
  RETURN code;
END;
$$;

CREATE OR REPLACE FUNCTION public.are_friends(user_a UUID, user_b UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.friendships
    WHERE status = 'accepted'
      AND (
        (requester_id = user_a AND addressee_id = user_b)
        OR (requester_id = user_b AND addressee_id = user_a)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_blocked(user_a UUID, user_b UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.friendships
    WHERE status = 'blocked'
      AND (
        (requester_id = user_a AND addressee_id = user_b)
        OR (requester_id = user_b AND addressee_id = user_a)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  raw_handle TEXT;
  clean_handle TEXT;
  final_handle TEXT;
  raw_name TEXT;
  suffix INT := 0;
BEGIN
  raw_handle := COALESCE(
    NEW.raw_user_meta_data->>'handle',
    split_part(COALESCE(NEW.email, 'player'), '@', 1)
  );
  clean_handle := lower(regexp_replace(raw_handle, '[^a-zA-Z0-9_]', '', 'g'));
  IF char_length(clean_handle) < 3 THEN
    clean_handle := 'player_' || substr(replace(NEW.id::text, '-', ''), 1, 6);
  END IF;
  clean_handle := substr(clean_handle, 1, 20);
  final_handle := clean_handle;

  WHILE EXISTS (SELECT 1 FROM public.profiles WHERE handle = final_handle) LOOP
    suffix := suffix + 1;
    final_handle := substr(clean_handle, 1, 18) || suffix::text;
  END LOOP;

  raw_name := COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'display_name'), ''), final_handle);

  INSERT INTO public.profiles (id, handle, friend_code, display_name)
  VALUES (NEW.id, final_handle, public.generate_friend_code(), substr(raw_name, 1, 40))
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- RPC: PERFIL DE AMIGO CON PRIVACIDAD REFORZADA EN SERVIDOR
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_friend_profile(target_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_id UUID := auth.uid();
  is_self BOOLEAN := (caller_id = target_user_id);
  is_friend BOOLEAN;
  prof public.profiles%ROWTYPE;
  can_see_library BOOLEAN;
  can_see_recent BOOLEAN;
  can_see_achievements BOOLEAN;
  lib_json JSONB;
  recent_json JSONB;
  ach_json JSONB;
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT is_self AND public.is_blocked(caller_id, target_user_id) THEN
    RAISE EXCEPTION 'Profile unavailable';
  END IF;

  is_friend := is_self OR public.are_friends(caller_id, target_user_id);

  SELECT * INTO prof FROM public.profiles WHERE id = target_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  can_see_library := is_self OR (is_friend AND prof.vis_library = 'friends');
  can_see_recent := is_self OR (is_friend AND prof.vis_recent_games = 'friends');
  can_see_achievements := is_self OR (is_friend AND prof.vis_achievements = 'friends');

  IF can_see_library THEN
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'game_key', g.game_key,
        'title', g.title,
        'platform', g.platform,
        'cover_url', g.cover_url,
        'is_favorite', g.is_favorite,
        'play_time_secs', CASE WHEN can_see_recent THEN g.play_time_secs ELSE NULL END,
        'last_played_at', CASE WHEN can_see_recent THEN g.last_played_at ELSE NULL END
      ) ORDER BY g.title ASC
    ), '[]'::jsonb)
    INTO lib_json
    FROM public.user_library_games g
    WHERE g.user_id = target_user_id;
  ELSE
    lib_json := NULL;
  END IF;

  IF can_see_recent THEN
    SELECT COALESCE(jsonb_agg(row_obj), '[]'::jsonb)
    INTO recent_json
    FROM (
      SELECT jsonb_build_object(
        'game_key', g.game_key,
        'title', g.title,
        'platform', g.platform,
        'cover_url', g.cover_url,
        'play_time_secs', g.play_time_secs,
        'last_played_at', g.last_played_at
      ) AS row_obj
      FROM public.user_library_games g
      WHERE g.user_id = target_user_id AND g.last_played_at IS NOT NULL
      ORDER BY g.last_played_at DESC
      LIMIT 12
    ) sub;
  ELSE
    recent_json := NULL;
  END IF;

  IF can_see_achievements THEN
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'ra_game_id', a.ra_game_id,
        'game_title', a.game_title,
        'console_name', a.console_name,
        'icon_url', a.icon_url,
        'total', a.total,
        'unlocked', a.unlocked,
        'unlocked_hc', a.unlocked_hc,
        'completion_pct', a.completion_pct,
        'total_points', a.total_points
      ) ORDER BY a.completion_pct DESC, a.unlocked DESC
    ), '[]'::jsonb)
    INTO ach_json
    FROM public.user_game_achievements a
    WHERE a.user_id = target_user_id;
  ELSE
    ach_json := NULL;
  END IF;

  RETURN jsonb_build_object(
    'profile', jsonb_build_object(
      'id', prof.id,
      'handle', prof.handle,
      'friend_code', prof.friend_code,
      'display_name', prof.display_name,
      'avatar_url', prof.avatar_url,
      'bio', prof.bio,
      'created_at', prof.created_at
    ),
    'is_friend', is_friend,
    'privacy', jsonb_build_object(
      'library_visible', can_see_library,
      'recent_visible', can_see_recent,
      'achievements_visible', can_see_achievements
    ),
    'library', lib_json,
    'recent_games', recent_json,
    'achievements', ach_json
  );
END;
$$;

-- ============================================================================
-- PERMISOS & ROW-LEVEL SECURITY (RLS)
-- ============================================================================

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.friendships TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.direct_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_library_games TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_game_achievements TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_friend_profile(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.are_friends(UUID, UUID) TO authenticated;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.direct_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_library_games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_game_achievements ENABLE ROW LEVEL SECURITY;

-- Profiles: cualquiera autenticado puede buscar perfiles (salvo bloqueados); solo el dueño edita
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR NOT public.is_blocked(auth.uid(), id));

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Friendships: solo participantes ven/gestionan
DROP POLICY IF EXISTS "friendships_select" ON public.friendships;
CREATE POLICY "friendships_select" ON public.friendships
  FOR SELECT TO authenticated
  USING (requester_id = auth.uid() OR addressee_id = auth.uid());

DROP POLICY IF EXISTS "friendships_insert" ON public.friendships;
CREATE POLICY "friendships_insert" ON public.friendships
  FOR INSERT TO authenticated
  WITH CHECK (
    requester_id = auth.uid()
    AND NOT public.is_blocked(requester_id, addressee_id)
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = addressee_id AND (p.allow_friend_requests = true OR status = 'blocked')
    )
  );

DROP POLICY IF EXISTS "friendships_update" ON public.friendships;
CREATE POLICY "friendships_update" ON public.friendships
  FOR UPDATE TO authenticated
  USING (requester_id = auth.uid() OR addressee_id = auth.uid())
  WITH CHECK (requester_id = auth.uid() OR addressee_id = auth.uid());

DROP POLICY IF EXISTS "friendships_delete" ON public.friendships;
CREATE POLICY "friendships_delete" ON public.friendships
  FOR DELETE TO authenticated
  USING (requester_id = auth.uid() OR addressee_id = auth.uid());

-- Direct Messages: solo entre amigos aceptados
DROP POLICY IF EXISTS "dm_select" ON public.direct_messages;
CREATE POLICY "dm_select" ON public.direct_messages
  FOR SELECT TO authenticated
  USING (sender_id = auth.uid() OR recipient_id = auth.uid());

DROP POLICY IF EXISTS "dm_insert" ON public.direct_messages;
CREATE POLICY "dm_insert" ON public.direct_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND public.are_friends(sender_id, recipient_id)
  );

DROP POLICY IF EXISTS "dm_update_read" ON public.direct_messages;
CREATE POLICY "dm_update_read" ON public.direct_messages
  FOR UPDATE TO authenticated
  USING (recipient_id = auth.uid())
  WITH CHECK (recipient_id = auth.uid());

-- User Library Games: RLS reforzado con privacidad
DROP POLICY IF EXISTS "library_select" ON public.user_library_games;
CREATE POLICY "library_select" ON public.user_library_games
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      public.are_friends(auth.uid(), user_id)
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = user_library_games.user_id AND p.vis_library = 'friends'
      )
    )
  );

DROP POLICY IF EXISTS "library_write_own" ON public.user_library_games;
CREATE POLICY "library_write_own" ON public.user_library_games
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- User Achievements: RLS reforzado con privacidad
DROP POLICY IF EXISTS "achievements_select" ON public.user_game_achievements;
CREATE POLICY "achievements_select" ON public.user_game_achievements
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      public.are_friends(auth.uid(), user_id)
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = user_game_achievements.user_id AND p.vis_achievements = 'friends'
      )
    )
  );

DROP POLICY IF EXISTS "achievements_write_own" ON public.user_game_achievements;
CREATE POLICY "achievements_write_own" ON public.user_game_achievements
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- ============================================================================
-- STORAGE BUCKETS (Avatares + Carátulas WebP comprimidas)
-- ============================================================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true), ('covers', 'covers', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "public_read_avatars_covers" ON storage.objects;
CREATE POLICY "public_read_avatars_covers" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id IN ('avatars', 'covers'));

DROP POLICY IF EXISTS "user_write_own_folder" ON storage.objects;
CREATE POLICY "user_write_own_folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('avatars', 'covers')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "user_update_own_folder" ON storage.objects;
CREATE POLICY "user_update_own_folder" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id IN ('avatars', 'covers')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "user_delete_own_folder" ON storage.objects;
CREATE POLICY "user_delete_own_folder" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id IN ('avatars', 'covers')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ============================================================================
-- REALTIME PUBLICATION
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'direct_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.direct_messages;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'friendships'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.friendships;
  END IF;
END $$;
