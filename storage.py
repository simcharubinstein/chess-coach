"""Unified persistence, authentication, usage gating, and B2B club store.

Supports two backends transparently:
1. Supabase (Auth + PostgREST) when SUPABASE_URL and SUPABASE_ANON_KEY are configured.
2. Local SQLite (rubinstein_data.db) out-of-the-box for zero-config local & single-node use.
"""

import datetime
import hashlib
import hmac
import logging
import os
import secrets
import sqlite3
import threading
import uuid
from collections import Counter

import requests

logger = logging.getLogger("rubinstein_coach.storage")

PLAN_FREE = "Free"
PLAN_PRO = "Pro"
PLAN_CLUB = "Club"
PAID_PLANS = {PLAN_PRO, PLAN_CLUB}


def _hash_password(password: str, salt: bytes = None) -> str:
    salt_bytes = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt_bytes, 120_000)
    return f"{salt_bytes.hex()}:{digest.hex()}"


def _verify_password(password: str, stored: str) -> bool:
    try:
        salt_hex, digest_hex = stored.split(":", 1)
        expected = _hash_password(password, bytes.fromhex(salt_hex))
        return hmac.compare_digest(expected, stored)
    except Exception:
        return False


def _generate_club_code(prefix: str = "RUB") -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    suffix = "".join(secrets.choice(alphabet) for _ in range(5))
    return f"{prefix}-{suffix}"


def _next_review_date(solved: bool, new_solved_count: int, today: datetime.date = None) -> str:
    base = today or datetime.date.today()
    if not solved:
        return base.isoformat()
    if new_solved_count == 1:
        delta = 2
    elif new_solved_count == 2:
        delta = 5
    else:
        delta = 14
    return (base + datetime.timedelta(days=delta)).isoformat()


def _parse_iso_dt(raw: str) -> datetime.datetime:
    if not raw:
        return datetime.datetime.min
    try:
        cleaned = raw.replace("Z", "+00:00")
        dt = datetime.datetime.fromisoformat(cleaned)
        if dt.tzinfo is not None:
            dt = dt.astimezone(datetime.timezone.utc).replace(tzinfo=None)
        return dt
    except Exception:
        return datetime.datetime.min


class RubinsteinStore:
    """Thread-safe multi-user store backed by Supabase or local SQLite."""

    def __init__(
        self,
        db_path: str = None,
        supabase_url: str = "",
        supabase_anon_key: str = "",
        supabase_service_key: str = "",
        pro_codes: set = None,
    ):
        self.supabase_url = (supabase_url or "").strip().rstrip("/")
        self.supabase_anon_key = (supabase_anon_key or "").strip()
        self.supabase_service_key = (supabase_service_key or "").strip()
        self.use_supabase = bool(self.supabase_url and self.supabase_anon_key)
        self.pro_codes = {c.strip().upper() for c in (pro_codes or set()) if c and c.strip()}
        self.db_path = db_path or os.path.join(
            os.path.dirname(os.path.abspath(__file__)), "rubinstein_data.db"
        )
        self._lock = threading.Lock()
        if not self.use_supabase:
            self._init_sqlite()

    @property
    def backend_name(self) -> str:
        return "supabase" if self.use_supabase else "sqlite"

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, check_same_thread=False, timeout=15)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def _init_sqlite(self) -> None:
        os.makedirs(os.path.dirname(os.path.abspath(self.db_path)), exist_ok=True)
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                PRAGMA journal_mode = WAL;

                create table if not exists clubs (
                    id text primary key,
                    name text not null,
                    coach_user_id text not null,
                    access_code text not null unique,
                    max_students integer not null default 30,
                    plan_tier text not null default 'Club',
                    created_at text not null
                );

                create table if not exists users (
                    id text primary key,
                    email text not null unique,
                    display_name text not null,
                    password_hash text not null,
                    plan_tier text not null default 'Free',
                    role text not null default 'player',
                    club_id text null references clubs(id) on delete set null,
                    chesscom_username text not null default '',
                    lichess_username text not null default '',
                    created_at text not null
                );

                create table if not exists saved_games (
                    id text primary key,
                    user_id text not null references users(id) on delete cascade,
                    title text not null,
                    pgn text not null,
                    fen text not null,
                    source text not null default 'manual',
                    external_id text not null default '',
                    created_at text not null
                );
                create index if not exists idx_sg_user on saved_games(user_id, created_at desc);

                create table if not exists mistakes_bank (
                    id text primary key,
                    user_id text not null references users(id) on delete cascade,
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
                    mastered integer not null default 0,
                    next_review_date text not null,
                    last_practiced_at text null,
                    created_at text not null
                );
                create index if not exists idx_mb_user on mistakes_bank(user_id, next_review_date, created_at desc);

                create table if not exists daily_usage (
                    user_id text not null references users(id) on delete cascade,
                    usage_date text not null,
                    count integer not null default 0,
                    primary key (user_id, usage_date)
                );

                create table if not exists puzzle_events (
                    id text primary key,
                    user_id text not null references users(id) on delete cascade,
                    club_id text null references clubs(id) on delete set null,
                    mistake_id text null references mistakes_bank(id) on delete set null,
                    motif text not null default '',
                    solved integer not null default 0,
                    created_at text not null
                );
                create index if not exists idx_pe_club on puzzle_events(club_id, created_at desc);

                create table if not exists activation_codes (
                    code text primary key,
                    plan_tier text not null default 'Pro',
                    max_uses integer not null default 1,
                    uses integer not null default 0,
                    active integer not null default 1,
                    created_at text not null
                );
                """
            )

    def _sb_headers(self, access_token: str = None, use_service: bool = False, extra: dict = None) -> dict:
        key = self.supabase_service_key if (use_service and self.supabase_service_key) else self.supabase_anon_key
        bearer = self.supabase_service_key if (use_service and self.supabase_service_key) else (access_token or key)
        hdrs = {
            "apikey": key,
            "Authorization": f"Bearer {bearer}",
            "Content-Type": "application/json",
        }
        if extra:
            hdrs.update(extra)
        return hdrs

    def _row_to_user(self, row) -> dict:
        return {
            "id": row["id"],
            "email": row["email"],
            "display_name": row["display_name"],
            "plan_tier": row["plan_tier"],
            "role": row["role"],
            "club_id": row["club_id"],
            "chesscom_username": row["chesscom_username"] or "",
            "lichess_username": row["lichess_username"] or "",
            "created_at": row["created_at"],
        }

    # ---------- Authentication & Profiles ----------

    def sign_up(self, email: str, password: str, display_name: str = ""):
        clean_email = (email or "").strip().lower()
        clean_name = (display_name or "").strip() or clean_email.split("@")[0]
        if "@" not in clean_email or "." not in clean_email.split("@")[-1]:
            return None, None, "נא להזין כתובת אימייל תקינה."
        if len(password or "") < 6:
            return None, None, "הסיסמה חייבת להכיל לפחות 6 תווים."

        if self.use_supabase:
            try:
                res = requests.post(
                    f"{self.supabase_url}/auth/v1/signup",
                    headers=self._sb_headers(),
                    json={
                        "email": clean_email,
                        "password": password,
                        "data": {"display_name": clean_name},
                    },
                    timeout=12,
                )
                data = res.json() if res.content else {}
                if res.status_code >= 400:
                    msg = data.get("msg") or data.get("error_description") or "הרשמה נכשלה."
                    if "already registered" in msg.lower():
                        return None, None, "כתובת האימייל כבר רשומה במערכת."
                    return None, None, f"שגיאת הרשמה: {msg}"
                token = data.get("access_token")
                user_obj = data.get("user") or {}
                uid = user_obj.get("id")
                if not uid:
                    return None, None, "החשבון נוצר, אך נדרש אימות אימייל או התחברות מחדש."
                if not token:
                    return None, None, "נשלח אליך מייל אימות. אשר אותו ולאחר מכן התחבר."
                profile = self.get_profile(uid, token) or {
                    "id": uid,
                    "email": clean_email,
                    "display_name": clean_name,
                    "plan_tier": PLAN_FREE,
                    "role": "player",
                    "club_id": None,
                    "chesscom_username": "",
                    "lichess_username": "",
                }
                return profile, token, ""
            except Exception as e:
                logger.warning("Supabase signup error: %s", e)
                return None, None, "שגיאת תקשורת מול שרת המשתמשים."

        uid = str(uuid.uuid4())
        now_iso = datetime.datetime.utcnow().isoformat()
        pw_hash = _hash_password(password)
        with self._lock, self._connect() as conn:
            existing = conn.execute("select id from users where email = ?", (clean_email,)).fetchone()
            if existing:
                return None, None, "כתובת האימייל כבר קיימת במערכת. נסה להתחבר."
            conn.execute(
                """
                insert into users (id, email, display_name, password_hash, plan_tier, role, created_at)
                values (?, ?, ?, ?, ?, 'player', ?)
                """,
                (uid, clean_email, clean_name, pw_hash, PLAN_FREE, now_iso),
            )
            row = conn.execute("select * from users where id = ?", (uid,)).fetchone()
            return self._row_to_user(row), f"local:{uid}", ""

    def sign_in(self, email: str, password: str):
        clean_email = (email or "").strip().lower()
        if not clean_email or not password:
            return None, None, "נא למלא אימייל וסיסמה."

        if self.use_supabase:
            try:
                res = requests.post(
                    f"{self.supabase_url}/auth/v1/token?grant_type=password",
                    headers=self._sb_headers(),
                    json={"email": clean_email, "password": password},
                    timeout=12,
                )
                data = res.json() if res.content else {}
                if res.status_code >= 400:
                    return None, None, "אימייל או סיסמה שגויים (או שטרם אושר המייל)."
                token = data.get("access_token")
                uid = (data.get("user") or {}).get("id")
                if not token or not uid:
                    return None, None, "לא התקבל אסימון התחברות."
                profile = self.get_profile(uid, token)
                if not profile:
                    return None, None, "לא נמצא פרופיל משתמש."
                return profile, token, ""
            except Exception as e:
                logger.warning("Supabase signin error: %s", e)
                return None, None, "שגיאת תקשורת בהתחברות."

        with self._lock, self._connect() as conn:
            row = conn.execute("select * from users where email = ?", (clean_email,)).fetchone()
            if not row or not _verify_password(password, row["password_hash"]):
                return None, None, "אימייל או סיסמה שגויים."
            return self._row_to_user(row), f"local:{row['id']}", ""

    def get_profile(self, user_id: str, access_token: str = None):
        if not user_id:
            return None
        if self.use_supabase:
            try:
                res = requests.get(
                    f"{self.supabase_url}/rest/v1/profiles",
                    headers=self._sb_headers(access_token),
                    params={"id": f"eq.{user_id}", "select": "*"},
                    timeout=10,
                )
                if res.status_code == 200:
                    rows = res.json()
                    if rows:
                        return rows[0]
            except Exception as e:
                logger.warning("Supabase get_profile error: %s", e)
            return None

        with self._lock, self._connect() as conn:
            row = conn.execute("select * from users where id = ?", (user_id,)).fetchone()
            return self._row_to_user(row) if row else None

    def update_profile(self, user_id: str, fields: dict, access_token: str = None) -> bool:
        allowed = {"display_name", "chesscom_username", "lichess_username"}
        clean_fields = {k: (v or "").strip() for k, v in fields.items() if k in allowed}
        if not user_id or not clean_fields:
            return False

        if self.use_supabase:
            try:
                res = requests.patch(
                    f"{self.supabase_url}/rest/v1/profiles",
                    headers=self._sb_headers(access_token),
                    params={"id": f"eq.{user_id}"},
                    json=clean_fields,
                    timeout=10,
                )
                return res.status_code in (200, 204)
            except Exception as e:
                logger.warning("Supabase update_profile error: %s", e)
                return False

        assignments = ", ".join(f"{k} = ?" for k in clean_fields)
        vals = list(clean_fields.values()) + [user_id]
        with self._lock, self._connect() as conn:
            cur = conn.execute(f"update users set {assignments} where id = ?", vals)
            return cur.rowcount > 0

    # ---------- Daily Usage ----------

    def get_daily_usage(self, user_id: str, date_iso: str, access_token: str = None) -> int:
        if not user_id:
            return 0
        if self.use_supabase:
            try:
                res = requests.get(
                    f"{self.supabase_url}/rest/v1/daily_usage",
                    headers=self._sb_headers(access_token),
                    params={
                        "user_id": f"eq.{user_id}",
                        "usage_date": f"eq.{date_iso}",
                        "select": "count",
                    },
                    timeout=8,
                )
                if res.status_code == 200 and res.json():
                    return int(res.json()[0].get("count", 0))
            except Exception as e:
                logger.warning("Supabase get_daily_usage error: %s", e)
            return 0

        with self._lock, self._connect() as conn:
            row = conn.execute(
                "select count from daily_usage where user_id = ? and usage_date = ?",
                (user_id, date_iso),
            ).fetchone()
            return int(row["count"]) if row else 0

    def increment_daily_usage(self, user_id: str, date_iso: str, access_token: str = None) -> int:
        if not user_id:
            return 0
        if self.use_supabase:
            current = self.get_daily_usage(user_id, date_iso, access_token)
            new_val = current + 1
            try:
                res = requests.post(
                    f"{self.supabase_url}/rest/v1/daily_usage",
                    headers=self._sb_headers(
                        access_token,
                        extra={"Prefer": "resolution=merge-duplicates,return=representation"},
                    ),
                    json={"user_id": user_id, "usage_date": date_iso, "count": new_val},
                    timeout=8,
                )
                if res.status_code in (200, 201) and res.json():
                    return int(res.json()[0].get("count", new_val))
            except Exception as e:
                logger.warning("Supabase increment_daily_usage error: %s", e)
            return new_val

        with self._lock, self._connect() as conn:
            conn.execute(
                """
                insert into daily_usage (user_id, usage_date, count) values (?, ?, 1)
                on conflict(user_id, usage_date) do update set count = count + 1
                """,
                (user_id, date_iso),
            )
            row = conn.execute(
                "select count from daily_usage where user_id = ? and usage_date = ?",
                (user_id, date_iso),
            ).fetchone()
            return int(row["count"]) if row else 1

    # ---------- Saved Games ----------

    def list_saved_games(self, user_id: str, access_token: str = None, limit: int = 50) -> list:
        if not user_id:
            return []
        if self.use_supabase:
            try:
                res = requests.get(
                    f"{self.supabase_url}/rest/v1/saved_games",
                    headers=self._sb_headers(access_token),
                    params={
                        "user_id": f"eq.{user_id}",
                        "order": "created_at.desc",
                        "limit": str(limit),
                    },
                    timeout=10,
                )
                if res.status_code == 200:
                    return res.json()
            except Exception as e:
                logger.warning("Supabase list_saved_games error: %s", e)
            return []

        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "select * from saved_games where user_id = ? order by created_at desc limit ?",
                (user_id, limit),
            ).fetchall()
            return [dict(r) for r in rows]

    def save_game(
        self,
        user_id: str,
        title: str,
        pgn: str,
        fen: str,
        source: str = "manual",
        external_id: str = "",
        access_token: str = None,
    ):
        clean_pgn = (pgn or "").strip()
        if not user_id or not clean_pgn:
            return None

        existing = self.list_saved_games(user_id, access_token=access_token, limit=100)
        for item in existing:
            if item.get("pgn") == clean_pgn or (external_id and item.get("external_id") == external_id):
                return item

        gid = str(uuid.uuid4())
        now_iso = datetime.datetime.utcnow().isoformat()
        record = {
            "id": gid,
            "user_id": user_id,
            "title": title,
            "pgn": clean_pgn,
            "fen": fen,
            "source": source,
            "external_id": external_id or "",
            "created_at": now_iso,
        }
        if self.use_supabase:
            try:
                res = requests.post(
                    f"{self.supabase_url}/rest/v1/saved_games",
                    headers=self._sb_headers(access_token, extra={"Prefer": "return=representation"}),
                    json=record,
                    timeout=10,
                )
                if res.status_code in (200, 201) and res.json():
                    return res.json()[0]
            except Exception as e:
                logger.warning("Supabase save_game error: %s", e)
            return None

        with self._lock, self._connect() as conn:
            conn.execute(
                """
                insert into saved_games (id, user_id, title, pgn, fen, source, external_id, created_at)
                values (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (gid, user_id, title, clean_pgn, fen, source, external_id or "", now_iso),
            )
        return record

    # ---------- Mistakes Bank (Interactive Puzzles + Spaced Repetition) ----------

    def list_mistakes(self, user_id: str, access_token: str = None, limit: int = 100) -> list:
        if not user_id:
            return []
        if self.use_supabase:
            try:
                res = requests.get(
                    f"{self.supabase_url}/rest/v1/mistakes_bank",
                    headers=self._sb_headers(access_token),
                    params={
                        "user_id": f"eq.{user_id}",
                        "order": "mastered.asc,next_review_date.asc,created_at.desc",
                        "limit": str(limit),
                    },
                    timeout=10,
                )
                if res.status_code == 200:
                    return res.json()
            except Exception as e:
                logger.warning("Supabase list_mistakes error: %s", e)
            return []

        with self._lock, self._connect() as conn:
            rows = conn.execute(
                """
                select * from mistakes_bank
                where user_id = ?
                order by mastered asc, next_review_date asc, created_at desc
                limit ?
                """,
                (user_id, limit),
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["mastered"] = bool(d.get("mastered"))
                out.append(d)
            return out

    def upsert_mistakes(self, user_id: str, items: list, access_token: str = None) -> int:
        if not user_id or not items:
            return 0
        existing = self.list_mistakes(user_id, access_token=access_token, limit=200)
        existing_keys = {
            (m.get("fen_before") or m.get("fen"), m.get("mistake_uci", ""))
            for m in existing
        }
        now_iso = datetime.datetime.utcnow().isoformat()
        today_iso = datetime.date.today().isoformat()
        to_insert = []
        for item in items:
            fen_before = item.get("fen_before") or item.get("fen") or ""
            mistake_uci = item.get("mistake_uci") or ""
            if not fen_before:
                continue
            key = (fen_before, mistake_uci)
            if key in existing_keys:
                continue
            existing_keys.add(key)
            to_insert.append(
                {
                    "id": item.get("id") or str(uuid.uuid4()),
                    "user_id": user_id,
                    "title": item.get("title") or "טעות לתרגול",
                    "fen": fen_before,
                    "fen_before": fen_before,
                    "fen_after": item.get("fen_after") or "",
                    "pgn": item.get("pgn") or "",
                    "mistake_uci": mistake_uci,
                    "best_uci": item.get("best_uci") or "",
                    "best_san": item.get("best_san") or "",
                    "drop_cp": int(item.get("drop_cp") or 0),
                    "motif": item.get("motif") or "טעות טקטית",
                    "attempts": int(item.get("attempts") or 0),
                    "solved_count": int(item.get("solved_count") or 0),
                    "mastered": bool(item.get("mastered")),
                    "next_review_date": item.get("next_review_date") or today_iso,
                    "last_practiced_at": item.get("last_practiced_at"),
                    "created_at": now_iso,
                }
            )
        if not to_insert:
            return 0

        if self.use_supabase:
            try:
                res = requests.post(
                    f"{self.supabase_url}/rest/v1/mistakes_bank",
                    headers=self._sb_headers(access_token, extra={"Prefer": "return=representation"}),
                    json=to_insert,
                    timeout=12,
                )
                if res.status_code in (200, 201):
                    return len(res.json() or to_insert)
            except Exception as e:
                logger.warning("Supabase upsert_mistakes error: %s", e)
            return 0

        with self._lock, self._connect() as conn:
            conn.executemany(
                """
                insert into mistakes_bank (
                    id, user_id, title, fen, fen_before, fen_after, pgn,
                    mistake_uci, best_uci, best_san, drop_cp, motif,
                    attempts, solved_count, mastered, next_review_date,
                    last_practiced_at, created_at
                ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        r["id"], r["user_id"], r["title"], r["fen"], r["fen_before"],
                        r["fen_after"], r["pgn"], r["mistake_uci"], r["best_uci"],
                        r["best_san"], r["drop_cp"], r["motif"], r["attempts"],
                        r["solved_count"], 1 if r["mastered"] else 0,
                        r["next_review_date"], r["last_practiced_at"], r["created_at"],
                    )
                    for r in to_insert
                ],
            )
        return len(to_insert)

    def record_mistake_attempt(
        self,
        user_id: str,
        mistake_id: str,
        solved: bool,
        club_id: str = None,
        access_token: str = None,
    ):
        if not user_id or not mistake_id:
            return None
        now_iso = datetime.datetime.utcnow().isoformat()
        event_id = str(uuid.uuid4())

        if self.use_supabase:
            try:
                res = requests.get(
                    f"{self.supabase_url}/rest/v1/mistakes_bank",
                    headers=self._sb_headers(access_token),
                    params={"id": f"eq.{mistake_id}", "user_id": f"eq.{user_id}"},
                    timeout=8,
                )
                if res.status_code != 200 or not res.json():
                    return None
                cur = res.json()[0]
                attempts = int(cur.get("attempts", 0)) + 1
                solved_count = int(cur.get("solved_count", 0)) + (1 if solved else 0)
                mastered = solved_count >= 2
                next_rev = _next_review_date(solved, solved_count)
                patch = {
                    "attempts": attempts,
                    "solved_count": solved_count,
                    "mastered": mastered,
                    "next_review_date": next_rev,
                    "last_practiced_at": now_iso,
                }
                requests.patch(
                    f"{self.supabase_url}/rest/v1/mistakes_bank",
                    headers=self._sb_headers(access_token),
                    params={"id": f"eq.{mistake_id}", "user_id": f"eq.{user_id}"},
                    json=patch,
                    timeout=8,
                )
                requests.post(
                    f"{self.supabase_url}/rest/v1/puzzle_events",
                    headers=self._sb_headers(access_token),
                    json={
                        "id": event_id,
                        "user_id": user_id,
                        "club_id": club_id,
                        "mistake_id": mistake_id,
                        "motif": cur.get("motif", ""),
                        "solved": bool(solved),
                        "created_at": now_iso,
                    },
                    timeout=8,
                )
                cur.update(patch)
                return cur
            except Exception as e:
                logger.warning("Supabase record_mistake_attempt error: %s", e)
                return None

        with self._lock, self._connect() as conn:
            row = conn.execute(
                "select * from mistakes_bank where id = ? and user_id = ?",
                (mistake_id, user_id),
            ).fetchone()
            if not row:
                return None
            attempts = int(row["attempts"]) + 1
            solved_count = int(row["solved_count"]) + (1 if solved else 0)
            mastered = 1 if solved_count >= 2 else 0
            next_rev = _next_review_date(solved, solved_count)
            conn.execute(
                """
                update mistakes_bank
                set attempts = ?, solved_count = ?, mastered = ?, next_review_date = ?, last_practiced_at = ?
                where id = ? and user_id = ?
                """,
                (attempts, solved_count, mastered, next_rev, now_iso, mistake_id, user_id),
            )
            conn.execute(
                """
                insert into puzzle_events (id, user_id, club_id, mistake_id, motif, solved, created_at)
                values (?, ?, ?, ?, ?, ?, ?)
                """,
                (event_id, user_id, club_id, mistake_id, row["motif"] or "", 1 if solved else 0, now_iso),
            )
            updated = dict(conn.execute("select * from mistakes_bank where id = ?", (mistake_id,)).fetchone())
            updated["mastered"] = bool(updated["mastered"])
            return updated

    # ---------- B2B Clubs & Activation Codes ----------

    def create_club(
        self,
        coach_user_id: str,
        club_name: str,
        max_students: int = 30,
        access_token: str = None,
    ):
        clean_name = (club_name or "").strip()
        if not coach_user_id:
            return None, "יש להתחבר תחילה."
        if len(clean_name) < 2:
            return None, "נא להזין שם מועדון או חוג (לפחות 2 תווים)."

        club_id = str(uuid.uuid4())
        code = _generate_club_code()
        now_iso = datetime.datetime.utcnow().isoformat()

        if self.use_supabase:
            try:
                res = requests.post(
                    f"{self.supabase_url}/rest/v1/clubs",
                    headers=self._sb_headers(access_token, extra={"Prefer": "return=representation"}),
                    json={
                        "id": club_id,
                        "name": clean_name,
                        "coach_user_id": coach_user_id,
                        "access_code": code,
                        "max_students": int(max_students),
                        "plan_tier": PLAN_CLUB,
                        "created_at": now_iso,
                    },
                    timeout=10,
                )
                if res.status_code >= 400:
                    return None, "לא ניתן ליצור מועדון כעת."
                club = res.json()[0]
                requests.patch(
                    f"{self.supabase_url}/rest/v1/profiles",
                    headers=self._sb_headers(access_token, use_service=True),
                    params={"id": f"eq.{coach_user_id}"},
                    json={"club_id": club["id"], "plan_tier": PLAN_CLUB, "role": "coach"},
                    timeout=10,
                )
                return club, ""
            except Exception as e:
                logger.warning("Supabase create_club error: %s", e)
                return None, "שגיאה ביצירת מועדון."

        with self._lock, self._connect() as conn:
            for _ in range(5):
                exists = conn.execute("select id from clubs where access_code = ?", (code,)).fetchone()
                if not exists:
                    break
                code = _generate_club_code()
            conn.execute(
                """
                insert into clubs (id, name, coach_user_id, access_code, max_students, plan_tier, created_at)
                values (?, ?, ?, ?, ?, ?, ?)
                """,
                (club_id, clean_name, coach_user_id, code, int(max_students), PLAN_CLUB, now_iso),
            )
            conn.execute(
                "update users set club_id = ?, plan_tier = ?, role = 'coach' where id = ?",
                (club_id, PLAN_CLUB, coach_user_id),
            )
            row = conn.execute("select * from clubs where id = ?", (club_id,)).fetchone()
            return dict(row), ""

    def join_club_by_code(self, user_id: str, access_code: str, access_token: str = None):
        clean_code = (access_code or "").strip().upper()
        if not user_id:
            return None, "יש להתחבר תחילה כדי להצטרף למועדון."
        if not clean_code:
            return None, "נא להזין קוד מועדון."

        if self.use_supabase:
            try:
                res = requests.post(
                    f"{self.supabase_url}/rest/v1/rpc/join_club_by_code",
                    headers=self._sb_headers(access_token),
                    json={"p_code": clean_code},
                    timeout=10,
                )
                if res.status_code == 200:
                    data = res.json() or {}
                    if data.get("error"):
                        return None, data["error"]
                    if data.get("club"):
                        return data["club"], ""
                return None, "קוד מועדון לא תקין."
            except Exception as e:
                logger.warning("Supabase join_club error: %s", e)
                return None, "שגיאה בהצטרפות למועדון."

        with self._lock, self._connect() as conn:
            club = conn.execute(
                "select * from clubs where upper(access_code) = ?",
                (clean_code,),
            ).fetchone()
            if not club:
                return None, "קוד מועדון לא נמצא."
            student_count = conn.execute(
                "select count(*) as cnt from users where club_id = ? and role = 'student'",
                (club["id"],),
            ).fetchone()["cnt"]
            if student_count >= int(club["max_students"]):
                return None, "מכסת התלמידים במועדון זה מלאה."
            user_row = conn.execute("select role from users where id = ?", (user_id,)).fetchone()
            new_role = "coach" if (user_row and user_row["role"] == "coach") else "student"
            conn.execute(
                "update users set club_id = ?, plan_tier = ?, role = ? where id = ?",
                (club["id"], PLAN_CLUB, new_role, user_id),
            )
            return dict(club), ""

    def create_activation_code(self, code: str, plan_tier: str = PLAN_PRO, max_uses: int = 1) -> bool:
        clean_code = (code or "").strip().upper()
        if not clean_code or plan_tier not in PAID_PLANS:
            return False
        if self.use_supabase:
            try:
                res = requests.post(
                    f"{self.supabase_url}/rest/v1/activation_codes",
                    headers=self._sb_headers(use_service=True),
                    json={
                        "code": clean_code,
                        "plan_tier": plan_tier,
                        "max_uses": int(max_uses),
                        "uses": 0,
                        "active": True,
                    },
                    timeout=10,
                )
                return res.status_code in (200, 201)
            except Exception:
                return False

        now_iso = datetime.datetime.utcnow().isoformat()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                insert or replace into activation_codes (code, plan_tier, max_uses, uses, active, created_at)
                values (?, ?, ?, 0, 1, ?)
                """,
                (clean_code, plan_tier, int(max_uses), now_iso),
            )
        return True

    def redeem_activation_code(self, user_id: str, code: str, access_token: str = None):
        clean_code = (code or "").strip().upper()
        if not user_id:
            return None, "יש להתחבר לחשבון לפני מימוש קוד."
        if not clean_code:
            return None, "נא להזין קוד גישה או קוד שדרוג."

        club, club_err = self.join_club_by_code(user_id, clean_code, access_token=access_token)
        if club:
            return {"plan_tier": PLAN_CLUB, "club": club}, ""

        if clean_code in self.pro_codes:
            if self.use_supabase:
                requests.patch(
                    f"{self.supabase_url}/rest/v1/profiles",
                    headers=self._sb_headers(access_token, use_service=True),
                    params={"id": f"eq.{user_id}"},
                    json={"plan_tier": PLAN_PRO},
                    timeout=10,
                )
            else:
                with self._lock, self._connect() as conn:
                    conn.execute("update users set plan_tier = ? where id = ?", (PLAN_PRO, user_id))
            return {"plan_tier": PLAN_PRO, "club": None}, ""

        if not self.use_supabase:
            with self._lock, self._connect() as conn:
                row = conn.execute(
                    "select * from activation_codes where upper(code) = ? and active = 1",
                    (clean_code,),
                ).fetchone()
                if row and int(row["uses"]) < int(row["max_uses"]):
                    tier = row["plan_tier"]
                    conn.execute("update users set plan_tier = ? where id = ?", (tier, user_id))
                    conn.execute(
                        "update activation_codes set uses = uses + 1 where code = ?",
                        (row["code"],),
                    )
                    return {"plan_tier": tier, "club": None}, ""

        return None, club_err or "הקוד שהוזן אינו תקין או שפג תוקפו."

    def get_club_overview(self, club_id: str, access_token: str = None):
        if not club_id:
            return None
        seven_days_ago = datetime.datetime.utcnow() - datetime.timedelta(days=7)

        if self.use_supabase:
            try:
                c_res = requests.get(
                    f"{self.supabase_url}/rest/v1/clubs",
                    headers=self._sb_headers(access_token),
                    params={"id": f"eq.{club_id}", "select": "*"},
                    timeout=10,
                )
                if c_res.status_code != 200 or not c_res.json():
                    return None
                club = c_res.json()[0]
                m_res = requests.get(
                    f"{self.supabase_url}/rest/v1/profiles",
                    headers=self._sb_headers(access_token),
                    params={"club_id": f"eq.{club_id}", "select": "*"},
                    timeout=10,
                )
                members = m_res.json() if m_res.status_code == 200 else []
                ev_res = requests.get(
                    f"{self.supabase_url}/rest/v1/puzzle_events",
                    headers=self._sb_headers(access_token),
                    params={"club_id": f"eq.{club_id}", "select": "*"},
                    timeout=10,
                )
                events = ev_res.json() if ev_res.status_code == 200 else []
                students_out = []
                club_motifs = Counter()
                total_solved_week = 0
                active_students = 0
                for m in members:
                    if m.get("id") == club.get("coach_user_id"):
                        continue
                    uid = m["id"]
                    games_cnt = len(self.list_saved_games(uid, access_token=access_token, limit=100))
                    mistakes = self.list_mistakes(uid, access_token=access_token, limit=200)
                    u_events = [
                        e for e in events
                        if e.get("user_id") == uid and _parse_iso_dt(e.get("created_at")) >= seven_days_ago
                    ]
                    solved_w = sum(1 for e in u_events if e.get("solved"))
                    attempts_w = len(u_events)
                    if attempts_w > 0:
                        active_students += 1
                    total_solved_week += solved_w
                    motif_counts = Counter(mk.get("motif") or "טעות טקטית" for mk in mistakes)
                    club_motifs.update(motif_counts)
                    students_out.append(
                        {
                            "id": uid,
                            "display_name": m.get("display_name") or m.get("email"),
                            "email": m.get("email", ""),
                            "games_count": games_cnt,
                            "mistakes_total": len(mistakes),
                            "puzzles_solved_week": solved_w,
                            "puzzles_attempts_week": attempts_w,
                            "accuracy_pct": round((solved_w / attempts_w) * 100) if attempts_w else 0,
                            "top_motifs": motif_counts.most_common(2),
                        }
                    )
                return {
                    "club": club,
                    "students": students_out,
                    "summary": {
                        "total_students": len(students_out),
                        "active_this_week": active_students,
                        "total_solved_week": total_solved_week,
                        "common_club_motifs": club_motifs.most_common(3),
                    },
                }
            except Exception as e:
                logger.warning("Supabase get_club_overview error: %s", e)
                return None

        with self._lock, self._connect() as conn:
            club_row = conn.execute("select * from clubs where id = ?", (club_id,)).fetchone()
            if not club_row:
                return None
            club = dict(club_row)
            member_rows = conn.execute(
                "select * from users where club_id = ? order by created_at asc",
                (club_id,),
            ).fetchall()
            event_rows = conn.execute(
                "select * from puzzle_events where club_id = ?",
                (club_id,),
            ).fetchall()
            students_out = []
            club_motifs = Counter()
            total_solved_week = 0
            active_students = 0
            for m in member_rows:
                if m["id"] == club["coach_user_id"]:
                    continue
                uid = m["id"]
                games_cnt = conn.execute(
                    "select count(*) as cnt from saved_games where user_id = ?",
                    (uid,),
                ).fetchone()["cnt"]
                mistakes = conn.execute(
                    "select motif from mistakes_bank where user_id = ?",
                    (uid,),
                ).fetchall()
                u_events = [
                    e for e in event_rows
                    if e["user_id"] == uid and _parse_iso_dt(e["created_at"]) >= seven_days_ago
                ]
                solved_w = sum(1 for e in u_events if e["solved"])
                attempts_w = len(u_events)
                if attempts_w > 0:
                    active_students += 1
                total_solved_week += solved_w
                motif_counts = Counter(mk["motif"] or "טעות טקטית" for mk in mistakes)
                club_motifs.update(motif_counts)
                students_out.append(
                    {
                        "id": uid,
                        "display_name": m["display_name"] or m["email"],
                        "email": m["email"],
                        "games_count": int(games_cnt),
                        "mistakes_total": len(mistakes),
                        "puzzles_solved_week": solved_w,
                        "puzzles_attempts_week": attempts_w,
                        "accuracy_pct": round((solved_w / attempts_w) * 100) if attempts_w else 0,
                        "top_motifs": motif_counts.most_common(2),
                    }
                )
            return {
                "club": club,
                "students": students_out,
                "summary": {
                    "total_students": len(students_out),
                    "active_this_week": active_students,
                    "total_solved_week": total_solved_week,
                    "common_club_motifs": club_motifs.most_common(3),
                },
            }

    def assign_homework_to_club(
        self,
        club_id: str,
        puzzle_item: dict,
        target_user_id: str = None,
        access_token: str = None,
    ) -> int:
        overview = self.get_club_overview(club_id, access_token=access_token)
        if not overview:
            return 0
        recipients = (
            [s for s in overview["students"] if s["id"] == target_user_id]
            if target_user_id
            else overview["students"]
        )
        total_added = 0
        for st_item in recipients:
            hw = dict(puzzle_item)
            hw["id"] = str(uuid.uuid4())
            hw["title"] = f"שיעורי בית · {hw.get('title', 'עמדה לתרגול')}"
            total_added += self.upsert_mistakes(st_item["id"], [hw], access_token=access_token)
        return total_added
