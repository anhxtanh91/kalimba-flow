/**
 * Bộ tổng hợp âm thanh Kalimba bằng Web Audio API.
 * Hỗ trợ đầy đủ dải tần từ F3 (đàn 21 phím) đến E6 (17/21 phím).
 */
export class KalimbaAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.dryGain = null;
    this.wetGain = null;
    this.reverbNode = null;
    this.noiseBuffer = null;
    this.volume = 0.85;
    this.muted = false;
    this.activeVoices = 0;
    this.isMobile =
      (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
      (typeof window !== 'undefined' && window.innerWidth <= 900);
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
      compressor.knee.setValueAtTime(16, this.ctx.currentTime);
      compressor.ratio.setValueAtTime(4, this.ctx.currentTime);
      compressor.attack.setValueAtTime(0.004, this.ctx.currentTime);
      compressor.release.setValueAtTime(0.18, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime);

      this.dryGain = this.ctx.createGain();
      this.dryGain.gain.setValueAtTime(0.88, this.ctx.currentTime);
      this.dryGain.connect(compressor);

      if (this.isMobile) {
        // Trên di động: dùng DelayNode siêu nhẹ thay cho ConvolverNode FFT nặng CPU
        const delay = this.ctx.createDelay(0.25);
        delay.delayTime.setValueAtTime(0.085, this.ctx.currentTime);
        this.wetGain = this.ctx.createGain();
        this.wetGain.gain.setValueAtTime(0.15, this.ctx.currentTime);
        delay.connect(this.wetGain);
        this.wetGain.connect(compressor);
        this.reverbNode = delay;
      } else {
        this.wetGain = this.ctx.createGain();
        this.wetGain.gain.setValueAtTime(0.24, this.ctx.currentTime);
        this.reverbNode = this.ctx.createConvolver();
        this.reverbNode.buffer = this._createWarmImpulseResponse(1.4, 2.8);
        this.reverbNode.connect(this.wetGain);
        this.wetGain.connect(compressor);
        this.noiseBuffer = this._createPluckNoiseBuffer();
      }

      compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    this.ensureContext();
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, val));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  /**
   * Gảy một phím đàn dựa trên thông tin phím (tine object) và tổng số phím hiện tại.
   */
  pluck(tine, totalTines = 17, velocity = 0.85, durationHint = 1.6) {
    if (!tine || !tine.freq || this.muted || this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freq = tine.freq;

    const busy = this.activeVoices >= (this.isMobile ? 6 : 8);
    const pitchFactor = Math.max(0.45, Math.min(1.5, 420 / freq));
    const maxDecay = busy ? 1.2 : (this.isMobile ? 1.85 : 2.6);
    const decayTime = Math.min(maxDecay, Math.max(0.5, durationHint * 0.85 + 0.68 * pitchFactor));

    if (this.isMobile) {
      // Nhánh siêu nhẹ cho di động: chỉ 5 WebAudio node mỗi lần gảy (giảm ~70% tải CPU âm thanh)
      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.linearRampToValueAtTime(0.42 * velocity, now + 0.004);
      voiceGain.gain.exponentialRampToValueAtTime(0.0008, now + decayTime);
      voiceGain.connect(this.dryGain);
      if (this.reverbNode) voiceGain.connect(this.reverbNode);

      this.activeVoices++;
      const oscFund = ctx.createOscillator();
      oscFund.type = 'sine';
      oscFund.frequency.setValueAtTime(freq, now);
      oscFund.connect(voiceGain);
      oscFund.onended = () => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
        voiceGain.disconnect();
      };
      oscFund.start(now);
      oscFund.stop(now + decayTime + 0.04);

      if (!busy) {
        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(freq * 2.0, now);
        gain2.gain.setValueAtTime(0.0001, now);
        gain2.gain.linearRampToValueAtTime(0.1 * velocity, now + 0.003);
        gain2.gain.exponentialRampToValueAtTime(0.0005, now + Math.min(0.42, decayTime * 0.35));
        osc2.connect(gain2);
        gain2.connect(this.dryGain);
        osc2.onended = () => gain2.disconnect();
        osc2.start(now);
        osc2.stop(now + 0.45);
      }
      return;
    }

    const center = (totalTines - 1) / 2;
    const half = Math.max(1, center);
    const panAmount = Math.max(-0.6, Math.min(0.6, ((tine.index - center) / half) * 0.55));

    let panner = null;
    let outputNode;
    if (typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(panAmount, now);
      panner.connect(this.dryGain);
      panner.connect(this.reverbNode);
      outputNode = panner;
    } else {
      outputNode = this.dryGain;
    }

    const warmthFilter = ctx.createBiquadFilter();
    warmthFilter.type = 'lowpass';
    warmthFilter.frequency.setValueAtTime(Math.min(7200, freq * 6.5), now);
    warmthFilter.frequency.exponentialRampToValueAtTime(Math.max(820, freq * 2.1), now + 0.35);
    warmthFilter.Q.setValueAtTime(1.1, now);
    warmthFilter.connect(outputNode);

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(0.42 * velocity, now + 0.004);
    voiceGain.gain.exponentialRampToValueAtTime(0.0008, now + decayTime);
    voiceGain.connect(warmthFilter);

    this.activeVoices++;
    const oscFund = ctx.createOscillator();
    oscFund.type = 'sine';
    oscFund.frequency.setValueAtTime(freq, now);
    oscFund.connect(voiceGain);
    oscFund.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      voiceGain.disconnect();
      warmthFilter.disconnect();
      if (panner) panner.disconnect();
    };
    oscFund.start(now);
    oscFund.stop(now + decayTime + 0.05);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2.0, now);
    gain2.gain.setValueAtTime(0.0001, now);
    gain2.gain.linearRampToValueAtTime(0.11 * velocity, now + 0.003);
    gain2.gain.exponentialRampToValueAtTime(0.0005, now + Math.min(0.55, decayTime * 0.4));
    osc2.connect(gain2);
    gain2.connect(warmthFilter);
    osc2.onended = () => gain2.disconnect();
    osc2.start(now);
    osc2.stop(now + 0.6);

    const oscMetal = ctx.createOscillator();
    const gainMetal = ctx.createGain();
    oscMetal.type = 'sine';
    oscMetal.frequency.setValueAtTime(freq * 2.92, now);
    gainMetal.gain.setValueAtTime(0.0001, now);
    gainMetal.gain.linearRampToValueAtTime(0.095 * velocity, now + 0.002);
    gainMetal.gain.exponentialRampToValueAtTime(0.0004, now + 0.14);
    oscMetal.connect(gainMetal);
    gainMetal.connect(outputNode);
    oscMetal.onended = () => gainMetal.disconnect();
    oscMetal.start(now);
    oscMetal.stop(now + 0.16);

    if (!busy && freq * 5.4 < 9500) {
      const oscShimmer = ctx.createOscillator();
      const gainShimmer = ctx.createGain();
      oscShimmer.type = 'sine';
      oscShimmer.frequency.setValueAtTime(freq * 5.42, now);
      gainShimmer.gain.setValueAtTime(0.0001, now);
      gainShimmer.gain.linearRampToValueAtTime(0.035 * velocity, now + 0.0015);
      gainShimmer.gain.exponentialRampToValueAtTime(0.0003, now + 0.065);
      oscShimmer.connect(gainShimmer);
      gainShimmer.connect(outputNode);
      oscShimmer.onended = () => gainShimmer.disconnect();
      oscShimmer.start(now);
      oscShimmer.stop(now + 0.08);
    }

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(Math.min(4800, Math.max(1200, freq * 3)), now);
      bp.Q.setValueAtTime(2.4, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.055 * velocity, now);
      nGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.018);
      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(outputNode);
      noise.onended = () => {
        bp.disconnect();
        nGain.disconnect();
      };
      noise.start(now);
      noise.stop(now + 0.025);
    }
  }

  playMetronomeClick(isAccent = false) {
    if (this.muted || this.volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isAccent ? 980 : 720, now);
    osc.frequency.exponentialRampToValueAtTime(isAccent ? 520 : 410, now + 0.025);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(isAccent ? 0.15 : 0.09, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.042);

    osc.connect(gain);
    gain.connect(this.masterGain || ctx.destination);
    osc.onended = () => gain.disconnect();
    osc.start(now);
    osc.stop(now + 0.046);
  }

  _createPluckNoiseBuffer() {
    const length = Math.floor(this.ctx.sampleRate * 0.03);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.25));
    }
    return buffer;
  }

  _createWarmImpulseResponse(seconds, decay) {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const impulse = this.ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, decay);
        const white = (Math.random() * 2 - 1) * env;
        prev = prev * 0.55 + white * 0.45;
        data[i] = prev;
      }
    }
    return impulse;
  }
}
