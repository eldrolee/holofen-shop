/* HoloFen 商店背景音乐播放器 / shop background music player
 * const music = new HolofenMusic({ base: '/music/' }).remember();
 * .remember()：记住客人开了还是关了音乐。开过的客人换页或下次再来，点第一下就从刚才的位置接着播。
 * 客人切到别的分页或锁屏时，音乐会自动淡出；回来再淡入。不想要就传 pauseWhenHidden: false。
 * button.onclick = () => music.toggle();      // 浏览器规定：必须由客人点一下才能出声
 * music.setVolume(0..1)                       // 只有一首「新卡到货」，会一直无缝循环
 * music.duck(true) / music.duck(false)        // 盲盒开盒动画播放时压低，结束后恢复
 * music.setAmbience(true / false)             // 森林环境声（鸟叫、树叶）开关
 * music.onleaf = () => {...}                  // 曲子里每有一片落叶声就叫一次（约 15 秒），网站可同时飘下一片叶子
 * music.onchange = state => {...}             // {playing, loading, id, sfx, volume, repeatOne, ambience, error}
 */
class HolofenMusic {
  constructor({ base = '/music/', volume = 0.35, loopsPerTrack = 2, fade = 3, pauseWhenHidden = true } = {}) {
    Object.assign(this, { base, loopsPerTrack, fade, pauseWhenHidden });
    this.volume = volume; this.repeatOne = false; this.playing = false; this.loading = false;
    this.id = null; this.error = null; this.cache = new Map(); this.voice = null; this.req = 0; this.ambience = true; this.sfx = null; this.onleaf = null; this.onchange = null;
    try { const v = parseFloat(localStorage.getItem('holofen-music-volume')); if (v >= 0 && v <= 1) this.volume = v; } catch {}
  }
  _emit() { this.onchange?.({ playing: this.playing, loading: this.loading, id: this.id, sfx: this.sfx, ambience: this.ambience, volume: this.volume, repeatOne: this.repeatOne, error: this.error }); }
  _context() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.duckGain = this.ctx.createGain(); this.master = this.ctx.createGain();
    this.master.gain.value = this.volume; this.duckGain.connect(this.master).connect(this.ctx.destination);
    document.addEventListener('visibilitychange', () => this._visibility());
    // 手机来电或耳机中断后，客人下一次点屏幕就恢复
    addEventListener('click', () => { if (this.playing && !this._away && this.ctx.state !== 'running') this.ctx.resume(); });
  }
  _level(v, time = 0.08) { const g = this.master.gain, now = this.ctx.currentTime, at = g.value; g.cancelScheduledValues(now); g.setValueAtTime(at, now); g.setTargetAtTime(v, now, time); }
  _sleep() { clearTimeout(this._sleeping); this._level(0); this._sleeping = setTimeout(() => this.ctx.suspend(), 400); } // 先淡出再停，不会「啪」一声
  _wake() { clearTimeout(this._sleeping); this.ctx.resume(); this._level(this.volume, 0.15); }
  _visibility() {
    if (!this.pauseWhenHidden || !this.ctx) return;
    if (document.hidden && this.playing && !this._away) { this._away = true; this._sleep(); }
    else if (!document.hidden && this._away) { this._away = false; this._wake(); }
  }
  remember() {
    this._remember = true;
    try { this._resumeAt = JSON.parse(sessionStorage.getItem('holofen-music-at')); } catch {}
    addEventListener('pagehide', () => {
      try { if (this.voice) sessionStorage.setItem('holofen-music-at', JSON.stringify({ id: this.id, t: this.position * this.voice.track.duration })); } catch {}
    });
    let on = false; try { on = localStorage.getItem('holofen-music') === 'on'; } catch {}
    if (on) addEventListener('click', () => { if (!this._chosen) this.play(this._resumeAt?.id); }, { once: true }); // 第一下刚好点到音乐按钮的话，以按钮为准
    return this;
  }
  _save(on) { this._chosen = true; if (this._remember) try { localStorage.setItem('holofen-music', on ? 'on' : 'off'); } catch {}  }
  async manifest() {
    this._manifest ??= fetch(this.base + 'manifest.json').then(r => { if (!r.ok) throw new Error('manifest ' + r.status); return r.json(); })
      .catch(e => { this._manifest = null; throw e; });
    return this._manifest;
  }
  async _buffer(id) {
    if (!this.cache.has(id)) {
      const p = fetch(this.base + id + '.mp3').then(r => { if (!r.ok) throw new Error(id + ' ' + r.status); return r.arrayBuffer(); })
        .then(b => new Promise((ok, no) => this.ctx.decodeAudioData(b, ok, no)));
      p.catch(() => this.cache.delete(id));
      this.cache.set(id, p);
      if (this.cache.size > 2) this.cache.delete(this.cache.keys().next().value); // 只留两首，省手机内存
    }
    return this.cache.get(id);
  }
  async play(id) {
    this._context(); this._save(true);
    const req = ++this.req;
    this._wake();
    if (this.voice && (!id || id === this.id)) { this.playing = true; this._schedule(); this._emit(); return; }
    this.loading = true; this.error = null; this._emit();
    try {
      const m = await this.manifest();
      const track = m.tracks.find(t => t.id === id) || m.tracks[0];
      this.single = m.tracks.length < 2;
      const buf = await this._buffer(track.id);
      if (req !== this.req) return;
      this._start(track, buf, m.lead_in);
      this.playing = true; this._startAmbience(m); this._visibility();
    } catch (e) { if (req !== this.req) return; this.error = String(e.message || e); this.playing = !!this.voice; }
    this.loading = false; this._emit();
  }
  _start(track, buf, leadIn) {
    const now = this.ctx.currentTime, src = this.ctx.createBufferSource(), g = this.ctx.createGain();
    src.buffer = buf; src.loop = true; src.loopStart = leadIn; src.loopEnd = leadIn + track.duration; // 无缝循环点
    g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(1, now + (this.voice ? this.fade : 0.4));
    const at = !this.voice && this._resumeAt?.id === track.id && this._resumeAt.t < track.duration ? this._resumeAt.t : 0; this._resumeAt = null;
    src.connect(g).connect(this.duckGain); src.start(now, leadIn + at);
    const old = this.voice;
    if (old) {
      old.g.gain.cancelScheduledValues(now); old.g.gain.setValueAtTime(old.g.gain.value, now);
      old.g.gain.linearRampToValueAtTime(0, now + this.fade); old.src.stop(now + this.fade + 0.1);
    }
    this.voice = { src, g, t0: now - at, track }; this.id = track.id; this.sfx = track.sfx || track.key || null; this._watchLeaves(track); this._schedule();
  }
  async _startAmbience(m) {
    if (!m.ambience || this.amb || !this.ambience) return;
    this.amb = { g: this.ctx.createGain() }; this.amb.g.gain.value = 0; this.amb.g.connect(this.duckGain);
    try {
      const b = await fetch(this.base + m.ambience.id + '.mp3').then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); });
      const buf = await new Promise((ok, no) => this.ctx.decodeAudioData(b, ok, no)), src = this.ctx.createBufferSource();
      src.buffer = buf; src.loop = true; src.loopStart = m.lead_in; src.loopEnd = m.lead_in + m.ambience.duration;
      src.connect(this.amb.g); src.start(0, m.lead_in); this.setAmbience(this.ambience);
    } catch { this.amb = null; } // 环境声载入失败不影响音乐
  }
  setAmbience(on) {
    this.ambience = on;
    if (this.amb) this.amb.g.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.5);
    else if (on && this.playing) this.manifest().then(m => this._startAmbience(m)).catch(() => {});
    this._emit();
  }
  _watchLeaves(track) {
    clearInterval(this.leafTimer);
    let last = 0;
    this.leafTimer = setInterval(() => {
      if (!this.playing || !this.onleaf) return;
      const now = this.position * track.duration;
      if (now >= last && (track.leaves || []).some(t => t > last && t <= now)) this.onleaf();
      last = now;
    }, 200);
  }
  _schedule() { // 播完 loopsPerTrack 遍自动换下一首，永远不停
    clearTimeout(this.timer);
    if (!this.voice || this.repeatOne || this.single) return; // 只有一首歌时，直接一直循环
    const left = this.voice.t0 + this.voice.track.duration * this.loopsPerTrack - this.ctx.currentTime;
    this.timer = setTimeout(() => { if (this.playing && !this.repeatOne) this.next(); }, Math.max(left, 1) * 1000);
  }
  async next(step = 1) {
    try {
      const { tracks } = await this.manifest(), i = tracks.findIndex(t => t.id === this.id);
      return this.play(tracks[(i + step + tracks.length) % tracks.length].id);
    } catch (e) { this.error = String(e.message || e); this._emit(); }
  }
  pause() { this.req++; this.playing = this.loading = false; clearTimeout(this.timer); this._away = false; this._save(false); if (this.ctx) this._sleep(); this._emit(); }
  toggle() { return this.playing || this.loading ? this.pause() : this.play(this.id); }
  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.ctx && this.playing && !this._away) this._level(this.volume, 0.05);
    try { localStorage.setItem('holofen-music-volume', this.volume); } catch {}
    this._emit();
  }
  setRepeatOne(on) { this.repeatOne = on; this._schedule(); this._emit(); }
  duck(on) { if (this.ctx) this.duckGain.gain.setTargetAtTime(on ? 0.15 : 1, this.ctx.currentTime, 0.25); }
  get position() { return this.voice ? ((this.ctx.currentTime - this.voice.t0) % this.voice.track.duration) / this.voice.track.duration : 0; }
}
if (typeof module !== 'undefined') module.exports = HolofenMusic; else window.HolofenMusic = HolofenMusic;
