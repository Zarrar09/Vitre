// Films and music in the formats that sites use, with the decoders of the system and without them.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checksOf, Person, siteOf, sleep, until } from './person.mjs';

const PICTURE = ['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30'], SOUND = ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'];
// name: [what it is, kind, what ffmpeg makes it with]
const FILES = {
  'h264.mp4': ['H.264 with AAC', 'video/mp4', [...PICTURE, ...SOUND, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac']],
  'vp9.webm': ['VP9 with Opus', 'video/webm', [...PICTURE, ...SOUND, '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-c:a', 'libopus']],
  'av1.mp4': ['AV1 with AAC', 'video/mp4', [...PICTURE, ...SOUND, '-c:v', 'libsvtav1', '-preset', '12', '-pix_fmt', 'yuv420p', '-c:a', 'aac']],
  'song.mp3': ['MP3', 'audio/mpeg', [...SOUND, '-c:a', 'libmp3lame']],
  'song.m4a': ['AAC', 'audio/mp4', [...SOUND, '-c:a', 'aac']],
  'song.flac': ['FLAC', 'audio/flac', [...SOUND, '-c:a', 'flac']],
  'song.ogg': ['Opus', 'audio/ogg', [...SOUND, '-c:a', 'libopus']],
};
// As most sites do it: they ask first whether it can be played.
const ASKS = ['text/html', `<!doctype html><title>asks</title><video id="v" width="640" height="360" controls><source src="/h264.mp4" type='video/mp4; codecs="avc1.64001E, mp4a.40.2"'></video><script>MediaSource.isTypeSupported('video/mp4; codecs="avc1.64001E"')</script>`];
const DECODERS = '/usr/lib/x86_64-linux-gnu/libavcodec.so*';
const PAGE = name => ['text/html', `<!doctype html><title>${name}</title><body style="background:#223"><video id="v" src="/${name}" width="640" height="360" controls></video>`];

export default async function formats({ folder }) {
  const made = mkdtempSync(join(tmpdir(), 'formats-'));
  for (const [name, [, , how]] of Object.entries(FILES)) execFileSync('ffmpeg', ['-v', 'error', '-y', ...how, '-t', '6', join(made, name)]);
  const pages = {};
  for (const [name, [, kind]] of Object.entries(FILES)) { pages[`/${name}`] = [kind, readFileSync(join(made, name))]; pages[`/${name}.html`] = PAGE(name); }
  pages['/asks.html'] = ASKS; const site = await siteOf(pages);

  const play = async (p, name) => {
    await p.run(`Services.prefs.setIntPref('media.autoplay.default', 0); const t = gBrowser.selectedTab = gBrowser.addTrustedTab('${site}/${name}.html'); for (let i = 0; i < 100 && t.label !== '${name}'; i++) await sleep(50);`);
    const seen = await p.page(`const v = document.querySelector('#v'); const r = await Promise.race([v.play().then(() => 'plays', e => e.name), new Promise(r => setTimeout(() => r('nothing for 8 s'), 8000))]);
      const from = performance.now(); while (v.currentTime < 1 && performance.now() - from < 12000 && !v.error) await new Promise(r => setTimeout(r, 50));
      return [r, Math.round(v.currentTime * 10) / 10, v.videoWidth, v.error?.message ?? '', Math.round(performance.now() - from) + ' ms'];`);
    return seen;
  };
  let p = new Person({ folder }), check = checksOf(p); await p.open(); await sleep(1500);
  for (const [name, [what]] of Object.entries(FILES)) await check(`${what} plays`, async () => { const seen = await play(p, name); return [seen[0] === 'plays' && seen[1] > 0.8 && (name.startsWith('song') || seen[2] === 640), seen]; });
  await check('The notch says what plays', async () => { const on = await until(() => p.run('return gBrowser.selectedTab.soundPlaying;'), 4000); return [on, `sound ${on}`]; });
  await p.close(); p.leave();

  // The same on a system where nobody installed them.
  execFileSync('sudo', ['bash', '-c', `mkdir -p /tmp/away && mv ${DECODERS} /tmp/away/`]);
  try {
    p = new Person({ folder }); check = checksOf(p); const log = join(made, 'doctor'); Object.assign(p.env, { MOZ_LOG: 'DecoderDoctor:5,FFmpegVideo:4,FFmpegLib:5', MOZ_LOG_FILE: log }); await p.open(); await sleep(1500);
    await check('VP9 plays without any decoder of the system', async () => { const seen = await play(p, 'vp9.webm'); return [seen[0] === 'plays' && seen[2] === 640, seen]; });
    await check('MP3 plays without any decoder of the system', async () => { const seen = await play(p, 'song.mp3'); return [seen[0] === 'plays', seen]; });
    await check('Where H.264 has no decoder, it plays all the same or a message says what to do', async () => {
      const seen = await play(p, 'asks'), says = await until(() => p.run(`return [...document.querySelectorAll('notification-message')].map(n => { const r = n.getBoundingClientRect(); return [n.getAttribute('value'), n.messageText?.textContent?.trim() ?? n.textContent.trim(), [...n.querySelectorAll('button')].map(b => b.textContent.trim() || b.label).join('|'), Math.round(r.top), Math.round(r.width)]; }).filter(n => n[4] > 0)[0] ?? null;`), 5000);
      p.hand.picture(join(process.env.PEOPLE_PICTURES, 'no-decoder.png'));
      const heard = readdirSync(made).filter(n => n.startsWith('doctor')).flatMap(n => readFileSync(join(made, n), 'utf8').split('\n')).filter(l => /DecoderDoctor|FFmpegLib/.test(l) && /avc|264|not.found|ispatch|ink/i.test(l)).slice(-14).map(l => l.replace(/^.*?(D|I|W)\//, '').slice(0, 260));
      return [seen[0] === 'plays' || !!says, { seen, says, heard: says ? undefined : heard }];
    });
    await p.close(); p.leave();
  } finally { execFileSync('sudo', ['bash', '-c', 'mv /tmp/away/* /usr/lib/x86_64-linux-gnu/']); }
}
