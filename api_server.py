import os
import json
import datetime
from typing import Any, Dict, List, Optional
import chess
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from storage import RubinsteinStore, PLAN_FREE, PAID_PLANS
from chess_platforms import (
    fetch_chesscom_games,
    fetch_lichess_games,
    check_puzzle_move,
    build_weekly_report,
    summarize_openings_for_coach,
)
from coach_engine import (
    START_FEN,
    SAMPLE_BLUNDER_PGN,
    DEFAULT_SAMPLE_PUZZLE,
    OPENING_TACTICAL_PUZZLES,
    FREE_DAILY_LIMIT,
    MAX_QUESTION_CHARS,
    clean_api_key,
    get_secret,
    find_stockfish_binary,
    get_engine_eval,
    uci_line_to_san,
    format_human_eval,
    parse_position_input,
    build_positions_from_pgn,
    detect_opening_name_he,
    get_game_status_he,
    choose_computer_move,
    find_pgn_blunders,
    build_coach_prompts,
    generate_coach_reply,
    stream_coach_reply,
    compute_eval_series,
    check_server_rate_limit,
)
from opening_courses import get_curated_opening_courses, generate_ai_opening_course

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIST_DIR = os.path.join(BASE_DIR, "web", "dist")

raw_codes = get_secret("PRO_UNLOCK_CODES")
pro_codes = {c.strip().upper() for c in raw_codes.split(",") if c.strip()} if raw_codes else set()
store = RubinsteinStore(
    db_path=os.getenv("RUBINSTEIN_DB_PATH") or os.path.join(BASE_DIR, "rubinstein_data.db"),
    supabase_url=get_secret("SUPABASE_URL"),
    supabase_anon_key=get_secret("SUPABASE_ANON_KEY"),
    supabase_service_key=get_secret("SUPABASE_SERVICE_ROLE_KEY"),
    pro_codes=pro_codes,
)

app = FastAPI(title="Rubinstein Chess Studio API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _extract_token(authorization: Optional[str]) -> str:
    if not authorization:
        return ""
    if authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return authorization.strip()


def _resolve_user(authorization: Optional[str]):
    tok = _extract_token(authorization)
    if not tok:
        return None, ""
    if tok.startswith("local:"):
        uid = tok.split(":", 1)[1]
        u = store.get_profile(uid, access_token=tok)
        return u, tok
    # For Supabase JWT tokens, look up by sub if client passes user_id, or decode unverified sub
    try:
        import base64
        import json
        parts = tok.split(".")
        if len(parts) >= 2:
            pad = "=" * (-len(parts[1]) % 4)
            payload = json.loads(base64.urlsafe_b64decode(parts[1] + pad).decode("utf-8"))
            uid = payload.get("sub")
            if uid:
                u = store.get_profile(uid, access_token=tok)
                return u, tok
    except Exception:
        pass
    return None, tok


def _is_paid_user(user: Optional[dict]) -> bool:
    if not user:
        return False
    tier = str(user.get("plan_tier") or "").strip().lower()
    return tier in {"pro", "club"} or user.get("plan_tier") in PAID_PLANS


def _can_use_system_gemini(user: Optional[dict]) -> bool:
    if _is_paid_user(user):
        return True
    return get_secret("ALLOW_FREE_SYSTEM_GEMINI").lower() == "true"


class EvalRequest(BaseModel):
    fen: str = START_FEN
    pgn: str = ""
    play_color: str = "w"


class EvalSeriesRequest(BaseModel):
    fens: List[str] = Field(default_factory=list)


class PlayMoveRequest(BaseModel):
    fen: str
    difficulty: str = "בינוני"


class ParsePositionRequest(BaseModel):
    text: str


class CoachAskRequest(BaseModel):
    fen: str = START_FEN
    pgn: str = ""
    question: str = ""
    mode: str = "analysis"  # analysis | blunder | opening | puzzle_explain
    skill_level: str = "מתחיל"
    ai_engine_mode: str = "free"
    user_gemini_api_key: str = ""
    history: List[Dict[str, Any]] = Field(default_factory=list)
    extra_context: str = ""
    guest_usage_count: int = 0


class PuzzleCheckRequest(BaseModel):
    fen_before: str
    move_uci: str
    best_uci: str = ""
    mistake_uci: str = ""
    puzzle_id: str = ""


class AuthRequest(BaseModel):
    email: str
    password: str
    display_name: str = ""


class RedeemCodeRequest(BaseModel):
    code: str


class PlatformFetchRequest(BaseModel):
    platform: str = "chesscom"
    username: str
    limit: int = 10


class PlatformReportRequest(BaseModel):
    platform: str = "chesscom"
    username: str
    games: List[Dict[str, Any]] = Field(default_factory=list)
    max_games: int = 10


class SaveGameRequest(BaseModel):
    title: str
    pgn: str
    fen: str
    source: str = "manual"
    external_id: str = ""


class ClubJoinRequest(BaseModel):
    code: str


class ClubCreateRequest(BaseModel):
    name: str
    max_students: int = 30


class ClubHomeworkRequest(BaseModel):
    club_id: str
    fen: str
    best_san: str
    motif: str = "שיעורי בית מהמאמן"
    target_user_id: Optional[str] = None


class OpeningGenerateRequest(BaseModel):
    opening_name: str
    side: str = "w"
    skill_level: str = "מתחיל"
    ai_engine_mode: str = "free"
    user_gemini_api_key: str = ""
    guest_usage_count: int = 0


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "backend": store.backend_name,
        "stockfish": bool(find_stockfish_binary()),
        "system_gemini": bool(get_secret("GEMINI_API_KEY")),
        "free_daily_limit": FREE_DAILY_LIMIT,
    }


@app.post("/api/eval")
def evaluate_position(req: EvalRequest):
    eval_data = get_engine_eval(req.fen)
    white_bar_pct = 50
    eval_display_str = "0.0"
    formatted_pvs = []
    top_best_uci = ""
    if eval_data and eval_data.get("pvs"):
        top_pv = eval_data["pvs"][0]
        toks = top_pv.get("moves", "").split()
        if toks:
            top_best_uci = toks[0]
        if "cp" in top_pv:
            cp = top_pv["cp"]
            eval_display_str = f"{cp/100:+.2f}"
            white_bar_pct = max(5, min(95, int(50 + (cp / 15))))
        elif "mate" in top_pv:
            m = top_pv["mate"]
            eval_display_str = f"M{m}"
            white_bar_pct = 98 if m > 0 else 2
        for idx, pv in enumerate(eval_data["pvs"][:3]):
            sc_str = f"{pv['cp']/100:+.2f}" if "cp" in pv else (f"M{pv['mate']}" if "mate" in pv else "0.00")
            formatted_pvs.append({
                "score": sc_str,
                "line": uci_line_to_san(req.fen, pv.get("moves", "")),
                "is_top": idx == 0,
            })

    return {
        "white_pct": white_bar_pct,
        "eval_str": eval_display_str,
        "human_eval": format_human_eval(eval_data),
        "depth": eval_data.get("depth", "LIVE") if eval_data else "AI",
        "best_uci": top_best_uci,
        "pvs": formatted_pvs,
        "opening": detect_opening_name_he(req.pgn, req.fen),
        "play_status": get_game_status_he(req.fen, req.play_color),
    }


@app.post("/api/eval-series")
def api_eval_series(req: EvalSeriesRequest):
    return {"series": compute_eval_series(req.fens)}


@app.post("/api/parse-position")
def api_parse_position(req: ParsePositionRequest):
    fen, pgn, err = parse_position_input(req.text)
    if err:
        raise HTTPException(status_code=400, detail=err)
    positions = build_positions_from_pgn(req.text) if pgn else [{"fen": fen, "label": "עמדה"}]
    return {"fen": fen, "pgn": pgn or "", "positions": positions}


@app.post("/api/play/move")
def api_play_move(req: PlayMoveRequest):
    try:
        board = chess.Board(req.fen)
    except Exception:
        raise HTTPException(status_code=400, detail="FEN לא תקין")
    if board.is_game_over():
        return {"move_uci": None, "fen": board.fen(), "san": None, "game_over": True}
    mv = choose_computer_move(req.fen, req.difficulty)
    if not mv or mv not in board.legal_moves:
        return {"move_uci": None, "fen": board.fen(), "san": None, "game_over": board.is_game_over()}
    dot = "." if board.turn == chess.WHITE else "..."
    san = board.san(mv)
    label = f"{board.fullmove_number}{dot} {san}"
    from_sq = chess.square_name(mv.from_square)
    to_sq = chess.square_name(mv.to_square)
    board.push(mv)
    return {
        "move_uci": mv.uci(),
        "san": san,
        "label": label,
        "from": from_sq,
        "to": to_sq,
        "fen": board.fen(),
        "game_over": board.is_game_over(),
    }


def _prepare_coach_context(req: CoachAskRequest, user: Optional[dict], tok: str):
    personal_key = clean_api_key(req.user_gemini_api_key)
    is_paid = _is_paid_user(user)
    today_str = datetime.date.today().isoformat()

    if not (is_paid or personal_key):
        used = store.get_daily_usage(user["id"], today_str, access_token=tok) if user else req.guest_usage_count
        if used >= FREE_DAILY_LIMIT:
            return {
                "paywall": True,
                "reply": f"הגעת למכסה היומית החינמית ({FREE_DAILY_LIMIT} ניתוחי AI ביום). שדרג ל-Pro, הזן קוד מועדון או הדבק מפתח Gemini אישי בהגדרות.",
            }

    clean_q = (req.question or "").strip()[:MAX_QUESTION_CHARS]
    eval_data = get_engine_eval(req.fen)
    formatted_pvs = []
    if eval_data and eval_data.get("pvs"):
        for idx, pv in enumerate(eval_data["pvs"][:3]):
            sc_str = f"{pv['cp']/100:+.2f}" if "cp" in pv else (f"M{pv['mate']}" if "mate" in pv else "0.00")
            formatted_pvs.append((sc_str, uci_line_to_san(req.fen, pv.get("moves", "")), idx == 0))

    discovered_mistakes = []
    mistake_move_uci = ""
    is_followup = len(req.history) > 0 and bool(clean_q) and req.mode == "analysis"
    extra_context = req.extra_context or ""

    if req.mode == "blunder":
        display_q = clean_q or "ניתוח טעויות גסות מרשימת המסעים, חולשות וחוזקות היריב, ואיך לשנות את המצב"
        engine_blunders, new_bank_items = find_pgn_blunders(req.pgn)
        discovered_mistakes = new_bank_items or []
        if discovered_mistakes:
            mistake_move_uci = discovered_mistakes[0].get("mistake_uci", "")
            if user:
                store.upsert_mistakes(user["id"], discovered_mistakes, access_token=tok)
        blunder_hint = f"\n\nממצאי מנוע Stockfish על קפיצות הציון החדות במשחק:\n{engine_blunders}\n" if engine_blunders else ""
        task_instructions = f"""נתח את רצף המסעים שנשמר ואת העמדה הנוכחית על הלוח, וכתוב דו״ח ברור בעברית הכולל 4 חלקים:{blunder_hint}
### 1. היכן הייתה הטעות הגסה (Blunder) ולמה
### 2. החולשות של היריב
### 3. החוזקות של היריב
### 4. מה עלינו לעשות כדי לשנות את הסיטואציה וכיצד להתמודד"""
    elif req.mode == "opening":
        display_q = clean_q or "המלצת פתיחה אישית"
        task_instructions = "ענה כמאמן פתיחות אישי בעברית. המלץ על 1-2 פתיחות מדויקות, הצג את 4-6 המסעים הראשונים בכתיב אלגברי בתוך backticks, הסבר את הרעיון המרכזי, והתרע מפני מלכודת נפוצה אחת."
    elif req.mode == "puzzle_explain":
        display_q = clean_q or "הסבר למה זה המסע הנכון"
        task_instructions = "הסבר לתלמיד בבהירות ובקצרה: (1) למה המסע השגוי מזיק, (2) למה המסע המומלץ פותר את הבעיה או מעניק יתרון, ו-(3) מה העיקרון הטקטי שכדאי לזכור."
    elif is_followup:
        display_q = clean_q
        task_instructions = "ענה בצורה ממוקדת וברורה על שאלת המשתמש בהתייחס לעמדה שעל הלוח: (1) תשובה ישירה, (2) המסע המומלץ כעת, (3) התוכנית המעשית מכאן."
    else:
        display_q = clean_q or "ניתוח אסטרטגי וטקטי מקיף של העמדה הנוכחית על הלוח"
        task_instructions = """כתוב תשובה תמציתית וממוקדת בעברית הכוללת:
### 1. הערכת עמדה ותשובה ישירה
### 2. המסע המומלץ מכאן
### 3. התוכנית מכאן"""

    system_prompt, user_payload = build_coach_prompts(
        fen=req.fen,
        pgn=req.pgn,
        display_q=display_q,
        task_instructions=task_instructions,
        formatted_pvs=formatted_pvs,
        history=req.history,
        skill_level=req.skill_level,
        extra_context=extra_context,
    )
    system_gemini_key = get_secret("GEMINI_API_KEY") if _can_use_system_gemini(user) else ""
    effective_gemini_key = personal_key or system_gemini_key
    effective_ai_mode = "gemini" if (req.ai_engine_mode == "gemini" or (is_paid and effective_gemini_key) or personal_key) else "free"

    return {
        "paywall": False,
        "display_q": display_q,
        "system_prompt": system_prompt,
        "user_payload": user_payload,
        "effective_gemini_key": effective_gemini_key,
        "effective_ai_mode": effective_ai_mode,
        "is_followup": is_followup,
        "discovered_mistakes": discovered_mistakes,
        "mistake_move_uci": mistake_move_uci,
        "today_str": today_str,
    }


@app.post("/api/coach/ask")
def api_coach_ask(req: CoachAskRequest, authorization: Optional[str] = Header(default=None)):
    if not check_server_rate_limit():
        raise HTTPException(status_code=429, detail="יותר מדי בקשות בדקה האחרונה. נסה שוב בעוד מספר שניות.")

    user, tok = _resolve_user(authorization)
    ctx = _prepare_coach_context(req, user, tok)
    if ctx["paywall"]:
        return {"ok": False, "paywall": True, "reply": ctx["reply"]}

    ok, reply = generate_coach_reply(
        ctx["system_prompt"],
        ctx["user_payload"],
        ai_engine_mode=ctx["effective_ai_mode"],
        gemini_api_key=ctx["effective_gemini_key"],
        is_followup=ctx["is_followup"],
    )

    usage_count = req.guest_usage_count
    if ok:
        if user:
            usage_count = store.increment_daily_usage(user["id"], ctx["today_str"], access_token=tok)
        else:
            usage_count = req.guest_usage_count + 1

    return {
        "ok": ok,
        "paywall": False,
        "display_q": ctx["display_q"],
        "reply": reply,
        "usage_count": usage_count,
        "discovered_mistakes": ctx["discovered_mistakes"],
        "mistake_move_uci": ctx["mistake_move_uci"],
    }


@app.post("/api/coach/stream")
def api_coach_stream(req: CoachAskRequest, authorization: Optional[str] = Header(default=None)):
    if not check_server_rate_limit():
        raise HTTPException(status_code=429, detail="יותר מדי בקשות בדקה האחרונה. נסה שוב בעוד מספר שניות.")

    user, tok = _resolve_user(authorization)
    ctx = _prepare_coach_context(req, user, tok)

    def event_stream():
        if ctx["paywall"]:
            yield f"data: {json.dumps({'type': 'done', 'ok': False, 'paywall': True, 'reply': ctx['reply']}, ensure_ascii=False)}\n\n"
            return

        if ctx["discovered_mistakes"] or ctx["mistake_move_uci"]:
            yield f"data: {json.dumps({'type': 'meta', 'discovered_mistakes': ctx['discovered_mistakes'], 'mistake_move_uci': ctx['mistake_move_uci']}, ensure_ascii=False)}\n\n"

        full_text = []
        ok_final = False
        err_msg = ""
        for ev_type, payload in stream_coach_reply(
            ctx["system_prompt"],
            ctx["user_payload"],
            ai_engine_mode=ctx["effective_ai_mode"],
            gemini_api_key=ctx["effective_gemini_key"],
            is_followup=ctx["is_followup"],
        ):
            if ev_type == "delta":
                full_text.append(payload)
                yield f"data: {json.dumps({'type': 'delta', 'text': payload}, ensure_ascii=False)}\n\n"
            elif ev_type == "done":
                ok_final = bool(payload)
            elif ev_type == "error":
                err_msg = payload

        usage_count = req.guest_usage_count
        if ok_final:
            if user:
                usage_count = store.increment_daily_usage(user["id"], ctx["today_str"], access_token=tok)
            else:
                usage_count = req.guest_usage_count + 1

        yield f"data: {json.dumps({'type': 'done', 'ok': ok_final, 'paywall': False, 'reply': ''.join(full_text) if ok_final else err_msg, 'usage_count': usage_count}, ensure_ascii=False)}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.post("/api/puzzle/check")
def api_puzzle_check(req: PuzzleCheckRequest, authorization: Optional[str] = Header(default=None)):
    is_ok, fb_msg = check_puzzle_move(
        req.fen_before,
        req.move_uci,
        best_uci=req.best_uci,
        mistake_uci=req.mistake_uci,
        sf_path=find_stockfish_binary(),
    )
    user, tok = _resolve_user(authorization)
    if user and req.puzzle_id and not (req.puzzle_id.startswith("op_") or req.puzzle_id == "sample_f6"):
        store.record_mistake_attempt(
            user["id"],
            req.puzzle_id,
            solved=is_ok,
            club_id=user.get("club_id"),
            access_token=tok,
        )
    return {"ok": is_ok, "feedback": fb_msg}


@app.post("/api/auth/login")
def api_login(req: AuthRequest):
    user, tok, err = store.sign_in(req.email, req.password)
    if err:
        raise HTTPException(status_code=400, detail=err)
    return _build_user_bundle(user, tok)


@app.post("/api/auth/signup")
def api_signup(req: AuthRequest):
    user, tok, err = store.sign_up(req.email, req.password, req.display_name)
    if err:
        raise HTTPException(status_code=400, detail=err)
    return _build_user_bundle(user, tok)


@app.get("/api/user/sync")
def api_user_sync(authorization: Optional[str] = Header(default=None)):
    user, tok = _resolve_user(authorization)
    if not user:
        return {"user": None, "saved_games": [], "mistakes": [DEFAULT_SAMPLE_PUZZLE], "usage_count": 0}
    return _build_user_bundle(user, tok)


def _build_user_bundle(user: dict, tok: str):
    today_str = datetime.date.today().isoformat()
    games = store.list_saved_games(user["id"], access_token=tok, limit=50)
    mistakes = store.list_mistakes(user["id"], access_token=tok, limit=100)
    usage = store.get_daily_usage(user["id"], today_str, access_token=tok)
    return {
        "user": user,
        "token": tok,
        "saved_games": games,
        "mistakes": mistakes or [DEFAULT_SAMPLE_PUZZLE],
        "usage_count": usage,
    }


@app.post("/api/auth/redeem")
def api_redeem(req: RedeemCodeRequest, authorization: Optional[str] = Header(default=None)):
    user, tok = _resolve_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="יש להתחבר לפני הפעלת קוד.")
    res, err = store.redeem_activation_code(user["id"], req.code, access_token=tok)
    if err:
        raise HTTPException(status_code=400, detail=err)
    fresh = store.get_profile(user["id"], access_token=tok) or user
    return {"res": res, "user": fresh}


@app.post("/api/games/save")
def api_save_game(req: SaveGameRequest, authorization: Optional[str] = Header(default=None)):
    user, tok = _resolve_user(authorization)
    if not user:
        return {"saved": False}
    store.save_game(user["id"], req.title, req.pgn, req.fen, source=req.source, external_id=req.external_id, access_token=tok)
    return {"saved": True, "saved_games": store.list_saved_games(user["id"], access_token=tok, limit=50)}


@app.post("/api/platforms/fetch")
def api_platforms_fetch(req: PlatformFetchRequest):
    if req.platform == "chesscom":
        games, err = fetch_chesscom_games(req.username, limit=req.limit)
    else:
        games, err = fetch_lichess_games(req.username, limit=req.limit)
    if err:
        raise HTTPException(status_code=400, detail=err)
    return {"games": games}


@app.post("/api/platforms/report")
def api_platforms_report(req: PlatformReportRequest, authorization: Optional[str] = Header(default=None)):
    user, tok = _resolve_user(authorization)
    is_paid = _is_paid_user(user)
    cap = min(req.max_games, 10 if is_paid else 3)
    rep = build_weekly_report(
        req.games,
        sf_path=find_stockfish_binary(),
        max_games=cap,
    )
    if user and rep.get("top_blunders"):
        store.upsert_mistakes(user["id"], rep["top_blunders"], access_token=tok)
    return {"report": rep}


@app.get("/api/club/overview")
def api_club_overview(authorization: Optional[str] = Header(default=None)):
    user, tok = _resolve_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="יש להתחבר תחילה")
    club_id = user.get("club_id")
    if not club_id:
        return {"club_id": None, "overview": None}
    ov = store.get_club_overview(club_id, access_token=tok)
    return {"club_id": club_id, "overview": ov}


@app.post("/api/club/join")
def api_club_join(req: ClubJoinRequest, authorization: Optional[str] = Header(default=None)):
    user, tok = _resolve_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="יש להתחבר תחילה")
    club, err = store.join_club_by_code(user["id"], req.code, access_token=tok)
    if err:
        raise HTTPException(status_code=400, detail=err)
    fresh = store.get_profile(user["id"], access_token=tok) or user
    return {"club": club, "user": fresh}


@app.post("/api/club/create")
def api_club_create(req: ClubCreateRequest, authorization: Optional[str] = Header(default=None)):
    user, tok = _resolve_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="יש להתחבר תחילה")
    club, err = store.create_club(user["id"], req.name, max_students=req.max_students, access_token=tok)
    if err:
        raise HTTPException(status_code=400, detail=err)
    fresh = store.get_profile(user["id"], access_token=tok) or user
    return {"club": club, "user": fresh}


@app.post("/api/club/homework")
def api_club_homework(req: ClubHomeworkRequest, authorization: Optional[str] = Header(default=None)):
    user, tok = _resolve_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="יש להתחבר תחילה")
    try:
        b = chess.Board(req.fen.strip())
        mv = b.parse_san(req.best_san.strip())
        item = {
            "title": f"{req.motif.strip() or 'שיעורי בית'} ({datetime.date.today().strftime('%d.%m')})",
            "fen": b.fen(),
            "fen_before": b.fen(),
            "best_uci": mv.uci(),
            "best_san": b.san(mv),
            "motif": req.motif.strip() or "שיעורי בית",
            "drop_cp": 250,
        }
        cnt = store.assign_homework_to_club(req.club_id, item, target_user_id=req.target_user_id, access_token=tok)
        return {"assigned_count": cnt}
    except Exception:
        raise HTTPException(status_code=400, detail="FEN או מסע פתרון לא תקינים")


@app.get("/api/openings/courses")
def api_opening_courses():
    return {"courses": get_curated_opening_courses()}


@app.get("/api/openings/puzzles")
def api_opening_puzzles():
    return {"puzzles": OPENING_TACTICAL_PUZZLES}


@app.post("/api/openings/generate")
def api_opening_generate(req: OpeningGenerateRequest, authorization: Optional[str] = Header(default=None)):
    if not check_server_rate_limit():
        raise HTTPException(status_code=429, detail="יותר מדי בקשות בדקה האחרונה. נסה שוב בעוד מספר שניות.")

    user, tok = _resolve_user(authorization)
    personal_key = clean_api_key(req.user_gemini_api_key)
    is_paid = _is_paid_user(user)
    today_str = datetime.date.today().isoformat()

    if not (is_paid or personal_key):
        used = store.get_daily_usage(user["id"], today_str, access_token=tok) if user else req.guest_usage_count
        if used >= FREE_DAILY_LIMIT:
            raise HTTPException(status_code=402, detail="הגעת למכסה היומית החינמית. שדרג ל-Pro או הדבק מפתח Gemini אישי בהגדרות.")

    system_gemini_key = get_secret("GEMINI_API_KEY") if _can_use_system_gemini(user) else ""
    effective_key = personal_key or system_gemini_key
    effective_ai_mode = "gemini" if (req.ai_engine_mode == "gemini" or (is_paid and effective_key) or personal_key) else "free"

    course, err = generate_ai_opening_course(
        req.opening_name.strip()[:80],
        side="b" if req.side == "b" else "w",
        skill_level=req.skill_level,
        ai_engine_mode=effective_ai_mode,
        gemini_api_key=effective_key,
    )
    if err or not course:
        raise HTTPException(status_code=400, detail=err or "לא ניתן ליצור עץ לפתיחה זו כרגע.")

    if user:
        store.increment_daily_usage(user["id"], today_str, access_token=tok)
    return {"course": course}


if os.path.isdir(WEB_DIST_DIR):
    assets_dir = os.path.join(WEB_DIST_DIR, "assets")
    if os.path.isdir(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="web_assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = os.path.join(WEB_DIST_DIR, full_path)
        if full_path and os.path.isfile(candidate):
            return FileResponse(candidate)
        return FileResponse(os.path.join(WEB_DIST_DIR, "index.html"))


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("api_server:app", host="0.0.0.0", port=int(os.getenv("PORT", "8000")), reload=True)
