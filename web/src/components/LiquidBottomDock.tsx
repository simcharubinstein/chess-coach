import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BarChart3, Cpu, Puzzle, GraduationCap, User, Settings } from 'lucide-react';
import type { GameMode } from '../types';

export type DockTabId = GameMode | 'account' | 'settings';

interface DockItem {
  id: DockTabId;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}

const DOCK_ITEMS: DockItem[] = [
  { id: 'analysis', label: 'ניתוח', Icon: BarChart3 },
  { id: 'play', label: 'משחק', Icon: Cpu },
  { id: 'puzzle', label: 'חידות', Icon: Puzzle },
  { id: 'club', label: 'מועדון', Icon: GraduationCap },
  { id: 'account', label: 'חשבון', Icon: User },
  { id: 'settings', label: 'הגדרות', Icon: Settings },
];

interface Props {
  activeTab: DockTabId;
  onSelect: (tab: DockTabId) => void;
  isDark: boolean;
}

export const LiquidBottomDock: React.FC<Props> = ({ activeTab, onSelect, isDark }) => {
  const dockRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [bubbleStyle, setBubbleStyle] = useState<{ left: number; width: number; scaleX: number; scaleY: number; animate: boolean }>({
    left: 0,
    width: 0,
    scaleX: 1,
    scaleY: 1,
    animate: false,
  });

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    lastX: number;
    didDrag: boolean;
    hoveredIdx: number;
    startIdx: number;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    lastX: 0,
    didDrag: false,
    hoveredIdx: 0,
    startIdx: 0,
  });

  const activeIdx = Math.max(0, DOCK_ITEMS.findIndex((i) => i.id === activeTab));

  const measureSlot = useCallback((idx: number) => {
    const dock = dockRef.current;
    const btn = itemRefs.current[idx];
    if (!dock || !btn) return null;
    const dr = dock.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    return { left: br.left - dr.left, width: br.width, dockWidth: dr.width };
  }, []);

  const snapToIndex = useCallback(
    (idx: number, animate: boolean) => {
      const m = measureSlot(idx);
      if (!m || m.width <= 0) return;
      setBubbleStyle({ left: m.left, width: m.width, scaleX: 1, scaleY: 1, animate });
    },
    [measureSlot]
  );

  useLayoutEffect(() => {
    if (!dragStateRef.current.active) {
      snapToIndex(activeIdx, true);
    }
  }, [activeIdx, snapToIndex]);

  useEffect(() => {
    const onResize = () => {
      if (!dragStateRef.current.active) {
        snapToIndex(activeIdx, false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [activeIdx, snapToIndex]);

  const findClosestIndex = (clientX: number) => {
    let best = 0;
    let bestDist = Infinity;
    itemRefs.current.forEach((btn, idx) => {
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const d = Math.abs(clientX - cx);
      if (d < bestDist) {
        bestDist = d;
        best = idx;
      }
    });
    return best;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const dock = dockRef.current;
    if (!dock) return;
    try {
      dock.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      lastX: e.clientX,
      didDrag: false,
      hoveredIdx: activeIdx,
      startIdx: activeIdx,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active || (st.pointerId !== null && e.pointerId !== st.pointerId)) return;
    const dock = dockRef.current;
    if (!dock) return;

    const dx = e.clientX - st.startX;
    if (!st.didDrag && Math.abs(dx) > 5) {
      st.didDrag = true;
      setDragging(true);
    }
    if (!st.didDrag) return;

    const dr = dock.getBoundingClientRect();
    const closest = findClosestIndex(e.clientX);
    const slotBtn = itemRefs.current[closest];
    if (!slotBtn) return;
    const bw = slotBtn.getBoundingClientRect().width;

    const rawLeft = e.clientX - dr.left - bw / 2;
    const minLeft = 5;
    const maxLeft = dr.width - 5 - bw;
    let clamped = rawLeft;
    if (rawLeft < minLeft) clamped = minLeft + (rawLeft - minLeft) * 0.18;
    else if (rawLeft > maxLeft) clamped = maxLeft + (rawLeft - maxLeft) * 0.18;

    const vx = e.clientX - st.lastX;
    st.lastX = e.clientX;
    const scaleX = 1.07 + Math.min(Math.abs(vx) * 0.008, 0.12);
    const scaleY = 1.13 - Math.min(Math.abs(vx) * 0.003, 0.04);

    if (closest !== st.hoveredIdx) {
      st.hoveredIdx = closest;
      setHoveredIdx(closest);
      if (navigator.vibrate) {
        try {
          navigator.vibrate(5);
        } catch {
          // ignore
        }
      }
    }

    setBubbleStyle({ left: clamped, width: bw, scaleX, scaleY, animate: false });
  };

  const finishInteraction = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active || (st.pointerId !== null && e.pointerId !== st.pointerId)) return;
    st.active = false;
    try {
      dockRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const targetIdx = st.didDrag ? st.hoveredIdx : findClosestIndex(e.clientX);
    setDragging(false);
    setHoveredIdx(null);
    snapToIndex(targetIdx, true);

    const chosen = DOCK_ITEMS[targetIdx];
    if (chosen) {
      onSelect(chosen.id);
    }
  };

  const displayIdx = hoveredIdx !== null ? hoveredIdx : activeIdx;

  return (
    <nav
      aria-label="ניווט ראשי"
      className="fixed left-1/2 -translate-x-1/2 z-50"
      style={{ bottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
    >
      <div
        ref={dockRef}
        dir="rtl"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishInteraction}
        onPointerCancel={finishInteraction}
        className="relative flex items-center justify-between rounded-full select-none"
        style={{
          width: 'min(540px, calc(100vw - 18px))',
          padding: '5px 6px',
          touchAction: 'none',
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
          background: isDark
            ? 'linear-gradient(180deg, rgba(24, 30, 39, 0.84) 0%, rgba(15, 19, 26, 0.78) 100%)'
            : 'linear-gradient(180deg, rgba(255, 255, 255, 0.82) 0%, rgba(246, 244, 238, 0.72) 100%)',
          backdropFilter: 'blur(34px) saturate(215%)',
          WebkitBackdropFilter: 'blur(34px) saturate(215%)',
          border: isDark ? '1px solid rgba(255, 255, 255, 0.14)' : '1px solid rgba(255, 255, 255, 0.96)',
          boxShadow: isDark
            ? '0 22px 48px -12px rgba(0,0,0,0.68), inset 0 1px 0 rgba(255,255,255,0.14)'
            : '0 22px 46px -14px rgba(17,24,30,0.20), 0 6px 16px -4px rgba(17,24,30,0.08), inset 0 1.5px 0 rgba(255,255,255,1)',
        }}
      >
        {/* Sliding & Draggable Liquid Glass Lens Bubble */}
        {bubbleStyle.width > 0 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[5px] bottom-[5px] left-0 rounded-full z-[1]"
            style={{
              width: `${bubbleStyle.width}px`,
              transform: `translate3d(${bubbleStyle.left}px, 0, 0) scale(${bubbleStyle.scaleX}, ${bubbleStyle.scaleY})`,
              transformOrigin: 'center center',
              transition: bubbleStyle.animate
                ? 'transform 0.44s cubic-bezier(0.32, 1.28, 0.44, 1), width 0.36s cubic-bezier(0.32, 1.28, 0.44, 1), background 0.2s ease, box-shadow 0.2s ease'
                : 'width 0.14s ease, background 0.16s ease, box-shadow 0.16s ease',
              background: dragging
                ? isDark
                  ? 'linear-gradient(180deg, rgba(52, 211, 153, 0.32) 0%, rgba(52, 211, 153, 0.14) 100%)'
                  : 'linear-gradient(180deg, rgba(255, 255, 255, 0.76) 0%, rgba(220, 244, 239, 0.62) 100%)'
                : isDark
                ? 'linear-gradient(180deg, rgba(52, 211, 153, 0.22) 0%, rgba(52, 211, 153, 0.10) 100%)'
                : 'linear-gradient(180deg, rgba(255, 255, 255, 0.98) 0%, rgba(236, 247, 244, 0.90) 100%)',
              border: dragging
                ? isDark
                  ? '1.5px solid rgba(52, 211, 153, 0.55)'
                  : '1.5px solid rgba(255, 255, 255, 1)'
                : isDark
                ? '1px solid rgba(52, 211, 153, 0.36)'
                : '1px solid rgba(14, 107, 94, 0.16)',
              boxShadow: isDark
                ? '0 8px 22px -6px rgba(0, 0, 0, 0.50), inset 0 1px 0 rgba(255, 255, 255, 0.22)'
                : '0 8px 20px -5px rgba(14, 107, 94, 0.22), 0 2px 6px rgba(17, 24, 30, 0.06), inset 0 1.5px 1px rgba(255, 255, 255, 1)',
            }}
          >
            <div
              className="absolute top-[2px] left-[14%] right-[14%] h-[36%] rounded-full pointer-events-none"
              style={{
                background: 'linear-gradient(180deg, rgba(255, 255, 255, 0.80) 0%, rgba(255, 255, 255, 0) 100%)',
                opacity: isDark ? 0.25 : 0.9,
              }}
            />
          </div>
        )}

        {DOCK_ITEMS.map((item, idx) => {
          const isActive = idx === displayIdx;
          const IconComp = item.Icon;
          return (
            <button
              key={item.id}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              type="button"
              onClick={(e) => {
                // PointerUp already handles selection cleanly; prevent double-fires on keyboard Enter/Space only
                if (e.detail === 0) onSelect(item.id);
              }}
              className="relative z-[2] flex-1 min-w-0 h-[52px] flex flex-col items-center justify-center gap-[2px] rounded-full border-0 bg-transparent cursor-pointer transition-colors duration-200"
              style={{
                color: isActive ? 'var(--accent-primary)' : 'var(--ink-secondary)',
                touchAction: 'none',
              }}
            >
              <IconComp
                className={`w-[19px] h-[19px] transition-transform duration-200 ${
                  isActive ? '-translate-y-[1px] scale-110' : ''
                }`}
              />
              <span
                className={`text-[10.5px] sm:text-[11.5px] leading-tight whitespace-nowrap tracking-tight ${
                  isActive ? 'font-bold' : 'font-semibold'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
