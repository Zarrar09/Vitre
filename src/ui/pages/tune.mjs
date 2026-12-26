// The tune that the sun hums in the first start (issue #354), so that there is something to turn
// down on the notch. It is written as notes and rendered here, so no sound file is needed.

const RATE = 22050;
const BEAT = 0.3;                                       // seconds
// Steps above A3 in half tones, one a beat, and a dot for a rest: soft broken chords.
const NOTES = '0 7 12 16 19 16 12 7 . 5 9 12 17 21 17 12 9 . 2 9 14 17 21 17 14 9 . 7 11 14 19 23 19 14 11 .'.split(' ');
const RING = 2.2;                                       // seconds that a note goes on
const LOUD = 0.16;

const pitch = step => 220 * 2 ** (step / 12);

// One bell-like note: a tone with a fainter one above it, fading away.
function strike(samples, from, step) {
  const f = 2 * Math.PI * pitch(step) / RATE, length = RING * RATE;
  for (let i = 0; i < length; i++) {
    const rise = Math.min(1, i / 90), fall = Math.exp(-3.2 * i / length);
    // What rings past the end goes on at the start, so the loop has no seam.
    samples[(from + i) % samples.length] += LOUD * rise * fall * fall * (Math.sin(f * i) + 0.28 * Math.sin(3 * f * i) * fall);
  }
}

function render() {
  const samples = new Float32Array(Math.round(NOTES.length * BEAT * RATE));
  NOTES.forEach((note, at) => { if (note !== '.') strike(samples, Math.round(at * BEAT * RATE), Number(note)); });
  return samples;
}

// As a WAV file: 16 bits, one channel.
function wavOf(samples) {
  const bytes = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const word = (at, text) => [...text].forEach((c, i) => bytes.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); bytes.setUint32(4, 36 + samples.length * 2, true); word(8, 'WAVEfmt ');
  bytes.setUint32(16, 16, true); bytes.setUint16(20, 1, true); bytes.setUint16(22, 1, true);
  bytes.setUint32(24, RATE, true); bytes.setUint32(28, RATE * 2, true); bytes.setUint16(32, 2, true); bytes.setUint16(34, 16, true);
  word(36, 'data'); bytes.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => bytes.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Blob([bytes], { type: 'audio/wav' });
}

export const tuneUrl = () => URL.createObjectURL(wavOf(render()));
