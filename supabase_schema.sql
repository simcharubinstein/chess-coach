-- Rubinstein Chess Coach - Supabase PostgreSQL Schema & RLS Policies
-- Run this script once in your Supabase Dashboard -> SQL Editor.

create extension if not exists pgcrypto;

-- 1. User profiles (extends auth.users)
create table if not exists public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    email text not null default '',
    display_name text not null default '',
    plan_tier text not null default 'Free' check (plan_tier in ('Free', 'Pro', 'Club')),
    role text not null default 'player' check (role in ('player', 'student', 'coach', 'admin')),
    club_id uuid null,
    chesscom_username text not null default '',
    lichess_username text not null default '',
    created_at timestamptz not null default now()
);

-- 2. Clubs (B2B coaches & schools)
create table if not exists public.clubs (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    coach_user_id uuid not null references public.profiles(id) on delete cascade,
    access_code text not null unique,
    max_students integer not null default 30,
    plan_tier text not null default 'Club',
    created_at timestamptz not null default now()
);

alter table public.profiles
    drop constraint if exists profiles_club_id_fkey;
alter table public.profiles
    add constraint profiles_club_id_fkey
    foreign key (club_id) references public.clubs(id) on delete set null;

-- 3. Saved games per user
create table if not exists public.saved_games (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    title text not null,
    pgn text not null,
    fen text not null,
    source text not null default 'manual',
    external_id text not null default '',
    created_at timestamptz not null default now()
);
create index if not exists idx_saved_games_user on public.saved_games(user_id, created_at desc);

-- 4. Mistakes bank (interactive puzzles + spaced repetition)
create table if not exists public.mistakes_bank (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    title text not null,
    fen text not null,
    fen_before text not null,
    fen_after text not null default '',
    pgn text not null default '',
    mistake_uci text not null default '',
    best_uci text not null default '',
    best_san text not null default '',
    drop_cp integer not null default 0,
    motif text not null default 'טעות טקטית',
    attempts integer not null default 0,
    solved_count integer not null default 0,
    mastered boolean not null default false,
    next_review_date date not null default current_date,
    last_practiced_at timestamptz null,
    created_at timestamptz not null default now()
);
create index if not exists idx_mistakes_bank_user on public.mistakes_bank(user_id, next_review_date, created_at desc);

-- 5. Daily usage tracking
create table if not exists public.daily_usage (
    user_id uuid not null references public.profiles(id) on delete cascade,
    usage_date date not null,
    count integer not null default 0,
    primary key (user_id, usage_date)
);

-- 6. Puzzle events (weekly analytics for Coach B2B Dashboard)
create table if not exists public.puzzle_events (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    club_id uuid null references public.clubs(id) on delete set null,
    mistake_id uuid null references public.mistakes_bank(id) on delete set null,
    motif text not null default '',
    solved boolean not null default false,
    created_at timestamptz not null default now()
);
create index if not exists idx_puzzle_events_club on public.puzzle_events(club_id, created_at desc);
create index if not exists idx_puzzle_events_user on public.puzzle_events(user_id, created_at desc);

-- 7. Activation / promo codes
create table if not exists public.activation_codes (
    code text primary key,
    plan_tier text not null default 'Pro' check (plan_tier in ('Pro', 'Club')),
    max_uses integer not null default 1,
    uses integer not null default 0,
    active boolean not null default true,
    created_at timestamptz not null default now()
);

-- Enable Row Level Security
alter table public.profiles enable row level security;
alter table public.clubs enable row level security;
alter table public.saved_games enable row level security;
alter table public.mistakes_bank enable row level security;
alter table public.daily_usage enable row level security;
alter table public.puzzle_events enable row level security;
alter table public.activation_codes enable row level security;

-- Auto-create profile on Supabase signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    insert into public.profiles (id, email, display_name)
    values (
        new.id,
        coalesce(new.email, ''),
        coalesce(new.raw_user_meta_data->>'display_name', split_part(coalesce(new.email, ''), '@', 1))
    )
    on conflict (id) do nothing;
    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute procedure public.handle_new_user();

-- RLS Policies: user owns their own rows; coaches can inspect their club's students
create policy "profiles_select_own_or_coach" on public.profiles
    for select using (
        auth.uid() = id
        or club_id in (select id from public.clubs where coach_user_id = auth.uid())
    );

create policy "profiles_update_own" on public.profiles
    for update using (auth.uid() = id)
    with check (auth.uid() = id);

create policy "clubs_select_member_or_coach" on public.clubs
    for select using (
        coach_user_id = auth.uid()
        or id in (select club_id from public.profiles where id = auth.uid())
    );

create policy "clubs_insert_coach" on public.clubs
    for insert with check (coach_user_id = auth.uid());

create policy "saved_games_own" on public.saved_games
    for all using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "saved_games_coach_read" on public.saved_games
    for select using (
        user_id in (
            select p.id from public.profiles p
            join public.clubs c on p.club_id = c.id
            where c.coach_user_id = auth.uid()
        )
    );

create policy "mistakes_bank_own" on public.mistakes_bank
    for all using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "mistakes_bank_coach_read_insert" on public.mistakes_bank
    for select using (
        user_id in (
            select p.id from public.profiles p
            join public.clubs c on p.club_id = c.id
            where c.coach_user_id = auth.uid()
        )
    );

create policy "mistakes_bank_coach_insert" on public.mistakes_bank
    for insert with check (
        user_id in (
            select p.id from public.profiles p
            join public.clubs c on p.club_id = c.id
            where c.coach_user_id = auth.uid()
        )
    );

create policy "daily_usage_own" on public.daily_usage
    for all using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "puzzle_events_own" on public.puzzle_events
    for all using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "puzzle_events_coach_read" on public.puzzle_events
    for select using (
        club_id in (select id from public.clubs where coach_user_id = auth.uid())
    );

-- RPC for joining a club by access code securely
create or replace function public.join_club_by_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid := auth.uid();
    v_club public.clubs%rowtype;
    v_count integer;
begin
    if v_uid is null then
        return jsonb_build_object('error', 'יש להתחבר תחילה.');
    end if;

    select * into v_club
    from public.clubs
    where upper(access_code) = upper(trim(p_code))
    limit 1;

    if not found then
        return jsonb_build_object('error', 'קוד מועדון לא נמצא.');
    end if;

    select count(*) into v_count
    from public.profiles
    where club_id = v_club.id and role = 'student';

    if v_count >= v_club.max_students then
        return jsonb_build_object('error', 'מכסת התלמידים במועדון זה מלאה.');
    end if;

    update public.profiles
    set club_id = v_club.id,
        plan_tier = 'Club',
        role = case when role = 'coach' then 'coach' else 'student' end
    where id = v_uid;

    return jsonb_build_object(
        'club', jsonb_build_object(
            'id', v_club.id,
            'name', v_club.name,
            'access_code', v_club.access_code,
            'max_students', v_club.max_students
        )
    );
end;
$$;
