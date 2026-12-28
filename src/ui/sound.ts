/* GPL-3.0-only — see ADDITIONAL_TERMS.md */
let context: AudioContext | null = null;
let silentUntil = 0;

/** Plays a short tone. Calls that follow while it still sounds are ignored. */
export function beep(hz: number, ms: number): void {
  const now = performance.now();
  if (now < silentUntil) return;
  silentUntil = now + ms + 100;
  try {
    context ??= new AudioContext();
    void context.resume();
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = hz;
    volume.gain.value = 0.2;
    tone.connect(volume).connect(context.destination);
    tone.start();
    tone.stop(context.currentTime + ms / 1000);
  } catch {
    /* no sound available */
  }
}
