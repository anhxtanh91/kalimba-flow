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

/**
 * Bộ dựng đồ họa nút tròn rơi 60fps bằng HTML5 Canvas.
 * Tự động thích ứng theo số phím của đàn Kalimba đang chọn (8, 10, 15, 17, 21 phím).
 */
export class WaterfallRenderer {
  constructor(canvas, tines = getKalimbaModel(17).tines) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 0;
    this.height = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.tines = tines;
    this.lookAheadSec = 3.2;
    this.notationMode = 'number';

    this.bursts = [];
    this.rings = [];
    this.laneGlow = new Float32Array(tines.length);
    this.imminent = new Float32Array(tines.length);

    // Cache các gradient tĩnh theo kích thước canvas để tránh cấp phát lại mỗi frame
    this._cachedGradKey = '';
    this._bgGrad = null;
    this._bandGrad = null;
    this._lineGrad = null;

    this.resize();
  }

  setTines(tines) {
    this.tines = tines;
    this.laneGlow = new Float32Array(tines.length);
    this.imminent = new Float32Array(tines.length);
    this.bursts = [];
    this.rings = [];
    this._cachedGradKey = '';
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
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
    this._cachedGradKey = '';
    return true;
  }

  setLookAhead(seconds) {
    this.lookAheadSec = Math.max(1.8, Math.min(5.2, seconds));
  }

  setNotationMode(mode) {
    this.notationMode = mode;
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
    // Khi màn hình xoay ngang có chiều cao thấp, tự co tầm nhìn thời gian
    // để giữ khoảng cách dọc giữa các nút tròn luôn thoáng và không chồng lên nhau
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

  _ensureStaticGradients(ctx, w, h, hitY, orbRadius) {
    const bandH = Math.max(22, orbRadius * 1.9);
    const key = `${w}|${h}|${hitY.toFixed(1)}|${bandH.toFixed(1)}`;
    if (this._cachedGradKey === key) return;
    this._cachedGradKey = key;

    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#0f0b09');
    bgGrad.addColorStop(0.78, '#17110e');
    bgGrad.addColorStop(1, '#221813');
    this._bgGrad = bgGrad;

    const bandGrad = ctx.createLinearGradient(0, hitY - bandH / 2, 0, hitY + bandH / 2);
    bandGrad.addColorStop(0, 'rgba(250, 204, 21, 0)');
    bandGrad.addColorStop(0.5, 'rgba(250, 204, 21, 0.16)');
    bandGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
    this._bandGrad = bandGrad;

    const lineGrad = ctx.createLinearGradient(0, 0, w, 0);
    lineGrad.addColorStop(0, '#fbbf24');
    lineGrad.addColorStop(0.5, '#ffffff');
    lineGrad.addColorStop(1, '#2dd4bf');
    this._lineGrad = lineGrad;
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

    this.rings.push({
      x: cx,
      y: hitY,
      radius: orbR * 0.85,
      maxRadius: Math.max(24, orbR * 2.15),
      life: 1.0,
      color: color.light,
    });

    for (let i = 0; i < 6; i++) {
      const angle = -Math.PI * (0.12 + Math.random() * 0.76);
      const speed = 48 + Math.random() * 95;
      this.bursts.push({
        x: cx + (Math.random() - 0.5) * 6,
        y: hitY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 2 + Math.random() * 2.2,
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
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const w = this.width;
    const h = this.height;
    const numTines = this.tines.length;
    const laneW = w / numTines;
    const hitY = this._getHitY();
    const effectiveLookAhead = this._getEffectiveLookAhead(hitY);
    const pxPerSec = Math.max(65, (hitY - 12) / effectiveLookAhead);
    const orbRadius = this._getOrbRadius(laneW);

    this._ensureStaticGradients(ctx, w, h, hitY, orbRadius);

    // 1. Nền sân khấu tối tương phản cao
    ctx.fillStyle = this._bgGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. Vẽ N làn gióng dọc
    for (let i = 0; i < numTines; i++) {
      const tine = this.tines[i];
      const x = i * laneW;
      const cx = (i + 0.5) * laneW;

      if (tine.isMarked) {
        ctx.fillStyle = tine.hand === 'center'
          ? 'rgba(250, 204, 21, 0.09)'
          : 'rgba(255, 244, 228, 0.048)';
        ctx.fillRect(x, 0, laneW, h);
      }

      ctx.strokeStyle = tine.hand === 'center'
        ? 'rgba(250, 204, 21, 0.22)'
        : 'rgba(255, 236, 214, 0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();

      // Đường tâm làn dẫn mắt thẳng xuống tâm phím đàn
      ctx.strokeStyle = tine.isMarked
        ? 'rgba(255, 240, 210, 0.12)'
        : 'rgba(255, 236, 214, 0.045)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 6]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, h);
      ctx.stroke();
      ctx.setLineDash([]);

      if (this.laneGlow[i] > 0.01) {
        const glowGrad = ctx.createLinearGradient(0, hitY, 0, hitY - h * 0.42);
        glowGrad.addColorStop(0, `rgba(${HAND_RGB[tine.hand]}, ${(this.laneGlow[i] * 0.4).toFixed(3)})`);
        glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glowGrad;
        ctx.fillRect(x + 1, hitY - h * 0.42, laneW - 2, h * 0.42);

        this.laneGlow[i] = Math.max(0, this.laneGlow[i] - dt * 3.0);
      }
    }

    // 3. Lưới nhịp phách & vùng lặp A-B
    if (song && !freePlay) {
      this._drawBeatGrid(ctx, song, currentTime, hitY, pxPerSec, w, effectiveLookAhead);
      this._drawLoopRegion(ctx, loopA, loopB, currentTime, hitY, pxPerSec, w);
    }

    // 4. Vạch kẻ chạm siêu rõ + N vòng tròn đích
    this._drawStrikeZone(ctx, w, hitY, laneW, orbRadius, song, currentTime, freePlay);

    // 5. Vẽ các NÚT TRÒN RƠI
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

    ctx.restore();
  }

  _drawStrikeZone(ctx, w, hitY, laneW, orbRadius, song, currentTime, freePlay) {
    const bandH = Math.max(22, orbRadius * 1.9);
    ctx.fillStyle = this._bandGrad;
    ctx.fillRect(0, hitY - bandH / 2, w, bandH);

    ctx.save();
    ctx.shadowColor = 'rgba(254, 240, 138, 0.9)';
    ctx.shadowBlur = 12;
    ctx.strokeStyle = this._lineGrad;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, hitY);
    ctx.lineTo(w, hitY);
    ctx.stroke();
    ctx.restore();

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
      const tine = this.tines[i];
      const col = HAND_COLORS[tine.hand];
      const cx = (i + 0.5) * laneW;
      const boost = Math.max(imminent[i], this.laneGlow[i]);

      ctx.fillStyle = boost > 0.1
        ? `rgba(${HAND_RGB[tine.hand]}, ${(0.22 + boost * 0.35).toFixed(3)})`
        : 'rgba(18, 13, 10, 0.78)';
      ctx.strokeStyle = boost > 0.1
        ? col.light
        : tine.isMarked
          ? 'rgba(254, 240, 138, 0.72)'
          : 'rgba(255, 240, 224, 0.38)';
      ctx.lineWidth = boost > 0.1 ? 2.4 : tine.isMarked ? 1.8 : 1.3;

      ctx.beginPath();
      ctx.arc(cx, hitY, targetR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = boost > 0.1 ? '#ffffff' : 'rgba(255, 244, 228, 0.35)';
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

    for (let b = firstBeat; b <= lastBeat; b++) {
      const t = song.leadInSec + b * secPerBeat;
      const y = hitY - (t - currentTime) * pxPerSec;
      if (y < -4 || y > hitY - 12) continue;

      const isMeasure = b % beatsPerMeasure === 0;
      ctx.strokeStyle = isMeasure
        ? 'rgba(255, 232, 200, 0.17)'
        : 'rgba(255, 232, 200, 0.05)';
      ctx.lineWidth = isMeasure ? 1.2 : 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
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

    const chordMap = new Map();
    const visibleNotes = [];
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
      for (const grp of chordMap.values()) {
        const cy = hitY - (grp.startSec - currentTime) * pxPerSec;
        if (cy < -orbRadius || cy > hitY + orbRadius) continue;
        const x1 = (grp.minIdx + 0.5) * laneW;
        const x2 = (grp.maxIdx + 0.5) * laneW;
        ctx.beginPath();
        ctx.moveTo(x1, cy);
        ctx.lineTo(x2, cy);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    const fontSize = Math.max(8.5, Math.min(14.5, Math.floor(orbRadius * 0.9)));
    ctx.font = `800 ${fontSize}px "Be Vietnam Pro", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < visibleNotes.length; i++) {
      const note = visibleNotes[i];
      const tine = this.tines[note.tineIndex];
      const col = HAND_COLORS[tine.hand];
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

      const r = orbRadius * scale;
      ctx.globalAlpha = alpha;

      if (isNearHit || isWaiting) {
        ctx.shadowColor = col.glow;
        ctx.shadowBlur = isWaiting ? 20 : 14;
      }

      const orbGrad = ctx.createRadialGradient(
        cx - r * 0.3,
        cy - r * 0.32,
        r * 0.12,
        cx,
        cy,
        r
      );
      orbGrad.addColorStop(0, col.light);
      orbGrad.addColorStop(0.55, col.main);
      orbGrad.addColorStop(1, col.dark);

      ctx.fillStyle = orbGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineWidth = isNearHit || isWaiting ? 2.4 : 1.7;
      ctx.strokeStyle = isNearHit || isWaiting ? '#ffffff' : 'rgba(255, 255, 255, 0.75)';
      ctx.stroke();

      if (isNearHit || isWaiting) {
        ctx.shadowBlur = 0;
      }

      const label = getTineDisplayLabel(tine, this.notationMode);
      ctx.fillStyle = col.text;
      ctx.fillText(label, cx, cy + 0.5);
    }

    ctx.globalAlpha = 1;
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
