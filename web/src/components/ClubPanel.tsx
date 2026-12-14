import React, { useEffect, useState } from 'react';
import { api } from '../api';
import type { PuzzleItem, UserProfile } from '../types';

interface Props {
  user: UserProfile | null;
  token: string;
  currentFen: string;
  mistakes: PuzzleItem[];
  isDark: boolean;
  onUserUpdated: (u: UserProfile) => void;
  onOpenAccount: () => void;
  onGoPuzzles: () => void;
}

export const ClubPanel: React.FC<Props> = ({
  user,
  token,
  currentFen,
  mistakes,
  isDark,
  onUserUpdated,
  onOpenAccount,
  onGoPuzzles,
}) => {
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [clubName, setClubName] = useState('');
  const [maxStudents, setMaxStudents] = useState(30);
  const [hwFen, setHwFen] = useState(currentFen);
  const [hwSan, setHwSan] = useState('');
  const [hwMotif, setHwMotif] = useState('שיעורי בית מהמאמן');
  const [hwTarget, setHwTarget] = useState<string>('ALL');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setHwFen(currentFen);
  }, [currentFen]);

  const loadOverview = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await api.getClubOverview(token);
      setOverview(res.overview);
    } catch {
      setOverview(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.club_id && token) {
      loadOverview();
    } else {
      setOverview(null);
    }
  }, [user?.club_id, token]);

  if (!user) {
    return (
      <div dir="rtl" className="atelier-glass rounded-[26px] p-6 max-w-2xl mx-auto text-right space-y-4">
        <h2 className="font-editorial text-2xl font-bold">מצב מועדון, חוגים ובתי ספר</h2>
        <p className="text-sm leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
          כדי להקים מועדון למאמן או להצטרף כחלק מחוג עם קוד תלמיד (<code>RUB-XXXXX</code>), יש להתחבר או להירשם בחינם דרך לשונית <strong>חשבון</strong> בסרגל התחתון.
        </p>
        <button
          type="button"
          onClick={onOpenAccount}
          className="px-6 h-11 rounded-full text-sm font-bold cursor-pointer border-0"
          style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
        >
          פתיחת חלון התחברות / הרשמה
        </button>
      </div>
    );
  }

  if (!user.club_id) {
    return (
      <div dir="rtl" className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="atelier-glass rounded-[26px] p-5 space-y-3">
          <h3 className="font-editorial text-xl font-bold pb-2 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
            הצטרפות תלמיד לחוג / מועדון
          </h3>
          <p className="text-sm" style={{ color: 'var(--ink-secondary)' }}>
            קיבלת קוד מועדון מהמאמן שלך? הזן אותו כאן וקבל גישה מלאה לחידות ולמאמן של החוג.
          </p>
          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            placeholder="לדוגמה: RUB-7K4M2"
            className="w-full h-10 px-3 rounded-xl border text-sm outline-none"
            style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
          />
          <button
            type="button"
            onClick={async () => {
              setErr('');
              setMsg('');
              try {
                const res = await api.joinClub(joinCode, token);
                onUserUpdated(res.user);
                setMsg(`הצטרפת בהצלחה למועדון ${res.club.name}`);
              } catch (e: any) {
                setErr(e.message);
              }
            }}
            className="w-full h-10 rounded-full text-sm font-bold cursor-pointer border-0"
            style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
          >
            הצטרף למועדון
          </button>
        </div>

        <div className="atelier-glass rounded-[26px] p-5 space-y-3">
          <h3 className="font-editorial text-xl font-bold pb-2 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
            הקמת מועדון למאמנים
          </h3>
          <p className="text-sm" style={{ color: 'var(--ink-secondary)' }}>
            מדריך חוג או מורה שחמט? פתח קבוצה, קבל קוד הצטרפות לתלמידים, ועקוב אחרי ההתקדמות והדיוק של כל תלמיד.
          </p>
          <input
            type="text"
            value={clubName}
            onChange={(e) => setClubName(e.target.value)}
            placeholder="שם המועדון / החוג"
            className="w-full h-10 px-3 rounded-xl border text-sm outline-none"
            style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
          />
          <input
            type="number"
            min={5}
            max={200}
            value={maxStudents}
            onChange={(e) => setMaxStudents(Number(e.target.value))}
            className="w-full h-10 px-3 rounded-xl border text-sm outline-none"
            style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
          />
          <button
            type="button"
            onClick={async () => {
              setErr('');
              setMsg('');
              try {
                const res = await api.createClub(clubName, maxStudents, token);
                onUserUpdated(res.user);
                setMsg(`המועדון הוקם! קוד הצטרפות: ${res.club.access_code}`);
              } catch (e: any) {
                setErr(e.message);
              }
            }}
            className="w-full h-10 rounded-full text-sm font-bold cursor-pointer border-0"
            style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
          >
            צור מועדון וקבל קוד לתלמידים
          </button>
        </div>
        {(err || msg) && (
          <div className="md:col-span-2 text-sm font-semibold px-4">
            {err && <span className="text-red-500">{err}</span>}
            {msg && <span style={{ color: 'var(--accent-primary)' }}>{msg}</span>}
          </div>
        )}
      </div>
    );
  }

  if (loading || !overview) {
    return (
      <div dir="rtl" className="atelier-glass rounded-[26px] p-6 text-center text-sm" style={{ color: 'var(--ink-secondary)' }}>
        טוען נתוני מועדון...
      </div>
    );
  }

  const { club, students, summary } = overview;
  const isCoach = club.coach_user_id === user.id;

  if (!isCoach) {
    const solvedTotal = mistakes.reduce((acc, m) => acc + Number(m.solved_count || 0), 0);
    const masteredTotal = mistakes.filter((m) => m.mastered).length;
    return (
      <div dir="rtl" className="atelier-glass rounded-[26px] p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
          <h2 className="font-editorial text-2xl font-bold">אזור תלמיד · {club.name}</h2>
          <span className="font-mono-num text-xs font-semibold px-3 py-1 rounded-full" style={{ background: 'var(--accent-tint)', color: 'var(--accent-primary)' }}>
            Club Active
          </span>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className="p-4 rounded-2xl border" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
            <div className="font-mono-num text-2xl font-extrabold">{mistakes.length}</div>
            <div className="text-xs" style={{ color: 'var(--ink-secondary)' }}>חידות בבנק</div>
          </div>
          <div className="p-4 rounded-2xl border" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
            <div className="font-mono-num text-2xl font-extrabold">{solvedTotal}</div>
            <div className="text-xs" style={{ color: 'var(--ink-secondary)' }}>פתרונות מוצלחים</div>
          </div>
          <div className="p-4 rounded-2xl border" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
            <div className="font-mono-num text-2xl font-extrabold">{masteredTotal}</div>
            <div className="text-xs" style={{ color: 'var(--ink-secondary)' }}>עמדות שנשלטו</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onGoPuzzles}
          className="w-full h-11 rounded-full text-sm font-bold cursor-pointer border-0"
          style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
        >
          עבור לתרגול חידות ושיעורי בית
        </button>
      </div>
    );
  }

  const topMotif = summary.common_club_motifs?.[0]?.[0] || 'טרם נרשמו טעויות';

  return (
    <div dir="rtl" className="atelier-glass rounded-[26px] p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="font-editorial text-2xl font-bold">דשבורד מאמן · {club.name}</h2>
        <span className="font-mono-num text-xs font-bold px-3 py-1 rounded-full" style={{ background: 'var(--accent-tint)', color: 'var(--accent-primary)' }}>
          קוד הצטרפות: {club.access_code}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl border" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
          <div className="font-mono-num text-xl font-extrabold">{summary.total_students} / {club.max_students}</div>
          <div className="text-xs" style={{ color: 'var(--ink-secondary)' }}>תלמידים רשומים</div>
        </div>
        <div className="p-3.5 rounded-2xl border" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
          <div className="font-mono-num text-xl font-extrabold">{summary.active_this_week}</div>
          <div className="text-xs" style={{ color: 'var(--ink-secondary)' }}>פעילים השבוע</div>
        </div>
        <div className="p-3.5 rounded-2xl border" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
          <div className="font-mono-num text-xl font-extrabold">{summary.total_solved_week}</div>
          <div className="text-xs" style={{ color: 'var(--ink-secondary)' }}>חידות השבוע</div>
        </div>
        <div className="p-3.5 rounded-2xl border" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
          <div className="text-sm font-bold truncate">{topMotif}</div>
          <div className="text-xs" style={{ color: 'var(--ink-secondary)' }}>טעות נפוצה בחוג</div>
        </div>
      </div>

      {students.length > 0 ? (
        <div className="overflow-x-auto rounded-2xl border" style={{ borderColor: 'var(--border-hairline)' }}>
          <table className="w-full text-sm text-right">
            <thead style={{ background: 'var(--bg-subtle)' }}>
              <tr>
                <th className="p-3 font-bold">תלמיד</th>
                <th className="p-3 font-bold">משחקים</th>
                <th className="p-3 font-bold">חידות השבוע</th>
                <th className="p-3 font-bold">דיוק</th>
                <th className="p-3 font-bold">דגשים לשיפור</th>
              </tr>
            </thead>
            <tbody>
              {students.map((s: any) => (
                <tr key={s.id} className="border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                  <td className="p-3 font-semibold">{s.display_name}</td>
                  <td className="p-3 font-mono-num">{s.games_count}</td>
                  <td className="p-3 font-mono-num">{s.puzzles_solved_week} / {s.puzzles_attempts_week}</td>
                  <td className="p-3 font-mono-num">{s.accuracy_pct}%</td>
                  <td className="p-3 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                    {s.top_motifs?.length ? s.top_motifs.map(([m, c]: [string, number]) => `${m} (${c})`).join(', ') : 'אין נתונים'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm" style={{ color: 'var(--ink-secondary)' }}>
          עדיין אין תלמידים רשומים. שתף עם התלמידים את הקוד <strong>{club.access_code}</strong>.
        </p>
      )}

      {students.length > 0 && (
        <div className="p-4 rounded-2xl border space-y-3" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
          <h4 className="font-bold text-sm">שליחת חידת שיעורי בית</h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={hwTarget}
              onChange={(e) => setHwTarget(e.target.value)}
              className="h-10 px-3 rounded-xl border text-xs outline-none"
              style={{ background: 'var(--bg-surface-solid)', borderColor: 'var(--border-hairline)' }}
            >
              <option value="ALL">כל תלמידי המועדון</option>
              {students.map((s: any) => (
                <option key={s.id} value={s.id}>{s.display_name}</option>
              ))}
            </select>
            <input
              type="text"
              value={hwSan}
              onChange={(e) => setHwSan(e.target.value)}
              placeholder="מסע פתרון (למשל Nf7)"
              className="h-10 px-3 rounded-xl border text-xs outline-none"
              style={{ background: 'var(--bg-surface-solid)', borderColor: 'var(--border-hairline)' }}
            />
            <input
              type="text"
              value={hwMotif}
              onChange={(e) => setHwMotif(e.target.value)}
              placeholder="נושא טקטי"
              className="h-10 px-3 rounded-xl border text-xs outline-none"
              style={{ background: 'var(--bg-surface-solid)', borderColor: 'var(--border-hairline)' }}
            />
          </div>
          <input
            type="text"
            value={hwFen}
            onChange={(e) => setHwFen(e.target.value)}
            placeholder="FEN לתרגול"
            className="w-full h-10 px-3 rounded-xl border text-xs font-mono-num outline-none"
            style={{ background: 'var(--bg-surface-solid)', borderColor: 'var(--border-hairline)' }}
          />
          <button
            type="button"
            onClick={async () => {
              setErr('');
              setMsg('');
              try {
                const res = await api.assignHomework(
                  {
                    club_id: club.id,
                    fen: hwFen,
                    best_san: hwSan,
                    motif: hwMotif,
                    target_user_id: hwTarget === 'ALL' ? null : hwTarget,
                  },
                  token
                );
                setMsg(`החידה נשלחה ל-${res.assigned_count} תלמידים!`);
              } catch (e: any) {
                setErr(e.message);
              }
            }}
            className="px-5 h-10 rounded-full text-xs font-bold cursor-pointer border-0"
            style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
          >
            שלח חידה לתלמידים
          </button>
          {err && <p className="text-xs text-red-500 font-semibold">{err}</p>}
          {msg && <p className="text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>{msg}</p>}
        </div>
      )}
    </div>
  );
};
