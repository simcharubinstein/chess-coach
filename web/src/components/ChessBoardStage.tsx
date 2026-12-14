import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, Square } from 'chess.js';
import { ChevronsLeft, ChevronLeft, ArrowUpDown, ChevronRight, ChevronsRight, Volume2, VolumeX } from 'lucide-react';
import type { BoardTheme, GameMode, HistoryPosition, StrategicArrow, StrategicHighlight } from '../types';
import { playChessSound } from '../utils/sound';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

const PIECE_CODE_MAP: Record<string, string> = {
  wp: 'wP', wn: 'wN', wb: 'wB', wr: 'wR', wq: 'wQ', wk: 'wK',
  bp: 'bP', bn: 'bN', bb: 'bB', br: 'bR', bq: 'bQ', bk: 'bK',
};

function pieceSrc(color: 'w' | 'b', type: string) {
  const code = PIECE_CODE_MAP[`${color}${type}`] || 'wP';
  return `https://lichess1.org/assets/piece/cburnett/${code}.svg`;
}

function sqToCenterPct(sq: string, orientation: 'white' | 'black') {
  const fileIdx = sq.charCodeAt(0) - 97;
  const rankIdx = parseInt(sq[1], 10) - 1;
  const x = orientation === 'white' ? (fileIdx + 0.5) * 12.5 : (7 - fileIdx + 0.5) * 12.5;
  const y = orientation === 'white' ? (7 - rankIdx + 0.5) * 12.5 : (rankIdx + 0.5) * 12.5;
  return { x, y };
}

function computeMaterial(fen: string) {
  const placement = fen.split(' ')[0] || '';
  const base: Record<string, number> = { q: 1, r: 2, b: 2, n: 2, p: 8 };
  const curW: Record<string, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 };
  const curB: Record<string, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 };
  const vals: Record<string, number> = { q: 9, r: 5, b: 3, n: 3, p: 1 };
  for (const ch of placement) {
    if (ch >= 'a' && ch <= 'z' && ch in curB) curB[ch] += 1;
    else if (ch >= 'A' && ch <= 'Z') {
      const low = ch.toLowerCase();
      if (low in curW) curW[low] += 1;
    }
  }
  const order = ['q', 'r', 'b', 'n', 'p'];
  const wCaptured: string[] = [];
  const bCaptured: string[] = [];
  let wScore = 0;
  let bScore = 0;
  for (const pt of order) {
    wScore += curW[pt] * vals[pt];
    bScore += curB[pt] * vals[pt];
    const lostB = Math.max(0, base[pt] - curB[pt]);
    const lostW = Math.max(0, base[pt] - curW[pt]);
    for (let i = 0; i < lostB; i++) wCaptured.push(`b${pt.toUpperCase()}`);
    for (let i = 0; i < lostW; i++) bCaptured.push(`w${pt.toUpperCase()}`);
  }
  return { wCaptured, bCaptured, wDiff: wScore - bScore };
}

interface Props {
  fen: string;
  history: HistoryPosition[];
  ply: number;
  orientation: 'white' | 'black';
  onFlip: () => void;
  onJumpPly: (idx: number) => void;
  onMove: (newFen: string, pgn: string, label: string, from: string, to: string, moveUci: string) => void;
  whitePct: number;
  evalLabel: string;
  bestMoveUci: string;
  mistakeMoveUci: string;
  hideEval: boolean;
  gameMode: GameMode;
  playerColor: 'w' | 'b';
  puzzleLocked: boolean;
  boardTheme: BoardTheme;
  isDark: boolean;
  planArrows?: StrategicArrow[];
  planHighlights?: StrategicHighlight[];
}

const PLAN_ARROW_COLORS: Record<string, string> = {
  plan: 'rgba(14, 165, 233, 0.88)',
  attack: 'rgba(239, 68, 68, 0.9)',
  opponent: 'rgba(245, 158, 11, 0.88)',
  key: 'rgba(16, 185, 129, 0.9)',
};

const PLAN_SQ_COLORS: Record<string, string> = {
  plan: 'rgba(14, 165, 233, 0.28)',
  attack: 'rgba(239, 68, 68, 0.30)',
  opponent: 'rgba(245, 158, 11, 0.28)',
  key: 'rgba(16, 185, 129, 0.28)',
};

export const ChessBoardStage: React.FC<Props> = ({
  fen,
  history,
  ply,
  orientation,
  onFlip,
  onJumpPly,
  onMove,
  whitePct,
  evalLabel,
  bestMoveUci,
  mistakeMoveUci,
  hideEval,
  gameMode,
  playerColor,
  puzzleLocked,
  isDark,
  planArrows = [],
  planHighlights = [],
}) => {
  const [selectedSq, setSelectedSq] = useState<Square | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => localStorage.getItem('rubinstein_sound_enabled') !== '0');
  const [dragInfo, setDragInfo] = useState<{ from: Square; pieceSrc: string; x: number; y: number } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const movesRef = useRef<HTMLDivElement>(null);

  const game = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  useEffect(() => {
    setSelectedSq(null);
    setPendingPromo(null);
  }, [fen]);

  useEffect(() => {
    const activeEl = movesRef.current?.querySelector('.active-move');
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [ply, history.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (ply > 0) onJumpPly(ply - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (ply < history.length - 1) onJumpPly(ply + 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        onJumpPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        onJumpPly(history.length - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ply, history.length, onJumpPly]);

  const canInteract = useMemo(() => {
    if (game.isGameOver()) return false;
    if (gameMode === 'puzzle' && puzzleLocked) return false;
    if (gameMode === 'play') {
      if (ply !== history.length - 1) return false;
      if (game.turn() !== playerColor) return false;
    }
    return true;
  }, [game, gameMode, puzzleLocked, ply, history.length, playerColor]);

  const legalTargets = useMemo(() => {
    if (!selectedSq) return new Map<string, boolean>();
    const map = new Map<string, boolean>();
    const moves = game.moves({ square: selectedSq, verbose: true });
    for (const m of moves) {
      map.set(m.to, Boolean(m.captured));
    }
    return map;
  }, [game, selectedSq]);

  const kingInCheckSq = useMemo(() => {
    if (!game.inCheck()) return null;
    const turn = game.turn();
    const bArr = game.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = bArr[r][c];
        if (p && p.type === 'k' && p.color === turn) {
          return `${FILES[c]}${8 - r}`;
        }
      }
    }
    return null;
  }, [game]);

  const highlightMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const h of planHighlights) {
      if (h.square) m.set(h.square, PLAN_SQ_COLORS[h.kind || 'key'] || PLAN_SQ_COLORS.key);
    }
    return m;
  }, [planHighlights]);
  const currentPos = history[ply];
  const lastMoveFrom = currentPos?.from || '';
  const lastMoveTo = currentPos?.to || '';

  const finishMove = useCallback(
    (from: Square, to: Square, promo: string = 'q') => {
      try {
        const next = new Chess(fen);
        const turnBefore = next.turn();
        const moveNumBefore = next.moveNumber();
        const mv = next.move({ from, to, promotion: promo });
        if (!mv) return false;
        playChessSound(next.inCheck() ? 'check' : mv.captured ? 'capture' : 'move', soundEnabled);
        const dot = turnBefore === 'w' ? '.' : '...';
        const label = `${moveNumBefore}${dot} ${mv.san}`;
        const pgnList = [...history.slice(1, ply + 1).map((h) => h.label), label].join(' ');
        setSelectedSq(null);
        setPendingPromo(null);
        onMove(next.fen(), pgnList, label, mv.from, mv.to, `${mv.from}${mv.to}${mv.promotion || ''}`);
        return true;
      } catch {
        return false;
      }
    },
    [fen, history, ply, onMove, soundEnabled]
  );

  const attemptMove = useCallback(
    (from: Square, to: Square) => {
      if (from === to) return false;
      const p = game.get(from);
      if (!p) return false;
      const isPromo = p.type === 'p' && ((p.color === 'w' && to[1] === '8') || (p.color === 'b' && to[1] === '1'));
      const legal = game.moves({ square: from, verbose: true }).some((m) => m.to === to);
      if (!legal) return false;
      if (isPromo) {
        setPendingPromo({ from, to });
        return true;
      }
      return finishMove(from, to, 'q');
    },
    [game, finishMove]
  );

  const handleSquareClick = (sq: Square) => {
    if (!canInteract) return;
    if (selectedSq) {
      if (selectedSq === sq) {
        setSelectedSq(null);
        return;
      }
      if (attemptMove(selectedSq, sq)) return;
    }
    const piece = game.get(sq);
    if (piece && piece.color === game.turn()) {
      setSelectedSq(sq);
    } else {
      setSelectedSq(null);
    }
  };

  const squareFromClientPoint = (clientX: number, clientY: number): Square | null => {
    const el = boardRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
    const col = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const row = Math.floor(((clientY - rect.top) / rect.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    const file = orientation === 'white' ? FILES[col] : FILES[7 - col];
    const rank = orientation === 'white' ? RANKS[row] : RANKS[7 - row];
    return `${file}${rank}` as Square;
  };

  const handlePiecePointerDown = (e: React.PointerEvent, sq: Square, pSrc: string) => {
    if (!canInteract) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const piece = game.get(sq);
    if (!piece || piece.color !== game.turn()) return;
    setSelectedSq(sq);
    setDragInfo({ from: sq, pieceSrc: pSrc, x: e.clientX, y: e.clientY });
  };

  useEffect(() => {
    if (!dragInfo) return;
    const onMoveWin = (e: PointerEvent) => {
      setDragInfo((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null));
    };
    const onUpWin = (e: PointerEvent) => {
      const targetSq = squareFromClientPoint(e.clientX, e.clientY);
      if (targetSq && targetSq !== dragInfo.from) {
        attemptMove(dragInfo.from, targetSq);
      }
      setDragInfo(null);
    };
    window.addEventListener('pointermove', onMoveWin);
    window.addEventListener('pointerup', onUpWin);
    window.addEventListener('pointercancel', onUpWin);
    return () => {
      window.removeEventListener('pointermove', onMoveWin);
      window.removeEventListener('pointerup', onUpWin);
      window.removeEventListener('pointercancel', onUpWin);
    };
  }, [dragInfo, attemptMove, orientation]);

  const material = useMemo(() => computeMaterial(fen), [fen]);
  const topCaptured = orientation === 'white' ? material.bCaptured : material.wCaptured;
  const bottomCaptured = orientation === 'white' ? material.wCaptured : material.bCaptured;
  const topAdv = orientation === 'white' ? (material.wDiff < 0 ? -material.wDiff : 0) : material.wDiff > 0 ? material.wDiff : 0;
  const bottomAdv = orientation === 'white' ? (material.wDiff > 0 ? material.wDiff : 0) : material.wDiff < 0 ? -material.wDiff : 0;

  const displayFiles = orientation === 'white' ? FILES : [...FILES].reverse();
  const displayRanks = orientation === 'white' ? RANKS : [...RANKS].reverse();

  const moveRows = useMemo(() => {
    const rows: { num: string; whiteIdx: number | null; whiteSan: string; blackIdx: number | null; blackSan: string }[] = [];
    for (let i = 1; i < history.length; i++) {
      const raw = (history[i].label || '').trim();
      const bMatch = raw.match(/^(\d+)\.\.\.\s*(.+)$/);
      const wMatch = raw.match(/^(\d+)\.\s*(.+)$/);
      if (bMatch) {
        const last = rows[rows.length - 1];
        if (last && last.blackIdx === null && last.num === bMatch[1]) {
          last.blackIdx = i;
          last.blackSan = bMatch[2];
        } else {
          rows.push({ num: bMatch[1], whiteIdx: null, whiteSan: '', blackIdx: i, blackSan: bMatch[2] });
        }
      } else if (wMatch) {
        rows.push({ num: wMatch[1], whiteIdx: i, whiteSan: wMatch[2], blackIdx: null, blackSan: '' });
      } else {
        rows.push({ num: String(Math.ceil(i / 2)), whiteIdx: i, whiteSan: raw, blackIdx: null, blackSan: '' });
      }
    }
    return rows;
  }, [history]);

  const renderArrow = (uci: string, color: string, markerId: string, reactKey?: string) => {
    if (!uci || !/^[a-h][1-8][a-h][1-8]/.test(uci)) return null;
    const p1 = sqToCenterPct(uci.slice(0, 2), orientation);
    const p2 = sqToCenterPct(uci.slice(2, 4), orientation);
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const ex = p2.x - (dx / len) * 2.2;
    const ey = p2.y - (dy / len) * 2.2;
    return (
      <line
        key={reactKey || markerId}
        x1={p1.x}
        y1={p1.y}
        x2={ex}
        y2={ey}
        stroke={color}
        strokeWidth="2.3"
        strokeLinecap="round"
        markerEnd={`url(#${markerId})`}
      />
    );
  };

  const bestColor = isDark ? 'rgba(52, 211, 153, 0.90)' : 'rgba(14, 107, 94, 0.88)';

  return (
    <div dir="ltr" className="w-full max-w-[300px] sm:max-w-[380px] lg:max-w-[440px] mx-auto flex flex-col items-center">
      {/* Top Captured Pieces */}
      <div className="w-full min-h-[24px] flex items-center justify-between px-2 sm:pl-7 mb-1">
        <div className="flex items-center flex-wrap gap-0.5 min-h-[20px]">
          {topCaptured.map((code, i) => (
            <img key={i} src={`https://lichess1.org/assets/piece/cburnett/${code}.svg`} alt="" className="w-[17px] h-[17px] drop-shadow-sm" />
          ))}
        </div>
        {topAdv > 0 && (
          <span className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-full" style={{ color: 'var(--accent-primary)', background: 'var(--accent-tint)' }}>
            +{topAdv}
          </span>
        )}
      </div>

      {/* Eval Bar + Interactive Board */}
      <div className="w-full flex flex-col sm:flex-row items-stretch gap-2">
        {!hideEval && (
          <div
            className="w-full h-3 sm:w-[16px] sm:h-auto rounded-full overflow-hidden flex sm:flex-col relative border"
            style={{
              borderColor: 'var(--border-hairline)',
              background: isDark ? '#0D1117' : '#171B20',
              flexDirection: typeof window !== 'undefined' && window.innerWidth >= 640 ? (orientation === 'white' ? 'column' : 'column-reverse') : 'row',
            }}
          >
            <div className="flex-1" style={{ background: isDark ? '#0D1117' : '#171B20' }} />
            <div
              className="transition-all duration-300"
              style={{
                background: isDark ? '#EAE8E1' : '#F7F6F2',
                height: '100%',
                width: `${whitePct}%`,
              }}
            />
          </div>
        )}

        {/* Board Grid */}
        <div
          ref={boardRef}
          className="relative flex-1 aspect-square rounded-[22px] overflow-hidden select-none"
          style={{
            border: '1.5px solid var(--glass-border)',
            boxShadow: 'var(--shadow-atelier)',
            touchAction: 'manipulation',
          }}
        >
          <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
            {displayRanks.map((rank, rIdx) =>
              displayFiles.map((file, fIdx) => {
                const sq = `${file}${rank}` as Square;
                const isLight = (FILES.indexOf(file) + RANKS.indexOf(rank)) % 2 === 0;
                const piece = game.get(sq);
                const isSelected = selectedSq === sq;
                const isLastMove = sq === lastMoveFrom || sq === lastMoveTo;
                const isCheck = sq === kingInCheckSq;
                const captureHint = legalTargets.get(sq);
                const isBeingDragged = dragInfo?.from === sq;

                return (
                  <div
                    key={sq}
                    onClick={() => handleSquareClick(sq)}
                    className="relative flex items-center justify-center cursor-pointer"
                    style={{
                      backgroundColor: isLight ? 'var(--board-light)' : 'var(--board-dark)',
                    }}
                  >
                    {isLastMove && (
                      <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: 'rgba(250, 204, 21, 0.28)' }} />
                    )}
                    {highlightMap.has(sq) && (
                      <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: highlightMap.get(sq), boxShadow: `inset 0 0 0 2px ${highlightMap.get(sq)}` }} />
                    )}
                    {isSelected && (
                      <div className="absolute inset-0 pointer-events-none" style={{ boxShadow: 'inset 0 0 0 3px var(--accent-primary)', backgroundColor: 'rgba(14, 107, 94, 0.22)' }} />
                    )}
                    {isCheck && (
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{ background: 'radial-gradient(circle, rgba(239,68,68,0.75) 0%, rgba(239,68,68,0.3) 58%, transparent 82%)' }}
                      />
                    )}

                    {/* Coordinates */}
                    {fIdx === 0 && (
                      <span
                        className="absolute top-0.5 left-1 font-mono-num text-[9px] font-bold pointer-events-none opacity-80"
                        style={{ color: isLight ? 'var(--board-dark)' : 'var(--board-light)' }}
                      >
                        {rank}
                      </span>
                    )}
                    {rIdx === 7 && (
                      <span
                        className="absolute bottom-0.5 right-1 font-mono-num text-[9px] font-bold pointer-events-none opacity-80"
                        style={{ color: isLight ? 'var(--board-dark)' : 'var(--board-light)' }}
                      >
                        {file}
                      </span>
                    )}

                    {/* Legal move indicator */}
                    {captureHint !== undefined && (
                      captureHint ? (
                        <div
                          className="absolute w-[82%] h-[82%] rounded-full pointer-events-none z-10"
                          style={{ border: '3.5px solid var(--accent-primary)', opacity: 0.8 }}
                        />
                      ) : (
                        <div className="absolute w-[26%] h-[26%] rounded-full pointer-events-none z-10 bg-[#14171A]/25" />
                      )
                    )}

                    {/* Piece SVG */}
                    {piece && (
                      <img
                        src={pieceSrc(piece.color, piece.type)}
                        alt={`${piece.color}${piece.type}`}
                        draggable={false}
                        onPointerDown={(e) => handlePiecePointerDown(e, sq, pieceSrc(piece.color, piece.type))}
                        className={`w-[84%] h-[84%] object-contain z-[5] transition-transform duration-100 drop-shadow-sm ${
                          isBeingDragged ? 'opacity-25 scale-90' : 'hover:scale-105'
                        }`}
                      />
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* SVG Arrows Overlay */}
          {gameMode !== 'play' && (bestMoveUci || mistakeMoveUci || planArrows.length > 0) && (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none z-20">
              <defs>
                <marker id="ah-best" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto">
                  <polygon points="0 0, 4 2, 0 4" fill={bestColor} />
                </marker>
                <marker id="ah-mistake" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto">
                  <polygon points="0 0, 4 2, 0 4" fill="rgba(239,68,68,0.88)" />
                </marker>
                <marker id="ah-plan-plan" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto">
                  <polygon points="0 0, 4 2, 0 4" fill={PLAN_ARROW_COLORS.plan} />
                </marker>
                <marker id="ah-plan-attack" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto">
                  <polygon points="0 0, 4 2, 0 4" fill={PLAN_ARROW_COLORS.attack} />
                </marker>
                <marker id="ah-plan-opponent" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto">
                  <polygon points="0 0, 4 2, 0 4" fill={PLAN_ARROW_COLORS.opponent} />
                </marker>
                <marker id="ah-plan-key" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto">
                  <polygon points="0 0, 4 2, 0 4" fill={PLAN_ARROW_COLORS.key} />
                </marker>
              </defs>
              {mistakeMoveUci && renderArrow(mistakeMoveUci, 'rgba(239,68,68,0.85)', 'ah-mistake')}
              {planArrows.map((pa, idx) => {
                const k = pa.kind || 'plan';
                return renderArrow(pa.uci, PLAN_ARROW_COLORS[k] || PLAN_ARROW_COLORS.plan, `ah-plan-${k}`, `plan_${idx}`);
              })}
              {planArrows.length === 0 && bestMoveUci && renderArrow(bestMoveUci, bestColor, 'ah-best')}
            </svg>
          )}
        </div>
      </div>

      {/* Floating dragged piece */}
      {dragInfo && (
        <img
          src={dragInfo.pieceSrc}
          alt=""
          className="fixed w-14 h-14 pointer-events-none z-[9999] -translate-x-1/2 -translate-y-1/2 drop-shadow-xl"
          style={{ left: dragInfo.x, top: dragInfo.y }}
        />
      )}

      {/* Bottom Captured Pieces */}
      <div className="w-full min-h-[24px] flex items-center justify-between px-2 sm:pl-7 mt-1">
        <div className="flex items-center flex-wrap gap-0.5 min-h-[20px]">
          {bottomCaptured.map((code, i) => (
            <img key={i} src={`https://lichess1.org/assets/piece/cburnett/${code}.svg`} alt="" className="w-[17px] h-[17px] drop-shadow-sm" />
          ))}
        </div>
        {bottomAdv > 0 && (
          <span className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-full" style={{ color: 'var(--accent-primary)', background: 'var(--accent-tint)' }}>
            +{bottomAdv}
          </span>
        )}
      </div>

      {/* Promotion Picker */}
      {pendingPromo && (
        <div dir="rtl" className="atelier-glass mt-2 px-4 py-2 rounded-2xl flex items-center gap-2">
          <span className="text-xs font-bold">הכתרה:</span>
          {[
            { id: 'q', label: '♕ מלכה' },
            { id: 'r', label: '♖ צריח' },
            { id: 'b', label: '♗ רץ' },
            { id: 'n', label: '♘ פרש' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => finishMove(pendingPromo.from, pendingPromo.to, opt.id)}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold text-white cursor-pointer border-0"
              style={{ background: 'var(--accent-primary)' }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {/* Controls Pill */}
      <div className="atelier-glass w-full mt-2 p-1 rounded-full flex items-center gap-1">
        <button
          type="button"
          disabled={ply <= 0}
          onClick={() => onJumpPly(0)}
          title="תחילת משחק"
          className="w-10 h-9 rounded-full flex items-center justify-center disabled:opacity-30 hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
        >
          <ChevronsLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={ply <= 0}
          onClick={() => onJumpPly(ply - 1)}
          title="מסע אחורה"
          className="w-10 h-9 rounded-full flex items-center justify-center disabled:opacity-30 hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onFlip}
          className="flex-1 h-9 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          <span>הפוך לוח</span>
        </button>
        <button
          type="button"
          disabled={ply >= history.length - 1}
          onClick={() => onJumpPly(ply + 1)}
          title="מסע קדימה"
          className="w-10 h-9 rounded-full flex items-center justify-center disabled:opacity-30 hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={ply >= history.length - 1}
          onClick={() => onJumpPly(history.length - 1)}
          title="סוף משחק"
          className="w-10 h-9 rounded-full flex items-center justify-center disabled:opacity-30 hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
        >
          <ChevronsRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            const next = !soundEnabled;
            setSoundEnabled(next);
            localStorage.setItem('rubinstein_sound_enabled', next ? '1' : '0');
            if (next) playChessSound('move', true);
          }}
          title="צלילים"
          className={`w-10 h-9 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer ${
            !soundEnabled ? 'opacity-45' : ''
          }`}
        >
          {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        </button>
      </div>

      {/* Move List */}
      <div
        ref={movesRef}
        className="atelier-glass w-full mt-1.5 lg:mt-2 rounded-2xl max-h-[68px] sm:max-h-[92px] lg:max-h-[118px] overflow-y-auto text-xs"
      >
        {moveRows.length === 0 ? (
          <div dir="rtl" className="py-3 px-4 text-center text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
            בצע מסעים על הלוח או טען PGN כדי לנווט ברשימת המסעים
          </div>
        ) : (
          moveRows.map((r, i) => (
            <div key={i} className="grid grid-cols-[42px_1fr_1fr] border-b last:border-b-0" style={{ borderColor: 'var(--border-hairline)' }}>
              <span
                className="font-mono-num flex items-center justify-center py-1.5 font-semibold border-r"
                style={{ color: 'var(--ink-secondary)', background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
              >
                {r.num}.
              </span>
              {r.whiteIdx !== null ? (
                <button
                  type="button"
                  onClick={() => onJumpPly(r.whiteIdx!)}
                  className={`font-mono-num text-left px-3 py-1.5 font-semibold cursor-pointer transition ${
                    r.whiteIdx === ply ? 'active-move rounded-md font-bold' : 'hover:opacity-80'
                  }`}
                  style={
                    r.whiteIdx === ply
                      ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#FFFFFF' }
                      : undefined
                  }
                >
                  {r.whiteSan}
                </button>
              ) : (
                <span className="px-3 py-1.5 opacity-40 font-mono-num">...</span>
              )}
              {r.blackIdx !== null ? (
                <button
                  type="button"
                  onClick={() => onJumpPly(r.blackIdx!)}
                  className={`font-mono-num text-left px-3 py-1.5 font-semibold cursor-pointer transition ${
                    r.blackIdx === ply ? 'active-move rounded-md font-bold' : 'hover:opacity-80'
                  }`}
                  style={
                    r.blackIdx === ply
                      ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#FFFFFF' }
                      : undefined
                  }
                >
                  {r.blackSan}
                </button>
              ) : (
                <span className="px-3 py-1.5" />
              )}
            </div>
          ))
        )}
      </div>

      {/* Eval Pill */}
      <div
        dir="rtl"
        className="atelier-glass mt-2.5 px-4 py-1.5 rounded-full text-xs font-semibold font-mono-num"
        style={{ color: 'var(--accent-primary)' }}
      >
        {evalLabel}
      </div>
    </div>
  );
};
