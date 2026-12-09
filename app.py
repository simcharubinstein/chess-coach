import os
import base64
import requests
import chess
import streamlit as st
import streamlit.components.v1 as components
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

st.set_page_config(
    page_title="RUBINSTEIN | מאמן שחמט אישי",
    page_icon="♔",
    layout="wide",
    initial_sidebar_state="collapsed"
)

board_component = components.declare_component(
    "rubinstein_board",
    path=os.path.expanduser("~/chess_coach/board_comp")
)

def get_base64_image(image_path):
    if os.path.exists(image_path):
        with open(image_path, "rb") as img_file:
            return base64.b64encode(img_file.read()).decode()
    return None

hero_b64 = get_base64_image(os.path.expanduser("~/chess_coach/hero.png"))

css_styles = """
<style>
@import url('https://fonts.googleapis.com/css2?family=Assistant:wght@400;600;700;800&family=Frank+Ruhl+Libre:wght@700;900&family=JetBrains+Mono:wght@400;600&display=swap');

:root {
    --bg-cream: #F6F3EC;
    --bg-card: #FFFFFF;
    --ink-navy: #1A2430;
    --ink-muted: #5A6572;
    --accent-coral: #E14658;
}

html, body, [class*="css"], .stApp {
    font-family: 'Assistant', sans-serif !important;
    background-color: var(--bg-cream) !important;
    color: var(--ink-navy) !important;
}

.block-container {
    padding-top: 1.5rem !important;
    padding-bottom: 3rem !important;
    padding-left: 2.5rem !important;
    padding-right: 2.5rem !important;
    max-width: 1440px !important;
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
    line-height: 1.9 !important;
    color: var(--ink-navy) !important;
}

[data-testid="stMarkdownContainer"] p,
[data-testid="stMarkdownContainer"] li {
    font-size: 1.08rem !important;
}

[data-testid="stMarkdownContainer"] h3 {
    font-family: 'Frank Ruhl Libre', serif !important;
    font-weight: 700 !important;
    font-size: 1.5rem !important;
    color: var(--ink-navy) !important;
    border-bottom: 1px solid rgba(26, 36, 48, 0.25);
    padding-bottom: 6px;
    margin-top: 24px !important;
}

[data-testid="stMarkdownContainer"] code {
    direction: ltr !important;
    unicode-bidi: embed !important;
    display: inline-block !important;
    font-family: 'JetBrains Mono', monospace !important;
    background-color: #EDE8DC !important;
    color: #1A2430 !important;
    border: 1px solid rgba(26, 36, 48, 0.2) !important;
    padding: 1px 8px !important;
    font-size: 0.9rem !important;
    margin: 0 3px !important;
}

.maison-topbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-top: 1px solid var(--ink-navy);
    border-bottom: 1px solid var(--ink-navy);
    padding: 14px 0;
    margin-bottom: 24px;
    direction: rtl;
}

.maison-logo {
    font-family: 'Frank Ruhl Libre', serif;
    font-size: 1.85rem;
    font-weight: 900;
    letter-spacing: 2px;
    color: var(--ink-navy);
}

.maison-meta {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.8rem;
    letter-spacing: 1.5px;
    color: var(--ink-muted);
}

.editorial-hero {
    display: grid;
    grid-template-columns: 1.1fr 0.9fr;
    border: 1px solid var(--ink-navy);
    background-color: #FFFFFF;
    margin-bottom: 30px;
    direction: rtl;
}

.hero-text-pane {
    padding: 36px 40px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    border-left: 1px solid var(--ink-navy);
}

.hero-kicker {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.78rem;
    letter-spacing: 2px;
    color: var(--accent-coral);
    margin-bottom: 10px;
    font-weight: 600;
}

.hero-headline {
    font-family: 'Frank Ruhl Libre', serif;
    font-size: 2.6rem;
    font-weight: 900;
    line-height: 1.15;
    color: var(--ink-navy);
    margin: 0 0 14px 0;
}

.hero-desc {
    font-size: 1.08rem;
    color: var(--ink-muted);
    line-height: 1.7;
}

.hero-art-pane img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.editorial-box {
    background: #FFFFFF;
    border: 1px solid var(--ink-navy);
    padding: 24px 26px;
    margin-bottom: 18px;
}

.section-tag {
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.78rem;
    letter-spacing: 1.2px;
    color: var(--ink-muted);
    border-bottom: 1px solid rgba(26,36,48,0.15);
    padding-bottom: 8px;
    margin-bottom: 16px;
    display: flex;
    justify-content: space-between;
    direction: rtl;
}

label, .stTextInput label, .stTextArea label {
    direction: rtl !important;
    text-align: right !important;
    width: 100% !important;
    display: block !important;
    font-family: 'Assistant', sans-serif !important;
    font-weight: 700 !important;
    font-size: 0.98rem !important;
    color: var(--ink-navy) !important;
    margin-bottom: 6px !important;
}

input[type="text"] {
    direction: ltr !important;
    text-align: left !important;
    font-family: 'JetBrains Mono', monospace !important;
    background-color: #FAF8F5 !important;
    color: var(--ink-navy) !important;
    border: 1px solid var(--ink-navy) !important;
    border-radius: 0px !important;
    font-size: 0.85rem !important;
    padding: 10px 12px !important;
}

textarea {
    direction: rtl !important;
    text-align: right !important;
    unicode-bidi: plaintext !important;
    font-family: 'Assistant', sans-serif !important;
    font-size: 1.06rem !important;
    line-height: 1.65 !important;
    background-color: #FFFFFF !important;
    color: var(--ink-navy) !important;
    border: 1px solid var(--ink-navy) !important;
    border-radius: 0px !important;
    padding: 14px !important;
}

div.stButton > button {
    background-color: #1A2430 !important;
    color: #FFFFFF !important;
    border-radius: 0px !important;
    border: 1px solid #1A2430 !important;
    width: 100% !important;
    padding: 0.85rem 1.5rem !important;
    margin-top: 8px !important;
    transition: all 0.2s ease !important;
}

div.stButton > button p {
    color: #FFFFFF !important;
    font-family: 'Assistant', sans-serif !important;
    font-weight: 700 !important;
    font-size: 1.08rem !important;
    text-align: center !important;
    margin: 0 !important;
}

div.stButton > button:hover {
    background-color: var(--accent-coral) !important;
    border-color: var(--accent-coral) !important;
}

.pv-editorial {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 1px solid rgba(26, 36, 48, 0.15);
    padding: 10px 4px;
    direction: ltr;
    font-family: 'JetBrains Mono', monospace;
    font-size: 0.86rem;
}

.score-tag {
    background-color: var(--ink-navy);
    color: #F6F3EC;
    padding: 3px 9px;
    font-weight: 600;
    font-size: 0.82rem;
    min-width: 56px;
    text-align: center;
}

.score-tag-coral {
    background-color: var(--accent-coral);
    color: #FFFFFF;
    padding: 3px 9px;
    font-weight: 600;
    font-size: 0.82rem;
    min-width: 56px;
    text-align: center;
}

#MainMenu, footer, header {visibility: hidden;}
</style>
"""
st.markdown(css_styles, unsafe_allow_html=True)

st.markdown("""
<div class="maison-topbar">
    <div class="maison-logo">RUBINSTEIN // ATELIER</div>
    <div class="maison-meta">EDITION N° 40 • STOCKFISH & GEMINI PRO</div>
</div>
""", unsafe_allow_html=True)

if hero_b64:
    st.markdown(f"""
    <div class="editorial-hero">
        <div class="hero-text-pane">
            <div class="hero-kicker">PERSONAL GRANDMASTER INTELLIGENCE</div>
            <h1 class="hero-headline">רובינשטיין — מאמן השחמט האישי שלך</h1>
            <div class="hero-desc">ניתוח עמדות מעמיק, חשיפת חולשות מבניות ובניית תוכניות משחק אסטרטגיות בזמן אמת, בשילוב מנוע Stockfish ובינה מלאכותית.</div>
        </div>
        <div class="hero-art-pane">
            <img src="data:image/png;base64,{hero_b64}" alt="Rubinstein Chess AI" />
        </div>
    </div>
    """, unsafe_allow_html=True)

START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
if "current_fen" not in st.session_state:
    st.session_state.current_fen = START_FEN
if "current_pgn" not in st.session_state:
    st.session_state.current_pgn = ""
if "cached_report" not in st.session_state:
    st.session_state.cached_report = ""

def describe_board_explicitly(fen):
    """מייצר מפת כלים מדויקת בעברית כדי למנוע לחלוטין הזיות במיקום הכלים"""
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
    """ממיר קו UCI מ-Lichess לכתיב שחמטי תקני (SAN)"""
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
    token = os.getenv("LICHESS_TOKEN")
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

col_board_side, col_coach_side = st.columns([1.05, 1.25], gap="large")

eval_data = get_lichess_eval(st.session_state.current_fen)

white_bar_pct = 50
eval_display_str = "0.0"
formatted_pvs = []

if eval_data and "pvs" in eval_data and len(eval_data["pvs"]) > 0:
    top_pv = eval_data["pvs"][0]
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
    <div class="editorial-box">
        <div class="section-tag">
            <span>02 // לוח ניתוח אינטראקטיבי</span>
            <span>AUTO-SYNC BOARD</span>
        </div>
    """, unsafe_allow_html=True)

    board_state = board_component(
        fen=st.session_state.current_fen,
        white_pct=white_bar_pct,
        eval_str=eval_display_str,
        key="rubinstein_live_board"
    )

    if isinstance(board_state, dict) and "fen" in board_state:
        if board_state["fen"] != st.session_state.current_fen:
            st.session_state.current_fen = board_state["fen"]
            st.session_state.current_pgn = board_state.get("pgn", "")
            st.rerun()

    depth_val = eval_data.get("depth", "LIVE") if eval_data else "AI"
    st.markdown(f"""
    <div class="section-tag" style="margin-top:16px;">
        <span>קווי מנוע מובילים (STOCKFISH)</span>
        <span>DEPTH: {depth_val}</span>
    </div>
    """, unsafe_allow_html=True)

    if formatted_pvs:
        for sc_str, san_line, is_top in formatted_pvs:
            tag_cls = "score-tag-coral" if is_top else "score-tag"
            st.markdown(f"""
            <div class="pv-editorial">
                <span class="{tag_cls}">{sc_str}</span>
                <span style="color:#1A2430;">{san_line}</span>
            </div>
            """, unsafe_allow_html=True)
    else:
        st.markdown("""
        <div class="pv-editorial">
            <span class="score-tag">READY</span>
            <span style="color:#5A6572; font-family:'Assistant',sans-serif;">העמדה מסונכרנת — לחץ על כפתור הניתוח מימין</span>
        </div>
        """, unsafe_allow_html=True)

    st.markdown('</div>', unsafe_allow_html=True)

with col_coach_side:
    st.markdown("""
    <div class="editorial-box">
        <div class="section-tag">
            <span>01 // התייעצות אסטרטגית</span>
            <span>COACH INQUIRY</span>
        </div>
    """, unsafe_allow_html=True)

    user_question = st.text_area(
        "נסח שאלה למאמן על העמדה (אופציונלי):",
        height=105,
        placeholder="לדוגמה: מה התוכניות שלי בג׳ובאבה לונדון כאן והאם g6 הוא מסע טוב או לשחק Qh4?"
    )

    manual_fen = st.text_input(
        "עמדת FEN פעילה (מתעדכנת אוטומטית מהלוח):",
        value=st.session_state.current_fen
    )
    if manual_fen.strip() and manual_fen.strip() != st.session_state.current_fen:
        st.session_state.current_fen = manual_fen.strip()
        st.rerun()

    analyze_btn = st.button("נתח עמדה לעומק עכשיו")
    st.markdown('</div>', unsafe_allow_html=True)

    if analyze_btn:
        with st.spinner("מגבש דו״ח אסטרטגי מדויק לפי מיקום הכלים שעל הלוח..."):
            api_key = os.getenv("GEMINI_API_KEY")
            if not api_key:
                st.session_state.cached_report = "⚠️ לא נמצא מפתח API בקובץ `.env`."
            else:
                board_inventory = describe_board_explicitly(st.session_state.current_fen)
                engine_summary = "\n".join([f"- ציון {sc}: `{line}`" for sc, line, _ in formatted_pvs]) if formatted_pvs else "אין הערכת ענן לעמדה זו — חשב בעצמך בדייקנות"

                client = genai.Client(api_key=api_key)
                prompt = f"""אתה מאמן שחמט ברמת רב-אמן (Grandmaster) הכותב בעברית תקנית, עשירה, אלגנטית ומדויקת.

כללי ברזל שאסור להפר לעולם:
1. הסתמך **אך ורק** על רשימת הכלים המדויקת שסופקה לך למטה! אל תמציא שכלים הוחלפו או הוזזו אם הם מופיעים ברשימה.
2. כל מסע שחמט, קו וריאציה או סימון משבצת חייב להיות בכתיב אלגברי תקני (כמו `Bxf4`, `Nc6`, `O-O-O`, `g4`, `Qf3`) ועטוף בתוך גרש בודד (`backticks`). לעולם אל תכתוב כתיב מחשב כמו `d6f4` או `b8c6`.

מפת הלוח המדויקת ברגע זה:
- FEN: {st.session_state.current_fen}
- רצף מהלכים שהוביל לעמדה: {st.session_state.current_pgn if st.session_state.current_pgn else 'לא צוין'}
{board_inventory}

קווי המנוע המובילים של Stockfish לעמדה זו:
{engine_summary}

שאלת המשתמש: {user_question if user_question.strip() else 'ניתוח אסטרטגי וטקטי מקיף של העמדה'}

כתוב דו״ח מסודר בעברית הכולל:
### 1. הערכת עמדה ותשובה ישירה לשאלה
מי עומד טוב יותר בעמדה ספציפית זו, מה גודל היתרון, ותשובה ישירה ומנומקת לשאלת המשתמש (אם נשאלה).

### 2. חולשות מבניות ונקודות תורפה
ניתוח מדויק של מבנה הרגלים, משבצות חלשות, ויחסי הכלים הקיימים כרגע על הלוח בלבד.

### 3. תוכניות משחק כלליות
* **תוכנית הלבן:** איך לפתח את שאר הכלים, לאן להצריח, והיכן לתקוף.
* **תוכנית השחור:** כיצד לפתח את אגף המלכה, איך להתמודד עם הלחץ במרכז ובאגף המלך, ומהן האפשרויות העיקריות שלו.

### 4. וריאציות מפתח ואיומים טקטיים
הסבר את הרעיון האסטרטגי והטקטי מאחורי המשכי המנוע המובילים והאיומים המיידיים בעמדה."""

                models_to_try = ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-3.5-flash-lite"]
                success = False
                last_err = ""
                for m_name in models_to_try:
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
                        st.session_state.cached_report = response.text
                        success = True
                        break
                    except Exception as e:
                        last_err = str(e)
                        continue
                if not success:
                    st.session_state.cached_report = f"⚠️ השרת עמוס כרגע, נסה ללחוץ שוב בעוד מספר שניות. ({last_err})"

    if st.session_state.cached_report:
        st.markdown("""
        <div class="editorial-box">
            <div class="section-tag">
                <span>03 // דו״ח המאמן האסטרטגי</span>
                <span>GRANDMASTER ANALYSIS</span>
            </div>
        """, unsafe_allow_html=True)
        st.markdown(st.session_state.cached_report)
        st.markdown('</div>', unsafe_allow_html=True)
