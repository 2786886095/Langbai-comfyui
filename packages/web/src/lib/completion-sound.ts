/**
 * Completion sound engine (G4):
 * Supports 4 zero-asset synthesized chimes + user-uploaded custom audio,
 * volume slider (0..100%), and "background only" mode.
 */

export type SoundPreset = 'chime' | 'crystal' | 'soft-bell' | 'retro' | 'custom';

export interface SoundConfig {
  enabled: boolean;
  preset: SoundPreset;
  volume: number; // 0..1
  backgroundOnly: boolean;
  customAudioDataUrl?: string;
  customAudioName?: string;
}

const STORAGE_KEY = 'langbai.soundConfig.v1';

export const DEFAULT_SOUND_CONFIG: SoundConfig = {
  enabled: true,
  preset: 'chime',
  volume: 0.65,
  backgroundOnly: false,
};

export function loadSoundConfig(): SoundConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const legacy = localStorage.getItem('langbai.soundEnabled');
      return { ...DEFAULT_SOUND_CONFIG, enabled: legacy !== '0' };
    }
    const parsed = JSON.parse(raw) as Partial<SoundConfig>;
    return {
      enabled: parsed.enabled ?? true,
      preset: parsed.preset ?? 'chime',
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : 0.65,
      backgroundOnly: Boolean(parsed.backgroundOnly),
      customAudioDataUrl: parsed.customAudioDataUrl,
      customAudioName: parsed.customAudioName,
    };
  } catch {
    return DEFAULT_SOUND_CONFIG;
  }
}

export function saveSoundConfig(cfg: SoundConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    localStorage.setItem('langbai.soundEnabled', cfg.enabled ? '1' : '0');
  } catch {
    // ignore quota errors
  }
}

export function playCompletionChime(override?: Partial<SoundConfig>, isPreview = false): void {
  try {
    const cfg = { ...loadSoundConfig(), ...override };
    if (!isPreview && !cfg.enabled) return;
    if (!isPreview && cfg.backgroundOnly && !document.hidden) return;
    const vol = Math.max(0.01, Math.min(1, cfg.volume));

    if (cfg.preset === 'custom' && cfg.customAudioDataUrl) {
      const audio = new Audio(cfg.customAudioDataUrl);
      audio.volume = vol;
      void audio.play().catch(() => {});
      return;
    }

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const specs: Record<Exclude<SoundPreset, 'custom'>, { freqs: number[]; type: OscillatorType; step: number; dur: number }> = {
      chime: { freqs: [587.33, 880], type: 'sine', step: 0.11, dur: 0.35 },
      crystal: { freqs: [1046.5, 1318.5, 1567.98], type: 'triangle', step: 0.08, dur: 0.32 },
      'soft-bell': { freqs: [523.25, 659.25, 783.99], type: 'sine', step: 0.14, dur: 0.45 },
      retro: { freqs: [440, 554.37, 659.25, 880], type: 'square', step: 0.06, dur: 0.14 },
    };
    const spec = specs[cfg.preset === 'custom' ? 'chime' : cfg.preset];
    const peakGain = (spec.type === 'square' ? 0.05 : 0.14) * vol;

    spec.freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = spec.type;
      osc.frequency.setValueAtTime(freq, now + i * spec.step);
      gain.gain.setValueAtTime(0.001, now + i * spec.step);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + i * spec.step + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * spec.step + spec.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * spec.step);
      osc.stop(now + i * spec.step + spec.dur + 0.04);
    });

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1000);
  } catch {
    // ignore if audio autoplay blocked
  }
}
