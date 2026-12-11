import os
import io
import re
import json
import time
import shutil
import datetime
import base64
import requests
import chess
import chess.pgn
import chess.engine
import streamlit as st
import streamlit.components.v1 as components
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
LOCAL_DIR = os.path.expanduser("~/chess_coach")

def resolve_asset(rel_name):
    p1 = os.path.join(BASE_DIR, rel_name)
    if os.path.exists(p1):
        return p1
    p2 = os.path.join(LOCAL_DIR, rel_name)
    return p2

def clean_api_key(raw_val):
    if not raw_val:
        return ""
    s = str(raw_val).strip().strip('"').strip("'").strip("“").strip("”")
    return "".join(ch for ch in s if ord(ch) < 128 and not ch.isspace())

def get_secret(name):
    val = os.getenv(name)
    if not val:
        try:
            val = st.secrets.get(name)
        except Exception:
            val = None
    return clean_api_key(val)

icon_path = resolve_asset("icon.png")
page_icon = icon_path if os.path.exists(icon_path) else "♔"

st.set_page_config(
    page_title="RUBINSTEIN | מאמן שחמט אישי",
    page_icon=page_icon,
    layout="wide",
    initial_sidebar_state="collapsed"
)

board_component = components.declare_component(
    "rubinstein_board",
    path=resolve_asset("board_comp")
)

def get_base64_image(image_path):
    if image_path and os.path.exists(image_path):
        with open(image_path, "rb") as img_file:
            return base64.b64encode(img_file.read()).decode()
    return None

hero_b64 = get_base64_image(resolve_asset("hero.png"))

css_styles = """
<style>
@import url('https://fonts.googleapis.com/css2?family=Assistant:wght@400;600;700;800&family=Frank+Ruhl+Libre:wght@700;900&family=JetBrains+Mono:wght@400;600&display=swap');

:root {
    --bg-canvas: #F8FAFC;
    --bg-surface: #FFFFFF;
    --bg-subtle: #F1F5F9;
    --ink-primary: #0F172A;
    --ink-secondary: #64748B;
    --accent-primary: #4F46E5;
    --accent-hover: #4338CA;
    --border-hairline: rgba(15, 23, 42, 0.08);
}

html, body, [class*="css"], .stApp {
    font-family: 'Assistant', -apple-system, BlinkMacSystemFont, sans-serif !important;
    color: var(--ink-primary) !important;
}

.stApp {
    background-color: var(--bg-canvas) !important;
    background-image: radial-gradient(ellipse 80% 45% at 50% -10%, rgba(79, 70, 229, 0.06), transparent) !important;
}

header[data-testid="stHeader"] {
    background: transparent !important;
    height: 2rem !important;
}

.block-container {
    padding-top: 2.6rem !important;
    padding-bottom: 4rem !important;
    padding-left: 2.4rem !important;
    padding-right: 2.4rem !important;
    max-width: 1320px !important;
}

[data-testid="stMarkdownContainer"],
[data-testid="stMarkdownContainer"] p,
[data-testid="stMarkdownContainer"] li,
[data-testid="stMarkdownContainer"] ul,
[data-testid="stMarkdownContainer"] ol,
[data-testid="stMarkdownContainer"] h1,
[data-testid="stMarkdownContainer"] h2,
[data-testid="stMarkdownContainer"] h3,
[data-testid="stMarkdownContainer"] h4 {
    direction: rtl !important;
    text-align: right !important;
    unicode-bidi: isolate !important;
    line-height: 1.75 !important;
    color: var(--ink-primary) !important;
    max-width: 72ch;
}

[data-testid="stMarkdownContainer"] p,
[data-testid="stMarkdownContainer"] li {
    font-size: 1.02rem !important;
}

[data-testid="stMarkdownContainer"] h3 {
    font-family: 'Assistant', sans-serif !important;
    font-weight: 800 !important;
    font-size: 1.2rem !important;
    color: var(--ink-primary) !important;
    border-bottom: 1px solid var(--border-hairline);
    padding-bottom: 6px;
    margin-top: 20px !important;
}

[data-testid="stMarkdownContainer"] code {
    direction: ltr !important;
    unicode-bidi: embed !important;
    display: inline-block !important;
    font-family: 'JetBrains Mono', monospace !important;
    background-color: #EEF2F6 !important;
    color: #0F172A !important;
    border: 1px solid var(--border-hairline) !important;
    border-radius: 6px !important;
    padding: 1px 7px !important;
    font-size: 0.85rem !important;
    margin: 0 3px !important;
}

.studio-hero {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background-color: var(--bg-surface);
    border: 1px solid var(--border-hairline);
    border-radius: 20px;
    padding: 22px 30px;
    margin-bottom: 28px;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.03), 0 12px 32px -4px rgba(15, 23, 42, 0.04);
    direction: rtl;
    color: var(--ink-primary);
}

.studio-brand {
    display: flex;
    align-items: center;
    gap: 18px;
}

.studio-avatar {
    width: 48px;
    height: 48px;
    border-radius: 12px;
    object-fit: cover;
    border: 1px solid var(--border-hairline);
}

.studio-title {
    font-family: 'Assistant', sans-serif;
    font-size: 1.65rem;
    font-weight: 800;
    letter-spacing: -0.025em;
    color: var(--ink-primary);
    line-height: 1.2;
}

.studio-subtitle {
    font-size: 0.96rem;
    color: var(--ink-secondary);
    margin-top: 4px;
}

.studio-pill {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--accent-primary);
    background: #EEF2FF;
    border: 1px solid #E0E7FF;
    padding: 6px 14px;
    border-radius: 999px;
    direction: ltr;
    white-space: nowrap;
}

[data-testid="stColumn"] {
    background-color: var(--bg-surface) !important;
    border: 1px solid var(--border-hairline) !important;
    border-radius: 20px !important;
    padding: 28px 30px !important;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.03), 0 14px 36px -6px rgba(15, 23, 42, 0.05) !important;
}

[data-testid="stColumn"] [data-testid="stColumn"] {
    background-color: transparent !important;
    border: none !important;
    border-radius: 0 !important;
    padding: 0 !important;
    box-shadow: none !important;
}

.panel-heading {
    font-family: 'Assistant', sans-serif;
    font-size: 1.02rem;
    font-weight: 800;
    color: var(--ink-primary);
    padding-bottom: 10px;
    margin-bottom: 14px;
    border-bottom: 1px solid var(--border-hairline);
    display: flex;
    justify-content: space-between;
    align-items: center;
    direction: rtl;
}

.panel-meta {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--ink-secondary);
    background: #F1F5F9;
    padding: 3px 9px;
    border-radius: 999px;
    direction: ltr;
}

[data-testid="stChatMessage"] {
    background-color: #F8FAFC !important;
    border: 1px solid var(--border-hairline) !important;
    border-right: 4px solid var(--accent-primary) !important;
    border-radius: 12px !important;
    padding: 14px 18px !important;
    margin-bottom: 10px !important;
    box-shadow: none !important;
}

label, .stTextInput label, .stTextArea label {
    direction: rtl !important;
    text-align: right !important;
    width: 100% !important;
    display: block !important;
    font-family: 'Assistant', sans-serif !important;
    font-weight: 700 !important;
    font-size: 0.93rem !important;
    color: var(--ink-primary) !important;
    margin-bottom: 6px !important;
}

[data-testid="stFileUploaderDropzone"] {
    background-color: #F8FAFC !important;
    border: 1px dashed #CBD5E1 !important;
    border-radius: 12px !important;
    padding: 12px 14px !important;
}

textarea {
    direction: rtl !important;
    text-align: right !important;
    unicode-bidi: plaintext !important;
    font-family: 'Assistant', sans-serif !important;
    font-size: 1rem !important;
    line-height: 1.6 !important;
    background-color: #F8FAFC !important;
    color: var(--ink-primary) !important;
    border: 1px solid #CBD5E1 !important;
    border-radius: 12px !important;
    padding: 12px 14px !important;
    box-shadow: none !important;
}

textarea:focus {
    background-color: #FFFFFF !important;
    border-color: var(--accent-primary) !important;
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14) !important;
}

button:focus-visible, textarea:focus-visible, input:focus-visible, select:focus-visible, [data-testid="stExpander"] summary:focus-visible {
    outline: 2px solid var(--accent-primary) !important;
    outline-offset: 2px !important;
}

[data-testid="stHorizontalBlock"] {
    gap: 10px !important;
}

div.stButton > button[kind="primary"] {
    background: var(--accent-primary) !important;
    color: #FFFFFF !important;
    border: none !important;
    border-radius: 12px !important;
    width: 100% !important;
    min-height: 46px !important;
    padding: 0.75rem 1.3rem !important;
    margin-top: 10px !important;
    box-shadow: 0 2px 8px rgba(79, 70, 229, 0.24) !important;
    transition: background-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease !important;
}

div.stButton > button[kind="primary"] p {
    color: #FFFFFF !important;
    font-weight: 700 !important;
    font-size: 0.98rem !important;
}

div.stButton > button[kind="primary"]:hover {
    background: var(--accent-hover) !important;
    transform: translateY(-1px) !important;
    box-shadow: 0 6px 16px rgba(79, 70, 229, 0.28) !important;
}

div.stButton > button[kind="secondary"], div.stDownloadButton > button {
    background-color: #FFFFFF !important;
    color: var(--ink-primary) !important;
    border: 1px solid #E2E8F0 !important;
    border-radius: 12px !important;
    width: 100% !important;
    min-height: 44px !important;
    padding: 0.65rem 1.1rem !important;
    margin-top: 10px !important;
    transition: background-color 0.15s ease, border-color 0.15s ease !important;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03) !important;
}

div.stButton > button[kind="secondary"] p, div.stDownloadButton > button p {
    color: #334155 !important;
    font-family: 'Assistant', sans-serif !important;
    font-weight: 600 !important;
    font-size: 0.93rem !important;
    text-align: center !important;
    margin: 0 !important;
}

div.stButton > button[kind="secondary"]:hover, div.stDownloadButton > button:hover {
    background-color: #F8FAFC !important;
    border-color: #CBD5E1 !important;
}

div.stButton > button[kind="secondary"]:hover p {
    color: var(--ink-primary) !important;
}

.pv-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: #F8FAFC;
    border: 1px solid var(--border-hairline);
    border-radius: 12px;
    padding: 10px 14px;
    margin-bottom: 8px;
    direction: ltr;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.84rem;
    gap: 10px;
}

.score-badge {
    background-color: #E2E8F0;
    color: var(--ink-primary);
    border-radius: 8px;
    padding: 3px 10px;
    font-weight: 700;
    font-size: 0.8rem;
    min-width: 56px;
    text-align: center;
}

.score-badge-top {
    background-color: var(--accent-primary);
    color: #FFFFFF;
    border-radius: 8px;
    padding: 3px 10px;
    font-weight: 700;
    font-size: 0.8rem;
    min-width: 56px;
    text-align: center;
}

.quick-prompts-label {
    font-family: 'Assistant', sans-serif;
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--ink-secondary);
    margin-top: 10px;
    margin-bottom: 2px;
    direction: rtl;
    text-align: right;
}

#MainMenu, footer, header {visibility: hidden;}
@media (max-width: 768px) {
    html, body, .stApp { overflow-x: hidden !important; }
    .block-container { padding-left: 0.75rem !important; padding-right: 0.75rem !important; padding-top: 0.6rem !important; padding-bottom: 2rem !important; }
    .studio-hero { flex-direction: column; align-items: flex-start; gap: 10px; padding: 14px 16px; margin-bottom: 14px; }
    .studio-title { font-size: 1.25rem; }
    .studio-subtitle { font-size: 0.84rem; }
    [data-testid="stColumn"] { padding: 14px 14px !important; }
    .panel-heading { font-size: 0.92rem; margin-bottom: 10px; }
    .pv-row { font-size: 0.78rem; padding: 8px 10px; }
    [data-testid="stMarkdownContainer"] p, [data-testid="stMarkdownContainer"] li { font-size: 0.96rem !important; line-height: 1.72 !important; }
}
@media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
    }
    div.stButton > button[kind="primary"]:hover {
        transform: none !important;
    }
}
</style>
"""
st.markdown(css_styles, unsafe_allow_html=True)

avatar_html = f'<img class="studio-avatar" src="data:image/png;base64,{hero_b64}" alt="Rubinstein" />' if hero_b64 else ''
header_html = f'<div class="studio-hero"><div class="studio-brand">{avatar_html}<div><div class="studio-title">רובינשטיין — מאמן השחמט האישי</div><div class="studio-subtitle">ניתוח עמדות בזמן אמת, איתור טעויות גסות ובניית תוכניות משחק</div></div></div><div class="studio-pill">Stockfish + Gemini</div></div>'
st.markdown(header_html, unsafe_allow_html=True)

START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
if "current_fen" not in st.session_state:
    st.session_state.current_fen = START_FEN
if "current_pgn" not in st.session_state:
    st.session_state.current_pgn = ""
if "chat_messages" not in st.session_state:
    st.session_state.chat_messages = []
if "board_sync_nonce" not in st.session_state:
    st.session_state.board_sync_nonce = 0
if "fen_box_nonce" not in st.session_state:
    st.session_state.fen_box_nonce = 0
if "prompt_box_nonce" not in st.session_state:
    st.session_state.prompt_box_nonce = 0
if "fen_error_msg" not in st.session_state:
    st.session_state.fen_error_msg = ""
if "chesscom_games" not in st.session_state:
    st.session_state.chesscom_games = []
if "chesscom_error" not in st.session_state:
    st.session_state.chesscom_error = ""
if "loaded_game_fens" not in st.session_state:
    st.session_state.loaded_game_fens = []
if "loaded_game_ply" not in st.session_state:
    st.session_state.loaded_game_ply = 0
SAVED_GAMES_FILE = os.path.join(BASE_DIR, "saved_games.json")

def load_saved_games():
    try:
        if os.path.exists(SAVED_GAMES_FILE):
            with open(SAVED_GAMES_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, list):
                    return data
    except Exception:
        pass
    return []

def persist_saved_games(games_list):
    try:
        with open(SAVED_GAMES_FILE, "w", encoding="utf-8") as f:
            json.dump(games_list[:50], f, ensure_ascii=False, indent=2)
    except Exception:
        pass

if "saved_games" not in st.session_state:
    st.session_state.saved_games = load_saved_games()

def parse_position_input(raw_text):
    text = raw_text.strip()
    if not text:
        return None, None, "נא להדביק מחרוזת FEN או מהלכי PGN."
    try:
        b = chess.Board(" ".join(text.split()))
        return b.fen(), "", None
    except ValueError:
        pass

    candidates = [text]
    stripped_headers = re.sub(r'\[[^\]]*\]', ' ', text).strip()
    if stripped_headers and stripped_headers != text:
        candidates.append(stripped_headers)

    for cand in candidates:
        try:
            game = chess.pgn.read_game(io.StringIO(cand))
            if game is not None:
                b = game.board()
                moves_parts = []
                for m in game.mainline_moves():
                    if b.turn == chess.WHITE:
                        moves_parts.append(f"{b.fullmove_number}.{b.san(m)}")
                    else:
                        if not moves_parts:
                            moves_parts.append(f"{b.fullmove_number}...{b.san(m)}")
                        else:
                            moves_parts.append(b.san(m))
                    b.push(m)
                if moves_parts:
                    return b.fen(), " ".join(moves_parts), None
        except Exception:
            pass

    return None, None, "הטקסט שהודבק אינו FEN או PGN תקין. בדוק שלא חסרים תווים בסוף."

def build_positions_from_pgn(raw_text):
    text = raw_text.strip()
    candidates = [text, re.sub(r'\[[^\]]*\]', ' ', text).strip()]
    for cand in candidates:
        if not cand:
            continue
        try:
            game = chess.pgn.read_game(io.StringIO(cand))
            if game is not None:
                b = game.board()
                positions = [(b.fen(), "עמדת פתיחה")]
                for m in game.mainline_moves():
                    dot = "." if b.turn == chess.WHITE else "..."
                    move_num = b.fullmove_number
                    san = b.san(m)
                    b.push(m)
                    positions.append((b.fen(), f"{move_num}{dot} {san}"))
                if len(positions) > 1:
                    return positions
        except Exception:
            pass
    return []

def is_transient_503_or_overload(err_str):
    low = err_str.lower()
    return any(token in low for token in ["503", "unavailable", "overloaded", "resource_exhausted", "429", "deadline"])

def describe_board_explicitly(fen):
    try:
        b = chess.Board(fen)
    except Exception:
        return "עמדת FEN לא תקינה"

    piece_names = {
        chess.PAWN: "רגלי",
        chess.KNIGHT: "פרש",
        chess.BISHOP: "רץ",
        chess.ROOK: "צריח",
        chess.QUEEN: "מלכה",
        chess.KING: "מלך"
    }
    white_pieces = []
    black_pieces = []
    for sq in chess.SQUARES:
        p = b.piece_at(sq)
        if p:
            sq_name = chess.square_name(sq)
            desc = f"{piece_names[p.piece_type]} ב-{sq_name}"
            if p.color == chess.WHITE:
                white_pieces.append(desc)
            else:
                black_pieces.append(desc)

    turn_str = "הלבן" if b.turn == chess.WHITE else "השחור"
    legal_moves = [b.san(m) for m in b.legal_moves]
    return (
        f"תור לשחק: {turn_str}.\n"
        f"כלים לבנים על הלוח כרגע ({len(white_pieces)}): {', '.join(white_pieces)}.\n"
        f"כלים שחורים על הלוח כרגע ({len(black_pieces)}): {', '.join(black_pieces)}.\n"
        f"מהלכים חוקיים אפשריים כעת: {', '.join(legal_moves[:30])}."
    )

def uci_line_to_san(fen, uci_moves_str):
    try:
        b = chess.Board(fen)
        san_moves = []
        for uci in uci_moves_str.split()[:8]:
            move = chess.Move.from_uci(uci)
            if move in b.legal_moves:
                prefix = f"{b.fullmove_number}." if b.turn == chess.WHITE else (f"{b.fullmove_number}..." if not san_moves else "")
                san_moves.append(f"{prefix}{b.san(move)}")
                b.push(move)
            else:
                break
        return " ".join(san_moves) if san_moves else uci_moves_str
    except Exception:
        return uci_moves_str

def get_lichess_eval(fen):
    token = get_secret("LICHESS_TOKEN")
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    url = "https://lichess.org/api/cloud-eval"
    params = {"fen": fen, "multiPv": 3}
    try:
        res = requests.get(url, headers=headers, params=params, timeout=8)
        if res.status_code == 200:
            return res.json()
    except Exception:
        pass
    return None

def find_stockfish_binary():
    for candidate in [
        shutil.which("stockfish"),
        "/usr/games/stockfish",
        "/usr/local/bin/stockfish",
        "/opt/homebrew/bin/stockfish"
    ]:
        if candidate and os.path.exists(candidate):
            return candidate
    return None

def get_local_stockfish_eval(fen, time_sec=0.3):
    sf_path = find_stockfish_binary()
    if not sf_path:
        return None
    try:
        board = chess.Board(fen)
        with chess.engine.SimpleEngine.popen_uci(sf_path) as engine:
            info_list = engine.analyse(board, chess.engine.Limit(time=time_sec), multipv=3)
            if not isinstance(info_list, list):
                info_list = [info_list]
            pvs = []
            max_depth = 0
            for item in info_list:
                pv_moves = [m.uci() for m in item.get("pv", [])]
                if not pv_moves:
                    continue
                score = item.get("score")
                pv_entry = {"moves": " ".join(pv_moves)}
                if score:
                    w_score = score.white()
                    if w_score.is_mate():
                        pv_entry["mate"] = w_score.mate()
                    else:
                        pv_entry["cp"] = w_score.score()
                max_depth = max(max_depth, item.get("depth", 0))
                pvs.append(pv_entry)
            if pvs:
                return {"depth": max_depth or "SF", "pvs": pvs}
    except Exception:
        pass
    return None

def get_engine_eval(fen):
    cloud = get_lichess_eval(fen)
    if cloud and cloud.get("pvs"):
        return cloud
    return get_local_stockfish_eval(fen)

def find_pgn_blunders(pgn_text, max_plies=40):
    sf_path = find_stockfish_binary()
    if not sf_path or not pgn_text:
        return ""
    try:
        game = chess.pgn.read_game(io.StringIO(pgn_text))
        if game is None:
            return ""
        board = game.board()
        moves = list(game.mainline_moves())
        if not moves:
            return ""
        start_idx = max(0, len(moves) - max_plies)
        for m in moves[:start_idx]:
            board.push(m)
        swings = []
        with chess.engine.SimpleEngine.popen_uci(sf_path) as engine:
            prev_info = engine.analyse(board, chess.engine.Limit(time=0.08))
            prev_cp = prev_info["score"].white().score(mate_score=10000)
            best_prev = prev_info.get("pv", [None])[0]
            for m in moves[start_idx:]:
                mover_is_white = (board.turn == chess.WHITE)
                move_num = board.fullmove_number
                dot = "." if mover_is_white else "..."
                san = board.san(m)
                best_san = board.san(best_prev) if (best_prev and best_prev in board.legal_moves) else ""
                board.push(m)
                cur_info = engine.analyse(board, chess.engine.Limit(time=0.08))
                cur_cp = cur_info["score"].white().score(mate_score=10000)
                if prev_cp is not None and cur_cp is not None:
                    drop = (prev_cp - cur_cp) if mover_is_white else (cur_cp - prev_cp)
                    if drop >= 120:
                        swings.append((drop, f"{move_num}{dot} {san}", prev_cp / 100, cur_cp / 100, best_san))
                prev_cp = cur_cp
                best_prev = cur_info.get("pv", [None])[0]
        swings.sort(key=lambda x: x[0], reverse=True)
        if not swings:
            return "בדיקת Stockfish לא מצאה נפילת ציון חדה מעל 1.2 רגלים במהלך המשחק."
        lines = []
        for _, mv_lbl, before_sc, after_sc, alt_san in swings[:3]:
            alt_txt = f" (המסע המומלץ היה `{alt_san}`)" if alt_san else ""
            lines.append(f"- `{mv_lbl}`: הציון זז מ-{before_sc:+.2f} ל-{after_sc:+.2f}{alt_txt}")
        return "\n".join(lines)
    except Exception:
        return ""

col_board_side, col_coach_side = st.columns([1.05, 1.25], gap="large")

eval_data = get_engine_eval(st.session_state.current_fen)

white_bar_pct = 50
eval_display_str = "0.0"
formatted_pvs = []
top_best_uci = ""

if eval_data and "pvs" in eval_data and len(eval_data["pvs"]) > 0:
    top_pv = eval_data["pvs"][0]
    pv_tokens = top_pv.get("moves", "").split()
    if pv_tokens:
        top_best_uci = pv_tokens[0]
    if "cp" in top_pv:
        cp = top_pv["cp"]
        eval_display_str = f"{cp/100:+.2f}"
        white_bar_pct = max(5, min(95, int(50 + (cp / 15))))
    elif "mate" in top_pv:
        m = top_pv["mate"]
        eval_display_str = f"M{m}"
        white_bar_pct = 98 if m > 0 else 2

    for idx, pv in enumerate(eval_data["pvs"][:3]):
        if "cp" in pv:
            sc = pv["cp"] / 100
            sc_str = f"{sc:+.2f}"
        elif "mate" in pv:
            sc_str = f"M{pv['mate']}"
        else:
            sc_str = "0.00"
        san_line = uci_line_to_san(st.session_state.current_fen, pv.get("moves", ""))
        formatted_pvs.append((sc_str, san_line, idx == 0))

with col_board_side:
    st.markdown("""
    <div class="panel-heading">
        <span>לוח ניתוח</span>
        <span class="panel-meta">Live Sync</span>
    </div>
    """, unsafe_allow_html=True)

    dynamic_board_key = f"rubinstein_board_{st.session_state.board_sync_nonce}"
    pgn_pos_payload = [{"fen": f, "label": lbl} for f, lbl in st.session_state.loaded_game_fens] if st.session_state.loaded_game_fens else []
    board_state = board_component(
        fen=st.session_state.current_fen,
        white_pct=white_bar_pct,
        eval_str=eval_display_str,
        best_move=top_best_uci,
        pgn_positions=pgn_pos_payload,
        active_ply=st.session_state.loaded_game_ply,
        sync_nonce=st.session_state.board_sync_nonce,
        key=dynamic_board_key,
        height=620
    )

    if isinstance(board_state, dict) and "fen" in board_state:
        new_board_fen = board_state["fen"]
        new_positions = board_state.get("positions")
        positions_changed = False
        if isinstance(new_positions, list) and len(new_positions) > 0:
            parsed_positions = [
                (item["fen"], item.get("label", f"#{i}"))
                for i, item in enumerate(new_positions)
                if isinstance(item, dict) and item.get("fen")
            ]
            if parsed_positions and parsed_positions != st.session_state.loaded_game_fens:
                st.session_state.loaded_game_fens = parsed_positions
                positions_changed = True
        new_ply = board_state.get("ply")
        ply_changed = False
        if isinstance(new_ply, int) and st.session_state.loaded_game_fens:
            clamped_ply = max(0, min(len(st.session_state.loaded_game_fens) - 1, new_ply))
            if clamped_ply != st.session_state.loaded_game_ply:
                st.session_state.loaded_game_ply = clamped_ply
                ply_changed = True
        if (new_board_fen and new_board_fen != st.session_state.current_fen) or positions_changed or ply_changed:
            if new_board_fen:
                st.session_state.current_fen = new_board_fen
            st.session_state.fen_error_msg = ""
            st.session_state.current_pgn = board_state.get("pgn", "")
            st.session_state.fen_box_nonce += 1
            st.rerun()

    quick_prompts = [
        ("qp_blunder", "למה המסע הזה היה טעות?"),
        ("qp_plan", "מה התוכנית שלי מכאן?"),
        ("qp_best_move", "איזה מסע הייתי צריך לשחק?"),
    ]
    quick_prompt_clicked = ""
    st.markdown('<div class="quick-prompts-label">שאלות מהירות לעמדה</div>', unsafe_allow_html=True)
    qp_cols = st.columns(len(quick_prompts), gap="small")
    for qp_col, (qp_key, qp_text) in zip(qp_cols, quick_prompts):
        with qp_col:
            if st.button(qp_text, key=qp_key, use_container_width=True):
                quick_prompt_clicked = qp_text

    depth_val = eval_data.get("depth", "LIVE") if eval_data else "AI"
    st.markdown(f"""
    <div class="panel-heading" style="margin-top:16px;">
        <span>קווי מנוע מובילים</span>
        <span class="panel-meta">Stockfish · Depth {depth_val}</span>
    </div>
    """, unsafe_allow_html=True)

    if formatted_pvs:
        for sc_str, san_line, is_top in formatted_pvs:
            tag_cls = "score-badge-top" if is_top else "score-badge"
            st.markdown(f"""
            <div class="pv-row">
                <span class="{tag_cls}">{sc_str}</span>
                <span style="color:#11161F;">{san_line}</span>
            </div>
            """, unsafe_allow_html=True)
    else:
        st.markdown("""
        <div class="pv-row">
            <span class="score-badge">Ready</span>
            <span style="color:#525D70; font-family:'Assistant',sans-serif;">העמדה מסונכרנת — שאל את המאמן מימין</span>
        </div>
        """, unsafe_allow_html=True)

    st.markdown("""
    <div class="panel-heading" style="margin-top:16px;">
        <span>רשימת המסעים על הלוח</span>
        <span class="panel-meta">PGN</span>
    </div>
    """, unsafe_allow_html=True)

    if st.session_state.current_pgn:
        st.code(st.session_state.current_pgn, language=None)
        if st.button("שמור רצף מסעים לניתוח"):
            ts = datetime.datetime.now().strftime("%d.%m %H:%M")
            entry = {
                "title": f"משחק מתאריך {ts}",
                "pgn": st.session_state.current_pgn,
                "fen": st.session_state.current_fen
            }
            if not any(g["pgn"] == entry["pgn"] for g in st.session_state.saved_games):
                st.session_state.saved_games.insert(0, entry)
                persist_saved_games(st.session_state.saved_games)
            st.success("רשימת המסעים נשמרה! תוכל לנתח אותה עכשיו או לטעון בהמשך.")
    else:
        st.caption("בצע מסעים על הלוח — הרשימה תירשם כאן אוטומטית.")

    if st.session_state.saved_games:
        with st.expander(f"משחקים שמורים ({len(st.session_state.saved_games)})", expanded=False):
            sel_saved = st.selectbox(
                "בחר משחק שמור:",
                options=range(len(st.session_state.saved_games)),
                format_func=lambda i: st.session_state.saved_games[i]["title"],
                key="saved_game_select"
            )
            if st.button("טען משחק שמור ללוח"):
                chosen = st.session_state.saved_games[sel_saved]
                st.session_state.current_fen = chosen["fen"]
                st.session_state.current_pgn = chosen["pgn"]
                positions = build_positions_from_pgn(chosen["pgn"]) if chosen.get("pgn") else []
                st.session_state.loaded_game_fens = positions
                st.session_state.loaded_game_ply = len(positions) - 1 if positions else 0
                st.session_state.fen_error_msg = ""
                st.session_state.board_sync_nonce += 1
                st.session_state.fen_box_nonce += 1
                st.rerun()
            st.download_button(
                "ייצא משחקים שמורים (JSON)",
                data=json.dumps(st.session_state.saved_games, ensure_ascii=False, indent=2),
                file_name="rubinstein_saved_games.json",
                mime="application/json"
            )

with col_coach_side:
    st.markdown("""
    <div class="panel-heading">
        <span>שיחה וניתוח עם המאמן</span>
        <span class="panel-meta">Coach</span>
    </div>
    """, unsafe_allow_html=True)

    if st.session_state.loaded_game_fens and len(st.session_state.loaded_game_fens) > 1:
        max_ply = len(st.session_state.loaded_game_fens) - 1
        cur_ply = min(st.session_state.loaded_game_ply, max_ply)
        new_ply = st.slider(
            f"ניווט במהלך המשחק ({st.session_state.loaded_game_fens[cur_ply][1]}):",
            min_value=0,
            max_value=max_ply,
            value=cur_ply,
            key="pgn_ply_slider"
        )
        if new_ply != cur_ply:
            st.session_state.loaded_game_ply = new_ply
            st.session_state.current_fen = st.session_state.loaded_game_fens[new_ply][0]
            st.session_state.fen_box_nonce += 1
            st.rerun()

    if st.session_state.chat_messages:
        for idx, msg in enumerate(st.session_state.chat_messages):
            if msg["role"] == "user":
                with st.chat_message("user"):
                    st.write(msg["content"])
                    if msg.get("fen"):
                        st.caption(f"FEN: {msg['fen']}")
            else:
                with st.chat_message("assistant"):
                    st.markdown(msg["content"])
    else:
        st.caption("השיחה פתוחה — הזז כלים על הלוח משמאל, כתוב למאמן כאן או לחץ על שליחה לניתוח מקיף.")

    prompt_widget_key = f"user_chat_input_{st.session_state.prompt_box_nonce}"
    user_question = st.text_area(
        "כתוב למאמן (שאלת המשך או ניתוח עמדה):",
        height=96,
        key=prompt_widget_key,
        placeholder="לדוגמה: מה התוכנית הטובה ביותר ללבן כאן? למה כדאי לשחק g4?"
    )

    col_btn_send, col_btn_blunder = st.columns([1, 1], gap="small")
    with col_btn_send:
        send_btn = st.button("שלח למאמן / נתח עמדה", type="primary", use_container_width=True)
    with col_btn_blunder:
        blunder_btn = st.button("נתח טעויות גסות וחולשות היריב", use_container_width=True)

    with st.expander("טעינת משחק או עמדה (FEN / PGN / קובץ)", expanded=False):
        fen_widget_key = f"fen_input_box_{st.session_state.fen_box_nonce}"
        pasted_val = st.text_area(
            "הדבק עמדת FEN או PGN מלא:",
            value=st.session_state.current_fen,
            height=82,
            key=fen_widget_key,
            placeholder="הדבק כאן מחרוזת FEN או PGN מלא (כולל כותרות ומהלכים)..."
        )

        if st.button("טען FEN / PGN ללוח", use_container_width=True) or (pasted_val.strip() and pasted_val.strip() != st.session_state.current_fen):
            parsed_fen, parsed_pgn, err_msg = parse_position_input(pasted_val)
            if err_msg:
                st.session_state.fen_error_msg = err_msg
            elif parsed_fen:
                st.session_state.fen_error_msg = ""
                st.session_state.current_fen = parsed_fen
                st.session_state.current_pgn = parsed_pgn or ""
                positions = build_positions_from_pgn(pasted_val) if parsed_pgn else []
                st.session_state.loaded_game_fens = positions
                st.session_state.loaded_game_ply = len(positions) - 1 if positions else 0
                st.session_state.board_sync_nonce += 1
                st.session_state.fen_box_nonce += 1
                st.rerun()

        uploaded_pgn = st.file_uploader("או העלה קובץ PGN (.pgn / .txt):", type=["pgn", "txt"], key="pgn_file_uploader")
        if uploaded_pgn is not None:
            file_sig = f"{uploaded_pgn.name}_{uploaded_pgn.size}"
            if st.session_state.get("last_uploaded_pgn_sig") != file_sig:
                raw_pgn_bytes = uploaded_pgn.read().decode("utf-8", errors="ignore")
                parsed_fen, parsed_pgn, err_msg = parse_position_input(raw_pgn_bytes)
                st.session_state.last_uploaded_pgn_sig = file_sig
                if err_msg:
                    st.session_state.fen_error_msg = err_msg
                elif parsed_fen:
                    st.session_state.fen_error_msg = ""
                    st.session_state.current_fen = parsed_fen
                    st.session_state.current_pgn = parsed_pgn or ""
                    positions = build_positions_from_pgn(raw_pgn_bytes) if parsed_pgn else []
                    st.session_state.loaded_game_fens = positions
                    st.session_state.loaded_game_ply = len(positions) - 1 if positions else 0
                    st.session_state.board_sync_nonce += 1
                    st.session_state.fen_box_nonce += 1
                    st.rerun()

    if st.session_state.fen_error_msg:
        st.error(st.session_state.fen_error_msg)

    col_reset_b, col_clear_chat_b = st.columns([1, 1], gap="small")
    with col_reset_b:
        if st.button("אפס לעמדת פתיחה", use_container_width=True):
            st.session_state.current_fen = START_FEN
            st.session_state.fen_error_msg = ""
            st.session_state.current_pgn = ""
            st.session_state.loaded_game_fens = []
            st.session_state.loaded_game_ply = 0
            st.session_state.board_sync_nonce += 1
            st.session_state.fen_box_nonce += 1
            st.rerun()
    with col_clear_chat_b:
        if st.button("נקה היסטוריית צ׳אט", use_container_width=True):
            st.session_state.chat_messages = []
            st.rerun()

    if send_btn or blunder_btn or quick_prompt_clicked:
        clean_q = quick_prompt_clicked if quick_prompt_clicked else (user_question.strip() if user_question else "")
        if blunder_btn:
            display_q = clean_q if clean_q else "ניתוח טעויות גסות מרשימת המסעים, חולשות וחוזקות היריב, ואיך לשנות את המצב"
        else:
            display_q = clean_q if clean_q else "ניתוח אסטרטגי וטקטי מקיף של העמדה הנוכחית על הלוח"

        st.session_state.chat_messages.append({
            "role": "user",
            "content": display_q,
            "fen": st.session_state.current_fen
        })

        status_placeholder = st.empty()
        with st.spinner("המאמן בודק את הכלים על הלוח ומגבש תשובה..."):
            api_key = get_secret("GEMINI_API_KEY")
            if not api_key:
                st.session_state.chat_messages.append({
                    "role": "assistant",
                    "content": "⚠️ לא נמצא מפתח API תקין בקובץ `.env` או ב-Secrets."
                })
            else:
                board_inventory = describe_board_explicitly(st.session_state.current_fen)
                engine_summary = "\n".join([f"- ציון {sc}: `{line}`" for sc, line, _ in formatted_pvs]) if formatted_pvs else "אין הערכת ענן לעמדה זו — חשב בעצמך בדייקנות"

                recent_history = st.session_state.chat_messages[-9:-1]
                history_lines = []
                for m_item in recent_history:
                    role_label = "המשתמש" if m_item["role"] == "user" else "המאמן"
                    clipped = m_item["content"][:1800]
                    history_lines.append(f"[{role_label}]: {clipped}")
                history_block = "\n\n".join(history_lines) if history_lines else "אין הודעות קודמות בשיחה זו."

                is_followup = len(recent_history) > 0 and bool(clean_q) and not blunder_btn
                if blunder_btn:
                    engine_blunders = find_pgn_blunders(st.session_state.current_pgn)
                    blunder_hint = f"\n\nממצאי מנוע Stockfish על קפיצות הציון החדות במשחק:\n{engine_blunders}\n" if engine_blunders else ""
                    task_instructions = f"""נתח את רצף המסעים שנשמר ואת העמדה הנוכחית על הלוח, וכתוב דו״ח ברור בעברית הכולל 4 חלקים:{blunder_hint}
### 1. היכן הייתה הטעות הגסה (Blunder) ולמה
זהה מתוך רצף המסעים (ובהתבסס על ממצאי המנוע אם סופקו) איזה מסע (או מסעים) היה טעות גסה או שגיאה קריטית, הסבר בדיוק למה הוא הזיק (טקטית או אסטרטגית), ומה היה המסע הנכון לשחק במקומו.

### 2. החולשות של היריב
פרט את נקודות התורפה של היריב כרגע (מבנה רגלים, משבצות חלשות, מלך חשוף, כלים לא מוגנים או לא מפותחים).

### 3. החוזקות של היריב
מהם היתרונות והאיומים של היריב כרגע שאסור להתעלם מהם.

### 4. מה עלינו לעשות כדי לשנות את הסיטואציה וכיצד להתמודד
תוכנית פעולה מעשית: אילו כלים כדאי להחליף או לשמור, איך לנטרל את החוזקות של היריב, ואיך לתקוף את החולשות שלו או לשפר את המצב."""
                elif is_followup:
                    task_instructions = "ענה בצורה ממוקדת, ברורה ומעמיקה על שאלת ההמשך בהתייחס לשיחה ולעמדה שעל הלוח כעת, ובמידת הצורך פרט וריאציות מדויקות ותוכניות לשני הצדדים."
                else:
                    task_instructions = """כתוב דו״ח מסודר בעברית הכולל:
### 1. הערכת עמדה ותשובה ישירה לשאלה
מי עומד טוב יותר בעמדה ספציפית זו, מה גודל היתרון, ותשובה ישירה ומנומקת לשאלת המשתמש (אם נשאלה).

### 2. חולשות מבניות ונקודות תורפה
ניתוח מדויק של מבנה הרגלים, משבצות חלשות, ויחסי הכלים הקיימים כרגע על הלוח בלבד.

### 3. תוכניות משחק כלליות
* **תוכנית הלבן:** איך לפתח את שאר הכלים, לאן להצריח, והיכן לתקוף.
* **תוכנית השחור:** כיצד לפתח את אגף המלכה, איך להתמודד עם הלחץ במרכז ובאגף המלך, ומהן האפשרויות העיקריות שלו.

### 4. וריאציות מפתח ואיומים טקטיים
הסבר את הרעיון האסטרטגי והטקטי מאחורי המשכי המנוע המובילים והאיומים המיידיים בעמדה."""

                client = genai.Client(api_key=api_key)
                prompt = f"""אתה מאמן שחמט ברמת רב-אמן (Grandmaster) הכותב בעברית תקנית, עשירה, אלגנטית ומדויקת, ומנהל דו-שיח רציף עם התלמיד שלך.

כללי ברזל שאסור להפר לעולם:
1. הסתמך **אך ורק** על רשימת הכלים המדויקת שסופקה לך למטה עבור העמדה הנוכחית! אל תמציא שכלים הוחלפו או הוזזו אם הם מופיעים ברשימה.
2. כל מסע שחמט, קו וריאציה או סימון משבצת חייב להיות בכתיב אלגברי תקני (כמו `Bxf4`, `Nc6`, `O-O-O`, `g4`, `Qf3`) ועטוף בתוך גרש בודד (`backticks`). לעולם אל תכתוב כתיב מחשב כמו `d6f4` או `b8c6`.
3. שמור על המשכיות טבעית מול הודעות קודמות בשיחה, וענה ישירות על שאלת ההמשך או ההתלבטות של המשתמש.

היסטוריית השיחה האחרונה:
{history_block}

מפת הלוח המדויקת ברגע זה:
- FEN: {st.session_state.current_fen}
- רצף מהלכים שהוביל לעמדה: {st.session_state.current_pgn if st.session_state.current_pgn else 'לא צוין'}
{board_inventory}

קווי המנוע המובילים של Stockfish לעמדה זו:
{engine_summary}

הודעת המשתמש הנוכחית: {display_q}

{task_instructions}"""

                if is_followup:
                    models_to_try = ["gemini-3.5-flash-lite", "gemini-2.5-flash", "gemini-2.5-pro"]
                else:
                    models_to_try = ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-3.5-flash-lite"]
                success = False
                last_err = ""
                for m_name in models_to_try:
                    attempt = 0
                    max_attempts = 6
                    while attempt < max_attempts:
                        attempt += 1
                        try:
                            if "pro" in m_name:
                                response = client.models.generate_content(
                                    model=m_name,
                                    contents=prompt,
                                    config=types.GenerateContentConfig(
                                        thinking_config=types.ThinkingConfig(thinking_budget=4096)
                                    )
                                )
                            else:
                                response = client.models.generate_content(
                                    model=m_name,
                                    contents=prompt
                                )
                            st.session_state.chat_messages.append({
                                "role": "assistant",
                                "content": response.text
                            })
                            success = True
                            break
                        except Exception as e:
                            last_err = str(e)
                            if is_transient_503_or_overload(last_err) and attempt < max_attempts:
                                status_placeholder.info(f"שגיאת עומס זמנית (503) ב-{m_name} — מנסה שוב בעוד 2 שניות (ניסיון {attempt}/{max_attempts})...")
                                time.sleep(2)
                                continue
                            break
                    if success:
                        break
                status_placeholder.empty()
                if not success:
                    st.session_state.chat_messages.append({
                        "role": "assistant",
                        "content": f"⚠️ השרת עמוס כרגע, נסה לשלוח שוב בעוד מספר שניות. ({last_err})"
                    })

        st.session_state.prompt_box_nonce += 1
        st.rerun()

components.html("""
<script>
(function() {
  const doc = window.parent.document;
  function findButtonByText(text) {
    const btns = doc.querySelectorAll('button');
    for (const b of btns) {
      if (b.innerText && b.innerText.includes(text)) return b;
    }
    return null;
  }
  function bindEnter(ta, btnText) {
    if (!ta || ta.dataset.enterBound === '1') return;
    ta.dataset.enterBound = '1';
    ta.addEventListener('keydown', function(e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        ta.blur();
        setTimeout(function() {
          const btn = findButtonByText(btnText);
          if (btn) btn.click();
        }, 80);
      }
    });
  }
  function attachAll() {
    const textareas = doc.querySelectorAll('textarea');
    textareas.forEach(function(ta) {
      const label = ta.getAttribute('aria-label') || '';
      if (label.includes('FEN') || label.includes('PGN')) {
        bindEnter(ta, 'טען FEN / PGN ללוח');
      } else if (label.includes('כתוב למאמן')) {
        bindEnter(ta, 'שלח למאמן');
      }
    });
  }
  attachAll();
  const obs = new MutationObserver(attachAll);
  obs.observe(doc.body, { childList: true, subtree: true });

  if (!doc.dataset.rubinsteinArrowsBound) {
    doc.dataset.rubinsteinArrowsBound = '1';
    doc.addEventListener('keydown', function(e) {
      const tag = (doc.activeElement && doc.activeElement.tagName) ? doc.activeElement.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      let action = null;
      if (e.key === 'ArrowLeft') action = 'back';
      else if (e.key === 'ArrowRight') action = 'forward';
      else if (e.key === 'Home') action = 'start';
      else if (e.key === 'End') action = 'end';
      if (action) {
        e.preventDefault();
        doc.querySelectorAll('iframe').forEach(function(fr) {
          try {
            fr.contentWindow.postMessage({ type: 'rubinstein:nav', action: action }, '*');
          } catch (err) {}
        });
      }
    });
  }
})();
</script>
""", height=0)
