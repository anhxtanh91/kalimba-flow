/**
 * Danh mục các loại đàn Kalimba phổ biến ngoài đời thực (tông Đô trưởng - C Major).
 * Mỗi loại đàn được sắp xếp chuẩn xác từ trái sang phải theo vị trí thanh thép thật.
 */

const NOTE_FREQ_MAP = {
  F3: 174.61, G3: 196.00, A3: 220.00, B3: 246.94,
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00, A4: 440.00, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.00, B5: 987.77,
  C6: 1046.50, D6: 1174.66, E6: 1318.51,
};

const LETTER_TO_NUM = { C: '1', D: '2', E: '3', F: '4', G: '5', A: '6', B: '7' };
const NUM_TO_LETTER = { '1': 'C', '2': 'D', '3': 'E', '4': 'F', '5': 'G', '6': 'A', '7': 'B' };

function makeTines(specs, { baseOctave = 4, markedIndices = [] } = {}) {
  const total = specs.length;
  const markedSet = new Set(markedIndices);
  // Tìm phím dài nhất (thấp nhất) để tính tỷ lệ độ dài mượt
  let minFreq = Infinity;
  let maxFreq = 0;
  for (const s of specs) {
    const f = NOTE_FREQ_MAP[s.note];
    if (f < minFreq) minFreq = f;
    if (f > maxFreq) maxFreq = f;
  }

  // Vị trí tâm (phím trầm nhất)
  const centerIdx = specs.findIndex((s) => NOTE_FREQ_MAP[s.note] === minFreq);
  const maxDist = Math.max(centerIdx, total - 1 - centerIdx, 1);

  return specs.map((spec, index) => {
    const letter = spec.note[0];
    const octave = Number(spec.note.slice(1));
    const num = LETTER_TO_NUM[letter];
    const relOct = octave - baseOctave;

    let numberLabel = num;
    let letterLabel = letter;
    if (relOct === -1) {
      numberLabel = `${num}.`;
      letterLabel = `${letter}.`;
    } else if (relOct === 1) {
      numberLabel = `${num}°`;
      letterLabel = `${letter}°`;
    } else if (relOct >= 2) {
      numberLabel = `${num}°°`;
      letterLabel = `${letter}°°`;
    }

    const dist = Math.abs(index - centerIdx);
    const lengthRatio = Number((1.0 - (dist / maxDist) * 0.44).toFixed(3));

    let hand = 'right';
    if (index === centerIdx && total % 2 === 1) hand = 'center';
    else if (index < centerIdx || (total % 2 === 0 && index <= centerIdx)) hand = 'left';
    else hand = 'right';
    if (spec.hand) hand = spec.hand;

    return {
      index,
      note: spec.note,
      letter,
      octave,
      relOct,
      number: num,
      numberLabel,
      letterLabel,
      freq: NOTE_FREQ_MAP[spec.note],
      hand,
      lengthRatio,
      isMarked: markedSet.has(index),
      isRedMarker: spec.isRedMarker || false,
    };
  });
}

export const KALIMBA_MODELS = {
  8: {
    keyCount: 8,
    name: '8 phím (Mini)',
    rangeLabel: 'C5 – C6',
    desc: 'Đàn mini nhỏ gọn, 1 quãng tám cơ bản',
    tines: makeTines([
      { note: 'B5', hand: 'left' },
      { note: 'G5', hand: 'left', isRedMarker: true },
      { note: 'E5', hand: 'left' },
      { note: 'C5', hand: 'center', isRedMarker: true },
      { note: 'D5', hand: 'right' },
      { note: 'F5', hand: 'right' },
      { note: 'A5', hand: 'right', isRedMarker: true },
      { note: 'C6', hand: 'right' },
    ], { baseOctave: 5, markedIndices: [1, 3, 6] }),
  },

  10: {
    keyCount: 10,
    name: '10 phím',
    rangeLabel: 'C4 – E5',
    desc: 'Phím to dễ bấm, phù hợp người mới',
    tines: makeTines([
      { note: 'E5', hand: 'left' },
      { note: 'C5', hand: 'left' },
      { note: 'A4', hand: 'left' },
      { note: 'F4', hand: 'left' },
      { note: 'D4', hand: 'left' },
      { note: 'C4', hand: 'center', isRedMarker: true },
      { note: 'E4', hand: 'right' },
      { note: 'G4', hand: 'right' },
      { note: 'B4', hand: 'right' },
      { note: 'D5', hand: 'right' },
    ], { baseOctave: 4, markedIndices: [2, 5, 8] }),
  },

  15: {
    keyCount: 15,
    name: '15 phím',
    rangeLabel: 'C4 – C6',
    desc: '2 quãng tám đối xứng, đủ hầu hết bài phổ thông',
    tines: makeTines([
      { note: 'B5', hand: 'left' },
      { note: 'G5', hand: 'left', isRedMarker: true },
      { note: 'E5', hand: 'left' },
      { note: 'C5', hand: 'left' },
      { note: 'A4', hand: 'left' },
      { note: 'F4', hand: 'left' },
      { note: 'D4', hand: 'left' },
      { note: 'C4', hand: 'center', isRedMarker: true },
      { note: 'E4', hand: 'right' },
      { note: 'G4', hand: 'right' },
      { note: 'B4', hand: 'right' },
      { note: 'D5', hand: 'right' },
      { note: 'F5', hand: 'right' },
      { note: 'A5', hand: 'right', isRedMarker: true },
      { note: 'C6', hand: 'right' },
    ], { baseOctave: 4, markedIndices: [1, 4, 7, 10, 13] }),
  },

  17: {
    keyCount: 17,
    name: '17 phím (Chuẩn)',
    rangeLabel: 'C4 – E6',
    desc: 'Loại phổ biến nhất hiện nay (Gecko, Hluru...)',
    tines: makeTines([
      { note: 'D6', hand: 'left' },
      { note: 'B5', hand: 'left' },
      { note: 'G5', hand: 'left', isRedMarker: true },
      { note: 'E5', hand: 'left' },
      { note: 'C5', hand: 'left' },
      { note: 'A4', hand: 'left' },
      { note: 'F4', hand: 'left' },
      { note: 'D4', hand: 'left' },
      { note: 'C4', hand: 'center', isRedMarker: true },
      { note: 'E4', hand: 'right' },
      { note: 'G4', hand: 'right' },
      { note: 'B4', hand: 'right' },
      { note: 'D5', hand: 'right' },
      { note: 'F5', hand: 'right' },
      { note: 'A5', hand: 'right', isRedMarker: true },
      { note: 'C6', hand: 'right' },
      { note: 'E6', hand: 'right' },
    ], { baseOctave: 4, markedIndices: [2, 5, 8, 11, 14] }),
  },

  21: {
    keyCount: 21,
    name: '21 phím (Mở rộng)',
    rangeLabel: 'F3 – E6',
    desc: 'Thêm 4 phím trầm F3–B3 cho hợp âm đầy đặn',
    tines: makeTines([
      { note: 'D6', hand: 'left' },
      { note: 'B5', hand: 'left', isRedMarker: true },
      { note: 'G5', hand: 'left' },
      { note: 'E5', hand: 'left' },
      { note: 'C5', hand: 'left' },
      { note: 'A4', hand: 'left' },
      { note: 'F4', hand: 'left' },
      { note: 'D4', hand: 'left', isRedMarker: true },
      { note: 'B3', hand: 'left' },
      { note: 'G3', hand: 'left' },
      { note: 'F3', hand: 'center', isRedMarker: true },
      { note: 'A3', hand: 'right' },
      { note: 'C4', hand: 'right' },
      { note: 'E4', hand: 'right', isRedMarker: true },
      { note: 'G4', hand: 'right' },
      { note: 'B4', hand: 'right' },
      { note: 'D5', hand: 'right' },
      { note: 'F5', hand: 'right' },
      { note: 'A5', hand: 'right' },
      { note: 'C6', hand: 'right', isRedMarker: true },
      { note: 'E6', hand: 'right' },
    ], { baseOctave: 4, markedIndices: [1, 4, 7, 10, 13, 16, 19] }),
  },
};

export const KALIMBA_MODEL_LIST = [
  KALIMBA_MODELS[8],
  KALIMBA_MODELS[10],
  KALIMBA_MODELS[15],
  KALIMBA_MODELS[17],
  KALIMBA_MODELS[21],
];

export function getKalimbaModel(keyCount = 17) {
  return KALIMBA_MODELS[Number(keyCount)] || KALIMBA_MODELS[17];
}

// Giữ export mặc định 17 phím để tương thích
export const KALIMBA_TINES = KALIMBA_MODELS[17].tines;

/**
 * 6 chủ đề màu đàn Kalimba giống các dòng đàn thật ngoài đời.
 */
export const KALIMBA_THEMES = [
  {
    id: 'mahogany',
    name: 'Gỗ Gụ Cổ Điển',
    desc: 'Nâu đỏ trầm ấm chuẩn đàn gỗ gụ',
    swatch: 'linear-gradient(135deg, #8b4b28, #4b2210)',
  },
  {
    id: 'maple',
    name: 'Gỗ Sáng Tự Nhiên',
    desc: 'Vàng mật ong sáng, cực dễ nhìn',
    swatch: 'linear-gradient(135deg, #d8a567, #9c6731)',
  },
  {
    id: 'walnut',
    name: 'Gỗ Óc Chó Đen',
    desc: 'Tối sang, tương phản cao ban đêm',
    swatch: 'linear-gradient(135deg, #3e2e25, #1b130f)',
  },
  {
    id: 'crystal',
    name: 'Pha Lê Trong Suốt',
    desc: 'Xanh băng hiện đại như đàn Acrylic',
    swatch: 'linear-gradient(135deg, #7dd3fc, #1e3a5f)',
  },
  {
    id: 'sakura',
    name: 'Hồng Đào Sakura',
    desc: 'Hồng phấn dịu mắt, nhẹ nhàng',
    swatch: 'linear-gradient(135deg, #f9a8d4, #9d3a6b)',
  },
  {
    id: 'ocean',
    name: 'Xanh Dương Biển',
    desc: 'Xanh lam tươi sáng, dễ nhận diện phím',
    swatch: 'linear-gradient(135deg, #38bdf8, #0f4c75)',
  },
];

export const MARKER_STYLES = [
  { id: 'classic', name: 'Thép tối (Mặc định)', desc: 'Phím mốc khắc đậm sang trọng' },
  { id: 'green',   name: 'Sticker Xanh lá',     desc: 'Giống bộ tem dán xanh lá phổ biến' },
  { id: 'redblue', name: 'Sticker Đỏ & Xanh',   desc: 'Tem đỏ/xanh xen kẽ cực dễ định vị' },
];

export const HAND_COLORS = {
  left: {
    main: '#f59e0b',
    light: '#fde68a',
    dark: '#d97706',
    glow: 'rgba(245, 158, 11, 0.75)',
    text: '#1c1004',
  },
  center: {
    main: '#facc15',
    light: '#fef9c3',
    dark: '#ca8a04',
    glow: 'rgba(250, 204, 21, 0.85)',
    text: '#1c1404',
  },
  right: {
    main: '#2dd4bf',
    light: '#ccfbf1',
    dark: '#0d9488',
    glow: 'rgba(45, 212, 191, 0.75)',
    text: '#042320',
  },
};

/**
 * Chuyển đổi một ký hiệu nốt bất kỳ (1, 5°, 2°°, 4., C4, F3, E5...)
 * sang tên nốt chuẩn khoa học (VD: "C4", "G5", "F3").
 */
export function parseNoteName(rawToken) {
  if (rawToken == null) return null;
  const token = String(rawToken).trim();
  if (!token) return null;

  // Khớp trực tiếp tên nốt khoa học (F3..E6)
  const sciMatch = token.match(/^([A-Ga-g])([3-6])$/);
  if (sciMatch) {
    const note = `${sciMatch[1].toUpperCase()}${sciMatch[2]}`;
    return NOTE_FREQ_MAP[note] ? note : null;
  }

  // Dạng chữ cái có dấu cao/thấp: C, E', C'', F.
  const letterMatch = token.match(/^([A-Ga-g])(['°*•]{0,2}|\.)$/);
  if (letterMatch) {
    const letter = letterMatch[1].toUpperCase();
    const suf = letterMatch[2];
    let octave = 4;
    if (suf === '.') octave = 3;
    else if (suf.length === 1) octave = 5;
    else if (suf.length >= 2) octave = 6;
    const note = `${letter}${octave}`;
    return NOTE_FREQ_MAP[note] ? note : null;
  }

  // Dạng số chuẩn tab Kalimba: 1..7 kèm dấu cao (° ' * •) hoặc dấu chấm trầm (.) cho 21 phím
  const numMatch = token.match(/^([1-7])(['°*•]{0,2}|\.)$/);
  if (numMatch) {
    const letter = NUM_TO_LETTER[numMatch[1]];
    const suf = numMatch[2];
    let octave = 4;
    if (suf === '.') octave = 3;
    else if (suf.length === 1) octave = 5;
    else if (suf.length >= 2) octave = 6;
    const note = `${letter}${octave}`;
    return NOTE_FREQ_MAP[note] ? note : null;
  }

  return null;
}

/**
 * Ánh xạ một nốt chuẩn (VD: "G5") sang đúng index phím trên loại đàn đang chọn.
 * Nếu loại đàn nhỏ hơn (VD: 8 phím hoặc 10 phím) không có đúng quãng đó,
 * tự động dịch quãng tám (±1 hoặc ±2 octave) về đúng nốt cùng tên nằm trong tầm đàn!
 */
export function mapNoteToModelIndex(noteName, model) {
  if (!noteName || !model) return -1;
  const exact = model.tines.findIndex((t) => t.note === noteName);
  if (exact >= 0) return exact;

  const letter = noteName[0];
  const targetOctave = Number(noteName.slice(1));
  let bestIdx = -1;
  let bestDiff = Infinity;

  for (const tine of model.tines) {
    if (tine.letter === letter) {
      const diff = Math.abs(tine.octave - targetOctave);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = tine.index;
      }
    }
  }
  return bestIdx;
}

export function getTineDisplayLabel(tine, notationMode = 'number') {
  if (notationMode === 'letter') {
    return tine.letterLabel;
  }
  return tine.numberLabel;
}
