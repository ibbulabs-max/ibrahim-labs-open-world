class WorldAudioEngine {
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  public muted = false;

  public unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.osc = this.ctx.createOscillator();
      this.gain = this.ctx.createGain();
      this.osc.type = "triangle";
      this.osc.frequency.value = 65;
      this.gain.gain.value = 0;
      this.osc.connect(this.gain);
      this.gain.connect(this.ctx.destination);
      this.osc.start();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  public updateSpeed(speedRatio: number, paused: boolean) {
    if (!this.ctx || !this.osc || !this.gain) return;
    const t = this.ctx.currentTime;
    if (this.muted || paused) {
      this.gain.gain.setTargetAtTime(0, t, 0.08);
      return;
    }
    const clamped = Math.min(1, Math.max(0, Math.abs(speedRatio)));
    this.osc.frequency.setTargetAtTime(62 + clamped * 120, t, 0.06);
    this.gain.gain.setTargetAtTime(0.015 + clamped * 0.035, t, 0.06);
  }

  public playBeaconChime(done = false) {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const notes = done ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = "sine";
      o.frequency.value = freq;
      const start = this.ctx.currentTime + idx * 0.09;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.11, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(start);
      o.stop(start + 0.34);
    });
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    this.updateSpeed(0, this.muted);
    return this.muted;
  }

  public dispose() {
    try {
      this.osc?.stop();
      this.ctx?.close();
    } catch {
      // Ignore audio teardown error
    }
  }
}

export const worldAudio = new WorldAudioEngine();
