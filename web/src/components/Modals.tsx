import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, KeyRound, Sparkles, Sun, Moon, LogOut, CheckCircle2 } from 'lucide-react';
import type { AiEngineMode, BoardTheme, SkillLevel, UiTheme, UserProfile } from '../types';
import { api } from '../api';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  uiTheme: UiTheme;
  setUiTheme: (t: UiTheme) => void;
  boardTheme: BoardTheme;
  setBoardTheme: (b: BoardTheme) => void;
  skillLevel: SkillLevel;
  setSkillLevel: (s: SkillLevel) => void;
  aiMode: AiEngineMode;
  setAiMode: (m: AiEngineMode) => void;
  geminiKey: string;
  setGeminiKey: (k: string) => void;
  onOpenAccount: () => void;
  isPaidUser?: boolean;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  uiTheme,
  setUiTheme,
  boardTheme,
  setBoardTheme,
  skillLevel,
  setSkillLevel,
  aiMode,
  setAiMode,
  geminiKey,
  setGeminiKey,
  onOpenAccount,
  isPaidUser = false,
}) => {
  const [draftKey, setDraftKey] = useState(geminiKey);
  const [feedback, setFeedback] = useState('');

  const handleSaveKey = () => {
    const cleaned = draftKey.trim().replace(/[\s"']/g, '');
    setGeminiKey(cleaned);
    if (cleaned) {
      setAiMode('gemini');
      setFeedback('המפתח נשמר בדפדפן ויישמר גם ברענון הבא.');
    } else {
      setFeedback('לא הוזן מפתח תקין.');
    }
  };

  const handleClearKey = () => {
    setDraftKey('');
    setGeminiKey('');
    setAiMode('free');
    setFeedback('המפתח הוסר מהדפדפן.');
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-3 sm:p-6 bg-black/35 backdrop-blur-sm"
        >
          <motion.div
            dir="rtl"
            initial={{ y: 40, opacity: 0, scale: 0.97 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 30, opacity: 0, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="atelier-glass w-full max-w-md rounded-[28px] p-5 sm:p-6 max-h-[84vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 mb-4 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
              <h2 className="font-editorial text-xl font-bold">הגדרות האטלייה</h2>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-5 text-sm">
              <div>
                <div className="text-xs font-semibold mb-2" style={{ color: 'var(--ink-secondary)' }}>מצב תצוגה</div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'light' as UiTheme, label: 'אטלייה בהיר', Icon: Sun },
                    { id: 'dark' as UiTheme, label: 'אובסידיאן כהה', Icon: Moon },
                  ].map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setUiTheme(id)}
                      className="h-10 rounded-full font-semibold flex items-center justify-center gap-2 transition cursor-pointer border"
                      style={
                        uiTheme === id
                          ? { background: 'var(--accent-primary)', color: uiTheme === 'dark' ? '#071310' : '#fff', borderColor: 'transparent' }
                          : { background: 'var(--bg-subtle)', color: 'var(--ink-primary)', borderColor: 'var(--border-hairline)' }
                      }
                    >
                      <Icon className="w-4 h-4" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold mb-2" style={{ color: 'var(--ink-secondary)' }}>עיצוב לוח השחמט</div>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { id: 'slate' as BoardTheme, label: 'צפחה' },
                    { id: 'walnut' as BoardTheme, label: 'אגוז' },
                    { id: 'emerald' as BoardTheme, label: 'טורניר' },
                    { id: 'obsidian' as BoardTheme, label: 'לילה' },
                  ].map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBoardTheme(b.id)}
                      className="h-9 rounded-full text-xs font-semibold transition cursor-pointer border"
                      style={
                        boardTheme === b.id
                          ? { background: 'var(--accent-primary)', color: uiTheme === 'dark' ? '#071310' : '#fff', borderColor: 'transparent' }
                          : { background: 'var(--bg-subtle)', color: 'var(--ink-primary)', borderColor: 'var(--border-hairline)' }
                      }
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold mb-2" style={{ color: 'var(--ink-secondary)' }}>רמת ניתוח</div>
                <div className="grid grid-cols-2 gap-2">
                  {(['מתחיל', 'מתקדם'] as SkillLevel[]).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setSkillLevel(lvl)}
                      className="h-10 rounded-full font-semibold transition cursor-pointer border"
                      style={
                        skillLevel === lvl
                          ? { background: 'var(--accent-primary)', color: uiTheme === 'dark' ? '#071310' : '#fff', borderColor: 'transparent' }
                          : { background: 'var(--bg-subtle)', color: 'var(--ink-primary)', borderColor: 'var(--border-hairline)' }
                      }
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold mb-2" style={{ color: 'var(--ink-secondary)' }}>מנוע בינה מלאכותית</div>
                {isPaidUser && (
                  <div className="mb-2.5 px-3 py-2 rounded-xl text-xs font-semibold border" style={{ background: 'var(--accent-tint)', color: 'var(--accent-primary)', borderColor: 'var(--border-hairline)' }}>
                    מנוי Pro / מועדון פעיל — מנוע Gemini של האתר פועל עבורך אוטומטית ללא צורך במפתח אישי.
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 mb-3">
                  {[
                    { id: 'free' as AiEngineMode, label: 'מנוע חינמי' },
                    { id: 'gemini' as AiEngineMode, label: 'Gemini שלי' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAiMode(m.id)}
                      className="h-10 rounded-full font-semibold transition cursor-pointer border"
                      style={
                        aiMode === m.id
                          ? { background: 'var(--accent-primary)', color: uiTheme === 'dark' ? '#071310' : '#fff', borderColor: 'transparent' }
                          : { background: 'var(--bg-subtle)', color: 'var(--ink-primary)', borderColor: 'var(--border-hairline)' }
                      }
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--ink-secondary)' }}>
                  מפתח Gemini אישי (נשמר בדפדפן בלבד):
                </label>
                <div className="flex items-center gap-2 mb-2">
                  <KeyRound className="w-4 h-4 shrink-0" style={{ color: 'var(--ink-secondary)' }} />
                  <input
                    type="password"
                    value={draftKey}
                    onChange={(e) => setDraftKey(e.target.value)}
                    placeholder="הדבק מפתח AIza..."
                    className="w-full h-10 px-3 rounded-xl border text-sm outline-none"
                    style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)', color: 'var(--ink-primary)' }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleSaveKey}
                    className="h-9 rounded-full text-xs font-bold cursor-pointer border-0"
                    style={{ background: 'var(--accent-primary)', color: uiTheme === 'dark' ? '#071310' : '#fff' }}
                  >
                    שמור מפתח
                  </button>
                  <button
                    type="button"
                    onClick={handleClearKey}
                    className="h-9 rounded-full text-xs font-semibold cursor-pointer border"
                    style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
                  >
                    הסר מפתח
                  </button>
                </div>
                {feedback && <p className="mt-2 text-xs font-medium" style={{ color: 'var(--accent-primary)' }}>{feedback}</p>}
              </div>

              <div className="pt-3 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAccount();
                  }}
                  className="w-full h-10 rounded-full text-xs font-bold border cursor-pointer"
                  style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)', color: 'var(--accent-primary)' }}
                >
                  ניהול חשבון, התחברות וקוד Pro
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile | null;
  token: string;
  usageCount: number;
  freeLimit: number;
  isDark: boolean;
  onAuthSuccess: (data: { user: UserProfile; token: string; saved_games: any[]; mistakes: any[]; usage_count: number }) => void;
  onLogout: () => void;
  onUserUpdated: (user: UserProfile) => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  onClose,
  user,
  token,
  usageCount,
  freeLimit,
  isDark,
  onAuthSuccess,
  onLogout,
  onUserUpdated,
}) => {
  const [authTab, setAuthTab] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [code, setCode] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    setOkMsg('');
    setBusy(true);
    try {
      const res = authTab === 'login'
        ? await api.login(email, password)
        : await api.signup(email, password, displayName);
      onAuthSuccess(res);
      setOkMsg('התחברת בהצלחה!');
    } catch (err: any) {
      setErrMsg(err.message || 'שגיאה בהתחברות');
    } finally {
      setBusy(false);
    }
  };

  const handleRedeem = async () => {
    if (!token) {
      setErrMsg('יש להתחבר או להירשם למעלה לפני הפעלת קוד.');
      return;
    }
    setErrMsg('');
    setOkMsg('');
    setBusy(true);
    try {
      const data = await api.redeemCode(code, token);
      onUserUpdated(data.user);
      setOkMsg(`המסלול שודרג בהצלחה ל-${data.res.plan_tier}!`);
      setCode('');
    } catch (err: any) {
      setErrMsg(err.message || 'קוד לא תקין');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-3 sm:p-6 bg-black/35 backdrop-blur-sm"
        >
          <motion.div
            dir="rtl"
            initial={{ y: 40, opacity: 0, scale: 0.97 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 30, opacity: 0, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="atelier-glass w-full max-w-md rounded-[28px] p-5 sm:p-6 max-h-[84vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 mb-4 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
              <h2 className="font-editorial text-xl font-bold">חשבון ומנוי</h2>
              <button type="button" onClick={onClose} className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {user ? (
              <div className="space-y-3 mb-5">
                <div className="p-3.5 rounded-2xl border space-y-1.5" style={{ background: 'var(--accent-tint)', borderColor: 'var(--border-hairline)' }}>
                  <div className="flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                    <div className="text-sm">
                      <div className="font-bold">{user.display_name} · {user.plan_tier.toUpperCase()}</div>
                      <div className="text-xs opacity-75">{user.email}</div>
                    </div>
                  </div>
                  {(user.plan_tier || '').toLowerCase() !== 'free' && (
                    <div className="text-[11px] font-bold pt-1" style={{ color: 'var(--accent-primary)' }}>
                      ✓ כוללת גישה ישירה למנוע Gemini Pro של האתר ללא הגבלה יומית
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full h-10 rounded-full text-xs font-semibold flex items-center justify-center gap-2 border cursor-pointer"
                  style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
                >
                  <LogOut className="w-4 h-4" />
                  <span>התנתק מהחשבון</span>
                </button>
              </div>
            ) : (
              <form onSubmit={handleAuth} className="space-y-3 mb-5">
                <div className="grid grid-cols-2 gap-2 p-1 rounded-full border" style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}>
                  {(['login', 'signup'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setAuthTab(t)}
                      className="h-8 rounded-full text-xs font-bold transition cursor-pointer"
                      style={
                        authTab === t
                          ? { background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }
                          : { color: 'var(--ink-secondary)' }
                      }
                    >
                      {t === 'login' ? 'התחברות' : 'הרשמה חינם'}
                    </button>
                  ))}
                </div>

                {authTab === 'signup' && (
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="שם מלא / כינוי"
                    className="w-full h-10 px-3 rounded-xl border text-sm outline-none"
                    style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
                  />
                )}
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="אימייל (name@example.com)"
                  className="w-full h-10 px-3 rounded-xl border text-sm outline-none"
                  style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="סיסמה (לפחות 6 תווים)"
                  className="w-full h-10 px-3 rounded-xl border text-sm outline-none"
                  style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-10 rounded-full text-sm font-bold cursor-pointer border-0"
                  style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
                >
                  {busy ? 'טוען...' : authTab === 'login' ? 'התחבר' : 'צור חשבון בחינם'}
                </button>
              </form>
            )}

            <div className="pt-4 border-t space-y-3" style={{ borderColor: 'var(--border-hairline)' }}>
              <div className="flex items-center gap-2 text-xs font-bold" style={{ color: 'var(--accent-gold)' }}>
                <Sparkles className="w-4 h-4" />
                <span>מכסה יומית וקודי מועדון / Pro</span>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                במסלול החינמי: נותרו {Math.max(0, freeLimit - usageCount)} מתוך {freeLimit} ניתוחים להיום. יש לך קוד מועדון (RUB-XXXXX) או קוד Pro?
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="הזן קוד..."
                  className="flex-1 h-10 px-3 rounded-xl border text-sm outline-none"
                  style={{ background: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
                />
                <button
                  type="button"
                  disabled={busy || !code.trim()}
                  onClick={handleRedeem}
                  className="px-4 h-10 rounded-full text-xs font-bold cursor-pointer border-0 disabled:opacity-40"
                  style={{ background: 'var(--accent-primary)', color: isDark ? '#071310' : '#fff' }}
                >
                  הפעל
                </button>
              </div>
              {errMsg && <p className="text-xs font-semibold text-red-500">{errMsg}</p>}
              {okMsg && <p className="text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>{okMsg}</p>}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
