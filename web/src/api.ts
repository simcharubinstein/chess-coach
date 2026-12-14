import type { EvalResult, OpeningCourse, PlatformGame, PuzzleItem, SavedGame, UserProfile, WeeklyReport } from './types';

const API_BASE = '';

async function apiFetch<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || 'שגיאת תקשורת מול השרת');
  }
  return data as T;
}

export const api = {
  evalPosition: (fen: string, pgn: string, playColor: 'w' | 'b') =>
    apiFetch<EvalResult>('/api/eval', {
      method: 'POST',
      body: JSON.stringify({ fen, pgn, play_color: playColor }),
    }),

  evalSeries: (fens: string[]) =>
    apiFetch<{ series: { ply: number; white_pct: number; label: string; cp: number }[] }>('/api/eval-series', {
      method: 'POST',
      body: JSON.stringify({ fens }),
    }),

  streamCoach: async (
    payload: {
      fen: string;
      pgn: string;
      question: string;
      mode: 'analysis' | 'blunder' | 'opening' | 'puzzle_explain';
      skill_level: string;
      ai_engine_mode: string;
      user_gemini_api_key: string;
      history: { role: string; content: string }[];
      extra_context?: string;
      guest_usage_count: number;
    },
    token: string,
    callbacks: {
      onDelta: (text: string) => void;
      onMeta?: (meta: { discovered_mistakes?: PuzzleItem[]; mistake_move_uci?: string }) => void;
      onDone: (res: { ok: boolean; paywall?: boolean; reply: string; usage_count?: number }) => void;
    }
  ) => {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const res = await fetch('/api/coach/stream', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.detail || 'שגיאת תקשורת מול השרת');
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';
      for (const part of parts) {
        const line = part.trim();
        if (!line.startsWith('data:')) continue;
        try {
          const evt = JSON.parse(line.slice(5).trim());
          if (evt.type === 'delta' && evt.text) {
            callbacks.onDelta(evt.text);
          } else if (evt.type === 'meta' && callbacks.onMeta) {
            callbacks.onMeta(evt);
          } else if (evt.type === 'done') {
            callbacks.onDone(evt);
          }
        } catch {
          // ignore malformed SSE chunk
        }
      }
    }
  },

  parsePosition: (text: string) =>
    apiFetch<{ fen: string; pgn: string; positions: { fen: string; label: string; from?: string; to?: string }[] }>(
      '/api/parse-position',
      { method: 'POST', body: JSON.stringify({ text }) }
    ),

  playMove: (fen: string, difficulty: string) =>
    apiFetch<{ move_uci: string | null; san: string | null; label?: string; from?: string; to?: string; fen: string; game_over: boolean }>(
      '/api/play/move',
      { method: 'POST', body: JSON.stringify({ fen, difficulty }) }
    ),

  askCoach: (
    payload: {
      fen: string;
      pgn: string;
      question: string;
      mode: 'analysis' | 'blunder' | 'opening' | 'puzzle_explain';
      skill_level: string;
      ai_engine_mode: string;
      user_gemini_api_key: string;
      history: { role: string; content: string }[];
      extra_context?: string;
      guest_usage_count: number;
    },
    token?: string
  ) =>
    apiFetch<{
      ok: boolean;
      paywall: boolean;
      display_q?: string;
      reply: string;
      usage_count: number;
      discovered_mistakes: PuzzleItem[];
      mistake_move_uci: string;
    }>('/api/coach/ask', { method: 'POST', body: JSON.stringify(payload) }, token),

  checkPuzzle: (
    payload: { fen_before: string; move_uci: string; best_uci?: string; mistake_uci?: string; puzzle_id?: string },
    token?: string
  ) =>
    apiFetch<{ ok: boolean; feedback: string }>(
      '/api/puzzle/check',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  login: (email: string, password: string) =>
    apiFetch<{ user: UserProfile; token: string; saved_games: SavedGame[]; mistakes: PuzzleItem[]; usage_count: number }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify({ email, password }) }
    ),

  signup: (email: string, password: string, display_name: string) =>
    apiFetch<{ user: UserProfile; token: string; saved_games: SavedGame[]; mistakes: PuzzleItem[]; usage_count: number }>(
      '/api/auth/signup',
      { method: 'POST', body: JSON.stringify({ email, password, display_name }) }
    ),

  syncUser: (token?: string) =>
    apiFetch<{ user: UserProfile | null; saved_games: SavedGame[]; mistakes: PuzzleItem[]; usage_count: number }>(
      '/api/user/sync',
      { method: 'GET' },
      token
    ),

  redeemCode: (code: string, token: string) =>
    apiFetch<{ res: { plan_tier: string }; user: UserProfile }>(
      '/api/auth/redeem',
      { method: 'POST', body: JSON.stringify({ code }) },
      token
    ),

  saveGame: (payload: { title: string; pgn: string; fen: string; source?: string; external_id?: string }, token?: string) =>
    apiFetch<{ saved: boolean; saved_games?: SavedGame[] }>(
      '/api/games/save',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  fetchPlatformGames: (platform: 'chesscom' | 'lichess', username: string, limit = 10) =>
    apiFetch<{ games: PlatformGame[] }>('/api/platforms/fetch', {
      method: 'POST',
      body: JSON.stringify({ platform, username, limit }),
    }),

  buildWeeklyReport: (platform: string, username: string, games: PlatformGame[], token?: string) =>
    apiFetch<{ report: WeeklyReport }>(
      '/api/platforms/report',
      { method: 'POST', body: JSON.stringify({ platform, username, games }) },
      token
    ),

  getClubOverview: (token: string) =>
    apiFetch<{ club_id: string | null; overview: any }>('/api/club/overview', { method: 'GET' }, token),

  joinClub: (code: string, token: string) =>
    apiFetch<{ club: any; user: UserProfile }>('/api/club/join', { method: 'POST', body: JSON.stringify({ code }) }, token),

  createClub: (name: string, max_students: number, token: string) =>
    apiFetch<{ club: any; user: UserProfile }>(
      '/api/club/create',
      { method: 'POST', body: JSON.stringify({ name, max_students }) },
      token
    ),

  assignHomework: (payload: { club_id: string; fen: string; best_san: string; motif: string; target_user_id?: string | null }, token: string) =>
    apiFetch<{ assigned_count: number }>('/api/club/homework', { method: 'POST', body: JSON.stringify(payload) }, token),

  getOpeningCourses: () => apiFetch<{ courses: OpeningCourse[] }>('/api/openings/courses', { method: 'GET' }),

  getOpeningPuzzles: () => apiFetch<{ puzzles: PuzzleItem[] }>('/api/openings/puzzles', { method: 'GET' }),

  generateOpeningCourse: (
    payload: {
      opening_name: string;
      side: 'w' | 'b';
      skill_level: string;
      ai_engine_mode: string;
      user_gemini_api_key: string;
      guest_usage_count: number;
    },
    token?: string
  ) =>
    apiFetch<{ course: OpeningCourse }>(
      '/api/openings/generate',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),
};
