let sharedCtx: AudioContext | null = null;

export function playChessSound(kind: 'move' | 'capture' | 'check', enabled: boolean) {
  if (!enabled) return;
  try {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    if (!sharedCtx) sharedCtx = new AudioCtor();
    if (sharedCtx.state === 'suspended') {
      sharedCtx.resume().catch(() => {});
    }
    const now = sharedCtx.currentTime;
    const tone = (f0: number, f1: number, dur: number, vol: number, type: OscillatorType, offset: number) => {
      if (!sharedCtx) return;
      const osc = sharedCtx.createOscillator();
      const gain = sharedCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, now + offset);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, f1), now + offset + dur);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(vol, now + offset + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);
      osc.connect(gain);
      gain.connect(sharedCtx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.01);
    };

    if (kind === 'check') {
      tone(520, 740, 0.11, 0.14, 'sine', 0);
      tone(780, 620, 0.14, 0.1, 'triangle', 0.06);
    } else if (kind === 'capture') {
      tone(260, 95, 0.085, 0.22, 'triangle', 0);
      tone(420, 180, 0.055, 0.12, 'sine', 0.025);
    } else {
      tone(310, 125, 0.065, 0.16, 'triangle', 0);
    }
  } catch {
    // ignore audio failures
  }
}
