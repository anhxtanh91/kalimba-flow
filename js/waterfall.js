import { HAND_COLORS, getKalimbaModel, getTineDisplayLabel } from './kalimba-layout.js';

function parseHexRgb(hex) {
  const clean = hex.replace('#', '');
  return `${parseInt(clean.substring(0, 2), 16)}, ${parseInt(clean.substring(2, 4), 16)}, ${parseInt(clean.substring(4, 6), 16)}`;
}

const HAND_RGB = {
  left: parseHexRgb(HAND_COLORS.left.main),
  center: parseHexRgb(HAND_COLORS.center.main),
  right: parseHexRgb(HAND_COLORS.right.main),
};

function findFirstNoteIndex(notes, minSec) {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (notes[mid].startSec < minSec) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function isMobileViewport() {
  return (
    (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    (typeof window !== 'undefined' && window.innerWidth <= 900)
  );
}

/**
 * Bộ dựng đồ họa nút tròn rơi 60fps bằng HTML5 Canvas.
 * Tự động thích ứng theo số phím của đàn Kalimba đang chọn (8, 10, 15, 17, 21 phím).
 */
export class WaterfallRenderer {
  constructor(canvas, tines = getKalimbaModel(17).tines) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    this.width = 0;
    this.height = 0;
    this.isMobile = isMobileViewport();
    this.dpr = this._computeDpr();

    this.tines = tines;
    this.lookAheadSec = 3.2;
    this.notationMode = 'number';

    this.bursts = [];
    this.rings = [];
    this.laneGlow = new Float32Array(tines.length);
    this.imminent = new Float32Array(tines.length);

    // Tái sử dụng vùng nhớ mỗi frame để tránh GC lag trên điện thoại
    this._chordMap = new Map();
    this._visibleNotes = [];

    // Cache toàn bộ nền sân khấu tĩnh (gradient + làn + vạch đích + vòng tròn nghỉ) vào 1 canvas offscreen
    this._bgCacheKey = '';
    this._bgCanvas = null;

    this._spriteKey = '';
    this._orbSprites = [];
    this._orbGlowSprites = [];
    this._spriteHalfSize = 0;

    this.resize();
  }

  _computeDpr() {
    const raw = window.devicePixelRatio || 1;
    return Math.min(raw, this.isMobile ? 1.25 : 2);
  }

  setTines(tines) {
    this.tines = tines;
    this.laneGlow = new Float32Array(tines.length);
    this.imminent = new Float32Array(tines.length);
    this.bursts = [];
    this.rings = [];
    this._bgCacheKey = '';
    this._spriteKey = '';
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    this.isMobile = isMobileViewport();
    const nextDpr = this._computeDpr();
    const nextW = rect.width;
    const nextH = rect.height;
    const pixelW = Math.round(nextW * nextDpr);
    const pixelH = Math.round(nextH * nextDpr);

    if (
      this.width === nextW &&
      this.height === nextH &&
      this.dpr === nextDpr &&
      this.canvas.width === pixelW &&
      this.canvas.height === pixelH
    ) {
      return false;
    }

    this.width = nextW;
    this.height = nextH;
    this.dpr = nextDpr;
    this.canvas.width = pixelW;
    this.canvas.height = pixelH;
    this._bgCacheKey = '';
    this._spriteKey = '';
    return true;
  }

  setLookAhead(seconds) {
    this.lookAheadSec = Math.max(1.8, Math.min(5.2, seconds));
  }

  setNotationMode(mode) {
    if (this.notationMode !== mode) {
      this.notationMode = mode;
      this._spriteKey = '';
    }
  }

  hasActiveEffects() {
    if (this.rings.length > 0 || this.bursts.length > 0) return true;
    for (let i = 0; i < this.laneGlow.length; i++) {
      if (this.laneGlow[i] > 0.01) return true;
    }
    return false;
  }

  getPxPerSec() {
    if (this.height <= 0) return 100;
    const hitY = this._getHitY();
    const effectiveLookAhead = this._getEffectiveLookAhead(hitY);
    return Math.max(65, (hitY - 12) / effectiveLookAhead);
  }

  _getOrbRadius(laneW) {
    const isCompactHeight = this.height > 0 && this.height < 260;
    const widthCap = isCompactHeight ? laneW * 0.35 : laneW * 0.42;
    const heightCap = isCompactHeight ? Math.max(10.5, this.height * 0.078) : 21;
    return Math.max(8.5, Math.min(20, widthCap, heightCap));
  }

  _getEffectiveLookAhead(hitY) {
    if (hitY < 280) {
      const ratio = Math.max(0.48, hitY / 280);
      return Math.max(1.45, this.lookAheadSec * ratio);
    }
    return this.lookAheadSec;
  }

  _getHitY() {
    const laneW = this.width / Math.max(1, this.tines.length);
    const targetR = this._getOrbRadius(laneW);
    return Math.max(34, this.height - targetR - 7);
  }

  _ensureStaticStageCache(w, h, hitY, laneW, orbRadius) {
    const numTines = this.tines.length;
    const key = `${w}|${h}|${this.dpr}|${numTines}|${hitY.toFixed(1)}|${orbRadius.toFixed(1)}`;
    if (this._bgCacheKey === key && this._bgCanvas) return;
    this._bgCacheKey = key;

    if (!this._bgCanvas) {
      this._bgCanvas = document.createElement('canvas');
    }
    const bgCanvas = this._bgCanvas;
    bgCanvas.width = Math.round(w * this.dpr);
    bgCanvas.height = Math.round(h * this.dpr);
    const bctx = bgCanvas.getContext('2d', { alpha: false });
    bctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Nền sân khấu tối tương phản cao
    const bgGrad = bctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#0f0b09');
    bgGrad.addColorStop(0.78, '#17110e');
    bgGrad.addColorStop(1, '#221813');
    bctx.fillStyle = bgGrad;
    bctx.fillRect(0, 0, w, h);

    // 2. Các làn phím mốc
    for (let i = 0; i < numTines; i++) {
      const tine = this.tines[i];
      if (!tine.isMarked) continue;
      bctx.fillStyle = tine.hand === 'center'
        ? 'rgba(250, 204, 21, 0.09)'
        : 'rgba(255, 244, 228, 0.048)';
      bctx.fillRect(i * laneW, 0, laneW, h);
    }

    // 3. Đường chia làn dọc & đường dẫn tâm (chỉ vẽ 1 lần vào cache offscreen!)
    bctx.lineWidth = 1;
    bctx.strokeStyle = 'rgba(255, 236, 214, 0.07)';
    bctx.beginPath();
    for (let i = 0; i < numTines; i++) {
      const x = i * laneW + 0.5;
      bctx.moveTo(x, 0);
      bctx.lineTo(x, h);
    }
    bctx.stroke();

    bctx.strokeStyle = 'rgba(255, 236, 214, 0.06)';
    bctx.setLineDash([3, 6]);
    bctx.beginPath();
    for (let i = 0; i < numTines; i++) {
      const cx = (i + 0.5) * laneW;
      bctx.moveTo(cx, 0);
      bctx.lineTo(cx, h);
    }
    bctx.stroke();
    bctx.setLineDash([]);

    // 4. Dải sáng + vạch kẻ chạm đích tĩnh
    const bandH = Math.max(22, orbRadius * 1.9);
    const bandGrad = bctx.createLinearGradient(0, hitY - bandH / 2, 0, hitY + bandH / 2);
    bandGrad.addColorStop(0, 'rgba(250, 204, 21, 0)');
    bandGrad.addColorStop(0.5, 'rgba(250, 204, 21, 0.16)');
    bandGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
    bctx.fillStyle = bandGrad;
    bctx.fillRect(0, hitY - bandH / 2, w, bandH);

    bctx.strokeStyle = 'rgba(254, 240, 138, 0.28)';
    bctx.lineWidth = 8;
    bctx.beginPath();
    bctx.moveTo(0, hitY);
    bctx.lineTo(w, hitY);
    bctx.stroke();

    const lineGrad = bctx.createLinearGradient(0, 0, w, 0);
    lineGrad.addColorStop(0, '#fbbf24');
    lineGrad.addColorStop(0.5, '#ffffff');
    lineGrad.addColorStop(1, '#2dd4bf');
    bctx.strokeStyle = lineGrad;
    bctx.lineWidth = 3.5;
    bctx.beginPath();
    bctx.moveTo(0, hitY);
    bctx.lineTo(w, hitY);
    bctx.stroke();

    // 5. N vòng tròn đích ở trạng thái nghỉ (chỉ vẽ 1 lần!)
    const targetR = Math.max(7, orbRadius * 0.86);
    for (let i = 0; i < numTines; i++) {
      const tine = this.tines[i];
      const cx = (i + 0.5) * laneW;
      bctx.fillStyle = 'rgba(18, 13, 10, 0.78)';
      bctx.strokeStyle = tine.isMarked
        ? 'rgba(254, 240, 138, 0.72)'
        : 'rgba(255, 240, 224, 0.38)';
      bctx.lineWidth = tine.isMarked ? 1.8 : 1.3;
      bctx.beginPath();
      bctx.arc(cx, hitY, targetR, 0, Math.PI * 2);
      bctx.fill();
      bctx.stroke();

      bctx.fillStyle = 'rgba(255, 244, 228, 0.35)';
      bctx.beginPath();
      bctx.arc(cx, hitY, 1.8, 0, Math.PI * 2);
      bctx.fill();
    }
  }

  _ensureOrbSprites(orbRadius) {
    const roundedR = Math.round(orbRadius * 2) / 2;
    const key = `${roundedR}|${this.dpr}|${this.notationMode}|${this.tines.length}`;
    if (this._spriteKey === key) return;
    this._spriteKey = key;

    const pad = 10;
    const half = Math.ceil(roundedR + pad);
    const size = half * 2;
    const pxSize = Math.ceil(size * this.dpr);
    const fontSize = Math.max(8.5, Math.min(14.5, Math.floor(roundedR * 0.9)));
    this._spriteHalfSize = half;
    this._orbSprites = new Array(this.tines.length);
    this._orbGlowSprites = new Array(this.tines.length);

    for (let i = 0; i < this.tines.length; i++) {
      const tine = this.tines[i];
      const col = HAND_COLORS[tine.hand];
      const label = getTineDisplayLabel(tine, this.notationMode);

      const drawToCanvas = (isGlow) => {
        const c = document.createElement('canvas');
        c.width = pxSize;
        c.height = pxSize;
        const sctx = c.getContext('2d');
        sctx.scale(this.dpr, this.dpr);

        if (isGlow) {
          const halo = sctx.createRadialGradient(half, half, roundedR * 0.65, half, half, roundedR + pad - 1);
          halo.addColorStop(0, `rgba(${HAND_RGB[tine.hand]}, 0.55)`);
          halo.addColorStop(1, `rgba(${HAND_RGB[tine.hand]}, 0)`);
          sctx.fillStyle = halo;
          sctx.beginPath();
          sctx.arc(half, half, roundedR + pad - 1, 0, Math.PI * 2);
          sctx.fill();
        }

        const orbGrad = sctx.createRadialGradient(
          half - roundedR * 0.3,
          half - roundedR * 0.32,
          roundedR * 0.12,
          half,
          half,
          roundedR
        );
        orbGrad.addColorStop(0, col.light);
        orbGrad.addColorStop(0.55, col.main);
        orbGrad.addColorStop(1, col.dark);

        sctx.fillStyle = orbGrad;
        sctx.beginPath();
        sctx.arc(half, half, roundedR, 0, Math.PI * 2);
        sctx.fill();

        sctx.lineWidth = isGlow ? 2.4 : 1.7;
        sctx.strokeStyle = isGlow ? '#ffffff' : 'rgba(255, 255, 255, 0.75)';
        sctx.stroke();

        sctx.fillStyle = col.text;
        sctx.font = `800 ${fontSize}px "Be Vietnam Pro", system-ui, sans-serif`;
        sctx.textAlign = 'center';
        sctx.textBaseline = 'middle';
        sctx.fillText(label, half, half + 0.5);
        return c;
      };

      this._orbSprites[i] = drawToCanvas(false);
      this._orbGlowSprites[i] = drawToCanvas(true);
    }
  }

  triggerHit(tineIndex) {
    if (tineIndex < 0 || tineIndex >= this.tines.length) return;
    this.laneGlow[tineIndex] = 1.0;

    const tine = this.tines[tineIndex];
    const color = HAND_COLORS[tine.hand];
    const laneW = this.width / this.tines.length;
    const cx = (tineIndex + 0.5) * laneW;
    const hitY = this._getHitY();
    const orbR = this._getOrbRadius(laneW);

    const maxRings = this.isMobile ? 6 : 12;
    if (this.rings.length < maxRings) {
      this.rings.push({
        x: cx,
        y: hitY,
        radius: orbR * 0.85,
        maxRadius: Math.max(24, orbR * 2.15),
        life: 1.0,
        color: color.light,
      });
    }

    const maxBursts = this.isMobile ? 12 : 28;
    const perHit = this.isMobile ? 2 : 4;
    const burstBudget = Math.min(perHit, Math.max(0, maxBursts - this.bursts.length));
    for (let i = 0; i < burstBudget; i++) {
      const angle = -Math.PI * (0.12 + Math.random() * 0.76);
      const speed = 48 + Math.random() * 95;
      this.bursts.push({
        x: cx + (Math.random() - 0.5) * 6,
        y: hitY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 2 + Math.random() * 2.0,
        life: 1.0,
        color: color.light,
      });
    }
  }

  render({
    song,
    currentTime,
    freePlay = false,
    loopA = null,
    loopB = null,
    waitingTines = null,
    dt = 0.016,
  }) {
    if (this.width === 0 || this.height === 0) return;

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const w = this.width;
    const h = this.height;
    const numTines = this.tines.length;
    const laneW = w / numTines;
    const hitY = this._getHitY();
    const effectiveLookAhead = this._getEffectiveLookAhead(hitY);
    const pxPerSec = Math.max(65, (hitY - 12) / effectiveLookAhead);
    const orbRadius = this._getOrbRadius(laneW);

    this._ensureStaticStageCache(w, h, hitY, laneW, orbRadius);
    this._ensureOrbSprites(orbRadius);

    // 1. Vẽ toàn bộ nền + làn + vạch đích + vòng tròn nghỉ chỉ bằng 1 lệnh drawImage!
    ctx.drawImage(this._bgCanvas, 0, 0, w, h);

    // 2. Chỉ vẽ vệt sáng dọc ở các làn đang được gảy
    for (let i = 0; i < numTines; i++) {
      if (this.laneGlow[i] > 0.01) {
        const g = this.laneGlow[i];
        const glowH = h * 0.36;
        ctx.fillStyle = `rgba(${HAND_RGB[this.tines[i].hand]}, ${(g * 0.24).toFixed(3)})`;
        ctx.fillRect(i * laneW + 1, hitY - glowH, laneW - 2, glowH);
        this.laneGlow[i] = Math.max(0, g - dt * 3.4);
      }
    }

    // 3. Lưới nhịp phách & vùng lặp A-B
    if (song && !freePlay) {
      this._drawBeatGrid(ctx, song, currentTime, hitY, pxPerSec, w, effectiveLookAhead);
      this._drawLoopRegion(ctx, loopA, loopB, currentTime, hitY, pxPerSec, w);
    }

    // 4. Chỉ vẽ đè vòng tròn đích cho 1-3 phím sắp chạm / vừa gảy (các phím nghỉ đã có sẵn trong _bgCanvas)
    this._drawStrikeZone(ctx, hitY, laneW, orbRadius, song, currentTime, freePlay);

    // 5. Vẽ các NÚT TRÒN RƠI bằng sprite cache siêu mượt
    if (song && !freePlay) {
      this._drawRoundNotes(ctx, song, currentTime, hitY, pxPerSec, laneW, orbRadius, waitingTines, effectiveLookAhead);
    } else if (freePlay) {
      ctx.fillStyle = 'rgba(253, 244, 231, 0.36)';
      ctx.font = '600 13px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`Chế độ Chơi Tự Do (${numTines} phím) — Chạm hoặc lướt phím đàn bên dưới`, w / 2, h * 0.44);
    }

    // 6. Vòng nhấp nháy ở chế độ Chờ chạm phím
    if (waitingTines && waitingTines.size > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.012);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      for (const idx of waitingTines) {
        if (idx >= numTines) continue;
        const cx = (idx + 0.5) * laneW;
        ctx.beginPath();
        ctx.arc(cx, hitY, orbRadius + 4 + pulse * 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 7. Vòng sóng & hạt sáng
    this._updateAndDrawRings(ctx, dt);
    this._updateAndDrawBursts(ctx, dt);
  }

  _drawStrikeZone(ctx, hitY, laneW, orbRadius, song, currentTime, freePlay) {
    const imminent = this.imminent;
    imminent.fill(0);
    if (song && !freePlay) {
      const notes = song.notes;
      const startIdx = findFirstNoteIndex(notes, currentTime - 0.1);
      for (let i = startIdx; i < notes.length; i++) {
        const note = notes[i];
        const diff = note.startSec - currentTime;
        if (diff > 0.35) break;
        if (note.tineIndex >= this.tines.length) continue;
        const intensity = 1 - Math.abs(diff) / 0.35;
        if (intensity > imminent[note.tineIndex]) {
          imminent[note.tineIndex] = intensity;
        }
      }
    }

    const targetR = Math.max(7, orbRadius * 0.86);
    for (let i = 0; i < this.tines.length; i++) {
      const boost = Math.max(imminent[i], this.laneGlow[i]);
      if (boost <= 0.1) continue;

      const tine = this.tines[i];
      const col = HAND_COLORS[tine.hand];
      const cx = (i + 0.5) * laneW;

      ctx.fillStyle = `rgba(${HAND_RGB[tine.hand]}, ${(0.22 + boost * 0.35).toFixed(3)})`;
      ctx.strokeStyle = col.light;
      ctx.lineWidth = 2.4;

      ctx.beginPath();
      ctx.arc(cx, hitY, targetR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, hitY, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawBeatGrid(ctx, song, currentTime, hitY, pxPerSec, w, lookAhead = this.lookAheadSec) {
    const secPerBeat = song.secPerBeat;
    const beatsPerMeasure = song.beatsPerMeasure || 4;
    const startSec = currentTime - 0.3;
    const endSec = currentTime + lookAhead + 0.5;

    const firstBeat = Math.max(0, Math.floor((startSec - song.leadInSec) / secPerBeat));
    const lastBeat = Math.ceil((endSec - song.leadInSec) / secPerBeat);

    ctx.strokeStyle = 'rgba(255, 232, 200, 0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let b = firstBeat; b <= lastBeat; b++) {
      if (b % beatsPerMeasure === 0) continue;
      const y = hitY - (song.leadInSec + b * secPerBeat - currentTime) * pxPerSec;
      if (y < -4 || y > hitY - 12) continue;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 232, 200, 0.17)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let b = firstBeat; b <= lastBeat; b++) {
      if (b % beatsPerMeasure !== 0) continue;
      const y = hitY - (song.leadInSec + b * secPerBeat - currentTime) * pxPerSec;
      if (y < -4 || y > hitY - 12) continue;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  }

  _drawLoopRegion(ctx, loopA, loopB, currentTime, hitY, pxPerSec, w) {
    if (loopA === null) return;
    const yA = hitY - (loopA - currentTime) * pxPerSec;
    if (yA >= 0 && yA <= hitY) {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, yA);
      ctx.lineTo(w, yA);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (loopB !== null) {
      const yB = hitY - (loopB - currentTime) * pxPerSec;
      if (yB >= 0 && yB <= hitY) {
        ctx.strokeStyle = 'rgba(45, 212, 191, 0.85)';
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(0, yB);
        ctx.lineTo(w, yB);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const topY = Math.max(0, Math.min(yA, yB));
      const botY = Math.min(hitY, Math.max(yA, yB));
      if (botY > topY) {
        ctx.fillStyle = 'rgba(251, 191, 36, 0.06)';
        ctx.fillRect(0, topY, w, botY - topY);
      }
    }
  }

  _drawRoundNotes(ctx, song, currentTime, hitY, pxPerSec, laneW, orbRadius, waitingTines, lookAhead = this.lookAheadSec) {
    const visibleMinSec = currentTime - 0.14;
    const visibleMaxSec = currentTime + lookAhead + 0.4;

    const chordMap = this._chordMap;
    chordMap.clear();
    const visibleNotes = this._visibleNotes;
    visibleNotes.length = 0;
    const notes = song.notes;
    const startIdx = findFirstNoteIndex(notes, visibleMinSec);

    for (let i = startIdx; i < notes.length; i++) {
      const note = notes[i];
      if (note.startSec > visibleMaxSec) break;
      if (note.tineIndex >= this.tines.length) continue;
      visibleNotes.push(note);

      if (note.chordGroup) {
        let group = chordMap.get(note.chordGroup);
        if (!group) {
          group = { startSec: note.startSec, minIdx: note.tineIndex, maxIdx: note.tineIndex };
          chordMap.set(note.chordGroup, group);
        } else {
          if (note.tineIndex < group.minIdx) group.minIdx = note.tineIndex;
          if (note.tineIndex > group.maxIdx) group.maxIdx = note.tineIndex;
        }
      }
    }

    if (chordMap.size > 0) {
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.72)';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      for (const grp of chordMap.values()) {
        const cy = hitY - (grp.startSec - currentTime) * pxPerSec;
        if (cy < -orbRadius || cy > hitY + orbRadius) continue;
        ctx.moveTo((grp.minIdx + 0.5) * laneW, cy);
        ctx.lineTo((grp.maxIdx + 0.5) * laneW, cy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const half = this._spriteHalfSize;
    const drawSize = half * 2;

    for (let i = 0; i < visibleNotes.length; i++) {
      const note = visibleNotes[i];
      const cx = (note.tineIndex + 0.5) * laneW;
      const cy = hitY - (note.startSec - currentTime) * pxPerSec;

      if (cy < -orbRadius - 4 || cy > hitY + orbRadius + 4) continue;

      const distToHit = note.startSec - currentTime;
      const isNearHit = distToHit >= -0.06 && distToHit <= 0.28;
      const isWaiting = waitingTines && waitingTines.has(note.tineIndex) && Math.abs(distToHit) < 0.09;

      let alpha = 1.0;
      let scale = 1.0;
      if (distToHit < 0) {
        const past = Math.min(1, Math.abs(distToHit) / 0.14);
        alpha = Math.max(0, 1 - past);
        scale = 1 + past * 0.22;
      } else if (isNearHit) {
        scale = 1 + (1 - distToHit / 0.28) * 0.1;
      }

      const sprite = (isNearHit || isWaiting)
        ? this._orbGlowSprites[note.tineIndex]
        : this._orbSprites[note.tineIndex];

      if (alpha < 0.999) ctx.globalAlpha = alpha;
      const scaledHalf = half * scale;
      ctx.drawImage(sprite, cx - scaledHalf, cy - scaledHalf, drawSize * scale, drawSize * scale);
      if (alpha < 0.999) ctx.globalAlpha = 1;
    }
  }

  _updateAndDrawRings(ctx, dt) {
    if (this.rings.length === 0) return;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i];
      ring.life -= dt * 3.2;
      if (ring.life <= 0) {
        this.rings.splice(i, 1);
        continue;
      }
      const progress = 1 - ring.life;
      const r = ring.radius + (ring.maxRadius - ring.radius) * progress;
      ctx.globalAlpha = ring.life * 0.85;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 2.5 * ring.life;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  _updateAndDrawBursts(ctx, dt) {
    if (this.bursts.length === 0) return;
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const p = this.bursts[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 170 * dt;
      p.life -= dt * 2.4;

      if (p.life <= 0) {
        this.bursts.splice(i, 1);
        continue;
      }

      ctx.globalAlpha = p.life;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
