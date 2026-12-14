export type GameMode = 'analysis' | 'openings' | 'play' | 'puzzle' | 'club';
export type SkillLevel = 'מתחיל' | 'מתקדם';
export type AiEngineMode = 'free' | 'gemini';
export type UiTheme = 'light' | 'dark';
export type BoardTheme = 'slate' | 'walnut' | 'emerald' | 'obsidian';
export type PlayDifficulty = 'קל' | 'בינוני' | 'חזק';

export interface HistoryPosition {
  fen: string;
  label: string;
  from?: string;
  to?: string;
}

export interface PvLine {
  score: string;
  line: string;
  is_top: boolean;
}

export interface EvalResult {
  white_pct: number;
  eval_str: string;
  human_eval: string;
  depth: string | number;
  best_uci: string;
  pvs: PvLine[];
  opening: string;
  play_status: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  fen?: string;
}

export interface PuzzleItem {
  id: string;
  title: string;
  fen: string;
  fen_before?: string;
  fen_after?: string;
  pgn?: string;
  mistake_uci?: string;
  best_uci?: string;
  best_san?: string;
  drop_cp?: number;
  motif?: string;
  opening?: string;
  attempts?: number;
  solved_count?: number;
  mastered?: boolean;
  next_review_date?: string;
}

export interface SavedGame {
  id?: string;
  title: string;
  pgn: string;
  fen: string;
  source?: string;
  external_id?: string;
}

export interface PlatformGame {
  id: string;
  title: string;
  pgn: string;
  fen: string;
  player_color?: 'w' | 'b';
  result?: string;
  date?: string;
}

export interface WeeklyReport {
  games_scanned: number;
  wins: number;
  losses: number;
  draws: number;
  top_motifs: [string, number][];
  top_blunders: PuzzleItem[];
}

export interface UserProfile {
  id: string;
  email: string;
  display_name: string;
  plan_tier: 'free' | 'pro' | 'club';
  club_id?: string | null;
  role?: string;
}

export interface OpeningNode {
  id: string;
  san: string;
  uci: string;
  from: string;
  to: string;
  fen: string;
  move_label: string;
  turn_moved: '' | 'w' | 'b';
  title: string;
  explanation: string;
  tag: string;
  children: OpeningNode[];
}

export interface StrategicArrow {
  uci: string;
  kind?: 'plan' | 'attack' | 'opponent' | 'key';
}

export interface StrategicHighlight {
  square: string;
  kind?: 'plan' | 'attack' | 'opponent' | 'key';
}

export interface OpeningPlan {
  id: string;
  title: string;
  badge: string;
  summary: string;
  piece_roles: string[];
  demo_fen?: string;
  arrows: StrategicArrow[];
  highlights: StrategicHighlight[];
}

export interface OpeningBlueprint {
  ideal_squares: Array<{ piece: string; squares: string; why: string }>;
  pressure_targets: Array<{ target: string; how: string }>;
}

export interface OpeningCourse {
  id: string;
  name: string;
  subtitle: string;
  side: 'w' | 'b';
  level: string;
  total_nodes: number;
  root: OpeningNode;
  plans?: OpeningPlan[];
  blueprint?: OpeningBlueprint;
}
