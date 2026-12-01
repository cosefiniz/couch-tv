// Salon TV's phone remote (fork only), design B "smart": the strip at the top changes with what is on
// the TV (Live TV: favourite channels and previous channel; a video: skip and subtitles; home or an
// app: open another app). The pad, volume, channel and the bottom row never move, so a change on the
// TV cannot put a different button under the thumb. Rare keys live in the "More keys" panel.
import { useEffect, useRef, useState } from 'react';
import * as Ic from './icons.jsx';
import { tick } from './haptics.js';
import { locale, t } from './i18n.js';
import { hub } from './api.js';
import { Sheet } from './Sheets.jsx';
import { Pad, useRepeat } from './Remote.jsx';
import './salon.css';

const tr = () => String(locale() || '').startsWith('tr');
const L = (a, b) => (tr() ? a : b);
const LIVE_TV = 'com.mediatek.tv.oneworld.tvcenter';
// Live TV is the TV's own app, or the satellite tuner's window that comes forward on a channel change.
const isLive = (p) => !!p && (p === LIVE_TV || p.startsWith('com.mediatek.dtv.tvinput.') || p.startsWith('com.mediatek.tis'));
const NOT_QUICK = ['settings', 'home', 'moonlight'];
const NOT_QUICK_PKG = ['com.neilturner.aerialviews', 'com.mediatek.wwtv.mediaplayer', 'app.couchtv.launcher'];

function Rocker({ label, upLabel, downLabel, onUp, onDown, mid, onMid, midLabel, disabled }) {
  const upR = useRepeat(onUp);
  const downR = useRepeat(onDown);
  return (
    <div className={`rocker glass ${disabled ? 'is-off' : ''}`} role="group" aria-label={label}>
      <button type="button" aria-label={upLabel} disabled={disabled} {...upR}><Ic.Plus size={26} /></button>
      <button type="button" className="rocker-mid" aria-label={midLabel} disabled={disabled || !onMid}
        onClick={() => { if (onMid) { tick(); onMid(); } }}>{mid}</button>
      <button type="button" aria-label={downLabel} disabled={disabled} {...downR}><Ic.Minus size={26} /></button>
    </div>
  );
}

function NumPad({ onKey, onClose, onTuned }) {
  const typed = useRef({ s: '', t: null });
  useEffect(() => () => clearTimeout(typed.current.t), []);
  const flush = () => { const n = typed.current.s; typed.current.s = ''; clearTimeout(typed.current.t); if (n) onTuned(n); };
  const press = (k) => () => {
    tick(); onKey(k);
    if (/^[0-9]$/.test(k)) {
      typed.current.s = (typed.current.s + k).slice(-5);
      clearTimeout(typed.current.t); typed.current.t = setTimeout(flush, 2500);
    } else if (k === 'ok') flush();
  };
  return (
    <div className="numpad glass" role="group" aria-label={L('Kanal numarası', 'Channel number')}>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
        <button key={d} type="button" onClick={press(d)}>{d}</button>
      ))}
      <button type="button" className="np-side" aria-label={L('Yön tuşlarına dön', 'Back to arrows')} onClick={() => { tick(); onClose(); }}><Ic.Close size={20} /></button>
      <button type="button" onClick={press('0')}>0</button>
      <button type="button" className="np-side" aria-label="OK" onClick={press('ok')}>OK</button>
    </div>
  );
}

// ---------- volume: tap for one step, hold then slide like Android's volume bar ----------
// A short hold (HOLD_MS) arms the slider, so a stray touch can never jump the volume. While sliding,
// every TICK_MS the TV is sent the whole way to the finger in one quick request (the bridge's quick
// mode, about 20 steps a second), so what you hear keeps up with the finger. Letting go puts the key
// back at once; the TV finishes the last steps.
const HOLD_MS = 280; const PX_PER_STEP = 9; const TICK_MS = 100; const MAX_PER = 20;

function VolRocker({ v, onVolume, disabled }) {
  const g = useRef(null);
  const pump = useRef(null);
  const lastPointer = useRef(0);
  const latest = useRef(null);   // the slider's newest state, for the pump
  const [slide, setSlide] = useState(null);   // { start, target } while the slider is up
  const known = Boolean(v?.known) && typeof v.level === 'number';
  useEffect(() => () => { clearTimeout(g.current?.timer); clearInterval(pump.current?.id); }, []);

  const show = (st) => { latest.current = st; setSlide(st); };
  const runPump = (start) => {
    if (pump.current) { pump.current.sent = pump.current.sent ?? start; return; }
    const p = { id: null, busy: false, sent: start };
    pump.current = p;
    p.id = setInterval(async () => {
      if (p.busy) return;
      const cur = latest.current;
      if (!cur) { clearInterval(p.id); pump.current = null; return; }
      const diff = cur.target - p.sent;
      if (!diff) { if (cur.done) { clearInterval(p.id); pump.current = null; latest.current = null; } return; }
      const n = Math.min(Math.abs(diff), MAX_PER);
      p.busy = true;
      try { await onVolume(diff > 0 ? 'up' : 'down', n, true); p.sent += diff > 0 ? n : -n; } finally { p.busy = false; }
    }, TICK_MS);
  };
  const arm = () => {
    const s = g.current; if (!s || s.moved) return;
    const start = pump.current ? latest.current.target : (known ? v.level : 0);
    s.slide = { start, target: start };
    s.y0 = s.y;
    tick(); show(s.slide); runPump(start);
  };
  const down = (e) => {
    if (disabled || !e.isPrimary) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* keep going without capture */ }
    const part = e.target.closest('[data-part]')?.dataset.part || 'mid';
    g.current = { id: e.pointerId, x: e.clientX, y: e.clientY, part, moved: false, slide: null, timer: setTimeout(arm, HOLD_MS) };
  };
  const move = (e) => {
    const s = g.current; if (!s || s.id !== e.pointerId) return;
    if (!s.slide) {
      if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8) { s.moved = true; clearTimeout(s.timer); }
      s.y = e.clientY;
      return;
    }
    const target = Math.max(0, Math.min(100, s.slide.start + Math.round((s.y0 - e.clientY) / PX_PER_STEP)));
    if (target !== s.slide.target) {
      tick();
      s.slide = { ...s.slide, target };
      show(s.slide);
    }
  };
  const up = (e) => {
    const s = g.current; if (!s || s.id !== e.pointerId) return;
    clearTimeout(s.timer); g.current = null; lastPointer.current = Date.now();
    if (s.slide) { latest.current = { ...s.slide, done: true }; setSlide(null); return; }   // the pump finishes the last steps
    if (s.moved) return;
    tick();
    onVolume(s.part === 'up' ? 'up' : s.part === 'down' ? 'down' : 'mute');
  };
  const cancel = (e) => { const s = g.current; if (!s || s.id !== e.pointerId) return; clearTimeout(s.timer); g.current = null; };
  // Keyboard, TalkBack and Switch Access send a plain click.
  const click = (a) => () => { if (Date.now() - lastPointer.current > 600) { tick(); onVolume(a); } };

  const shown = slide ? slide.target : (known ? v.level : null);
  return (
    <div className={`rocker vol glass ${disabled ? 'is-off' : ''} ${slide ? 'sliding' : ''}`} role="group" aria-label={t('volume')}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}>
      {slide && (
        <div className="vol-bar" aria-hidden="true">
          <div className="vol-fill" style={{ height: `${shown}%` }} />
        </div>
      )}
      <button type="button" data-part="up" aria-label="Volume up" disabled={disabled} onClick={click('up')}><Ic.Plus size={26} /></button>
      <button type="button" data-part="mid" className="rocker-mid" aria-label={v?.muted ? 'Unmute' : 'Mute'} disabled={disabled} onClick={click('mute')}>
        {slide ? null : (v?.muted ? <Ic.Muted size={20} /> : <Ic.Speaker size={20} />)}
        <span className="rocker-val">{v?.muted && !slide ? L('Sessiz', 'Mute') : (shown ?? L('Ses', 'Vol'))}</span>
      </button>
      <button type="button" data-part="down" aria-label="Volume down" disabled={disabled} onClick={click('down')}><Ic.Minus size={26} /></button>
    </div>
  );
}

// ---------- the context strips ----------

function AppsStrip({ apps, onOpen }) {
  if (!apps.length) return null;
  return (
    <div className="ctx ctx-apps" role="group" aria-label={L('Uygulama aç', 'Open an app')}>
      {apps.map((a) => (
        <button key={a.package} type="button" className="ctx-app" onClick={() => { tick(); onOpen(a.package); }}>
          <span className="ctx-ico" aria-hidden="true">{(a.name || '?').slice(0, 1)}
            <img src={hub.icon(a.package)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /></span>
          <span>{a.name}</span>
        </button>
      ))}
    </div>
  );
}

// A colour per channel name, so the banner looks different on each channel.
const hueOf = (name) => { let h = 0; for (const ch of name || '') h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };

function useChannel(on) {
  const [ch, setCh] = useState(null);
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    const read = () => hub.channel().then((r) => { if (alive && r?.ok && r.num) setCh(r); });
    read();
    const id = setInterval(read, 2500);
    return () => { alive = false; clearInterval(id); };
  }, [on]);
  return [ch, setCh];
}

function LiveStrip({ ch, setCh, favs, onKey, onEdit }) {
  const [busy, setBusy] = useState(null);
  const go = async (f) => {
    tick(); setBusy(f.num);
    try {
      for (const d of f.num) await onKey(d);
      const r = await hub.tuned(f.num, f.name); if (r?.ok) setCh(r);
    } finally { setTimeout(() => setBusy(null), 900); }
  };
  // Through the hub, which also keeps track of the channel (Live TV shows no banner for this).
  const prev = async () => {
    tick();
    const r = await hub.lastChannel();
    if (r?.ok) { if (r.num) setCh(r); } else onKey('LAST_CHANNEL');
  };
  const h = hueOf(ch?.name);
  return (
    <div className="ctx ctx-live">
      <div className="ch-banner" style={ch ? { background: `linear-gradient(120deg, hsl(${h} 72% 46%), hsl(${(h + 48) % 360} 70% 30%))` } : undefined}>
        <span className="ch-num">{ch?.num || <Ic.Screen size={22} />}</span>
        <span className="ch-text">
          <span className="ch-name">{ch?.name || L('Canlı TV', 'Live TV')}</span>
          <span className="ch-sub">{ch ? L('Canlı TV · şu an açık', 'Live TV · on now') : L('Kanal değiştirince adı burada görünür', 'The channel shows here after a change')}</span>
        </span>
        <button type="button" className="ch-prev" onClick={prev} aria-label={L('Önceki kanal', 'Previous channel')}>
          <Ic.Replay size={18} /><span>{L('Önceki', 'Previous')}</span>
        </button>
      </div>
      <div className="fav-row" role="group" aria-label={L('Favori kanallar', 'Favourite channels')}>
        {favs.map((f) => (
          <button key={`${f.num}-${f.name}`} type="button" className={`fav glass ${busy === f.num || ch?.num === f.num ? 'lit' : ''}`} onClick={() => go(f)}>
            <b>{f.num}</b>{f.name}
          </button>
        ))}
        <button type="button" className="fav fav-edit glass" onClick={() => { tick(); onEdit(); }}
          aria-label={L('Favori kanalları düzenle', 'Edit favourite channels')}>
          {favs.length ? L('Düzenle', 'Edit') : <><Ic.Plus size={16} /> {L('Favori kanal ekle', 'Add a favourite')}</>}
        </button>
      </div>
    </div>
  );
}

function VideoStrip({ onKey }) {
  const k = (name) => () => { tick(); onKey(name); };
  // Apps with a seekable media session (YouTube, Prime Video) jump exactly through the helper;
  // YouTube ignores the remote's rewind and fast-forward keys. Anything else gets the key.
  const skip = (ms) => async () => {
    tick();
    const m = await hub.media();
    if (m?.playing && m.can_seek && m.position_ms != null) {
      const to = Math.max(0, m.duration_ms ? Math.min(m.duration_ms - 1000, m.position_ms + ms) : m.position_ms + ms);
      if ((await hub.seek(to, m.package))?.ok) return;
    }
    onKey(ms < 0 ? 'rewind' : 'fast_forward');
  };
  return (
    <div className="ctx ctx-video" role="group" aria-label={L('Oynatma', 'Playback')}>
      <button type="button" className="glass" onClick={skip(-10000)}><Ic.Replay size={20} /><span>10 sn</span></button>
      <button type="button" className="glass" onClick={skip(10000)}><Ic.Forward size={20} /><span>10 sn</span></button>
      <button type="button" className="glass" onClick={k('captions')}><Ic.Captions size={20} /><span>{L('Altyazı', 'Subtitles')}</span></button>
      <button type="button" className="glass" onClick={k('MEDIA_AUDIO_TRACK')}><Ic.Speaker size={20} /><span>{L('Ses dili', 'Audio')}</span></button>
    </div>
  );
}

// ---------- sheets ----------

function FavSheet({ open, onClose, favs, onSaved }) {
  const [rows, setRows] = useState(favs);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setRows(favs.length ? favs : [{ name: '', num: '' }]); setErr(''); } }, [open, favs]);
  const set = (i, k, v) => { setErr(''); setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r))); };
  const save = async () => {
    const list = rows.map((r) => ({ name: r.name.trim(), num: r.num.trim() })).filter((r) => r.name || r.num);
    const bad = list.find((r) => !r.name || !/^[0-9]{1,4}$/.test(r.num));
    if (bad) { setErr(L('Her satıra bir ad ve 1-4 haneli bir kanal numarası yaz.', 'Give each row a name and a 1-4 digit channel number.')); return; }
    setSaving(true);
    const res = await hub.saveFavs(list.slice(0, 24));
    setSaving(false);
    if (!res?.ok) { setErr(L('Kaydedilemedi. Stick\'e ulaşılamıyor olabilir, tekrar dene.', 'Couldn\'t save. Try again.')); return; }
    onSaved(res.favs); onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title={L('Favori kanallar', 'Favourite channels')} className="fav-sheet">
      <p className="fav-help">{L('Kanalın TV\'deki numarasını yaz. Liste evdeki bütün telefonlarda aynı.', 'Use the channel\'s number on the TV. Every phone at home shares this list.')}</p>
      <div className="fav-list">
        {rows.map((r, i) => (
          <div key={i} className="fav-line">
            <input inputMode="numeric" maxLength={4} placeholder="1" value={r.num} aria-label={L('Kanal numarası', 'Channel number')}
              onChange={(e) => set(i, 'num', e.target.value.replace(/[^0-9]/g, ''))} />
            <input maxLength={24} placeholder="TRT 1" value={r.name} aria-label={L('Kanal adı', 'Channel name')}
              onChange={(e) => set(i, 'name', e.target.value)} />
            <button type="button" className="round glass small" aria-label={L('Sil', 'Remove')}
              onClick={() => { tick(); setRows(rows.filter((_, j) => j !== i)); }}><Ic.Close size={16} /></button>
          </div>
        ))}
      </div>
      {err && <p className="fav-err" role="alert">{err}</p>}
      <div className="fav-actions">
        <button type="button" className="pill glass" disabled={rows.length >= 24} onClick={() => { tick(); setRows([...rows, { name: '', num: '' }]); }}>
          <Ic.Plus size={16} /> {L('Kanal ekle', 'Add channel')}
        </button>
        <button type="button" className="pill solid" disabled={saving} onClick={save}>{saving ? L('Kaydediliyor…', 'Saving…') : L('Kaydet', 'Save')}</button>
      </div>
    </Sheet>
  );
}

// The rarely used keys, in a thin bar under the top bar. Tap it or pull it down to open; it opens
// over the page (nothing below moves) and closes by itself after a few quiet seconds.
export function KeysDrawer({ onKey, onOpenApp, off }) {
  const [open, setOpen] = useState(false);
  const g = useRef(null);
  const quiet = useRef(null);
  const later = () => { clearTimeout(quiet.current); quiet.current = setTimeout(() => setOpen(false), 9000); };
  useEffect(() => () => clearTimeout(quiet.current), []);
  const toggle = (v) => { tick(); setOpen(v); if (v) later(); };
  const k = (name) => () => { tick(); onKey(name); later(); };
  const keys = [
    [L('Canlı TV', 'Live TV'), <Ic.Screen size={20} />, () => { tick(); onOpenApp(LIVE_TV); setOpen(false); }],
    [L('Kaynak', 'Input'), <Ic.Input size={20} />, k('input')],
    [L('Bilgi', 'Info'), <span className="x-txt">i</span>, k('info')],
    [L('Rehber', 'Guide'), <Ic.Grid size={20} />, k('guide')],
    [L('Altyazı', 'Subtitles'), <Ic.Captions size={20} />, k('captions')],
    [L('Ses dili', 'Audio'), <Ic.Speaker size={20} />, k('MEDIA_AUDIO_TRACK')],
    [L('Menü', 'Menu'), <Ic.More size={20} />, k('menu')],
    [L('Ayarlar', 'Settings'), <Ic.Gear size={20} />, k('settings')],
  ];
  // The top area has its own pull-down (couch-tv's More sheet); these touches must not reach it.
  const stop = (e) => e.stopPropagation();
  const down = (e) => { stop(e); g.current = { y: e.clientY, moved: false }; };
  const move = (e) => {
    stop(e); const s = g.current; if (!s) return;
    if (!open && e.clientY - s.y > 18) { s.moved = true; g.current = null; toggle(true); }
    else if (open && s.y - e.clientY > 18) { s.moved = true; g.current = null; toggle(false); }
  };
  const up = (e) => { stop(e); const s = g.current; g.current = null; if (s && !s.moved) toggle(!open); };
  if (off) return null;
  return (
    <div className={`keys-drawer ${open ? 'open' : ''}`}>
      <button type="button" className="kd-handle" aria-expanded={open} aria-label={L('Diğer tuşlar', 'More keys')}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { g.current = null; }}
        onClick={(e) => { if (e.detail === 0) toggle(!open); }}>
        <span className="kd-dots" aria-hidden="true"><Ic.Captions size={14} /><Ic.Input size={14} /><Ic.Gear size={14} /></span>
        <span>{L('Diğer tuşlar', 'More keys')}</span>
        <Ic.Chevron size={14} className="kd-chev" />
      </button>
      {open && (
        <>
          <div className="kd-scrim" onPointerDown={stop} onClick={() => setOpen(false)} />
          <div className="kd-panel glass" onPointerDown={stop} onPointerMove={stop}>
            <div className="keys-grid">
              {keys.map(([label, icon, fn]) => (
                <button key={label} type="button" className="x-key" onClick={fn}>{icon}<span>{label}</span></button>
              ))}
            </div>
            <div className="color-keys" role="group" aria-label={L('Renk tuşları', 'Colour keys')}>
              {[['PROG_RED', 'red', L('Kırmızı', 'Red')], ['PROG_GREEN', 'green', L('Yeşil', 'Green')],
                ['PROG_YELLOW', 'yellow', L('Sarı', 'Yellow')], ['PROG_BLUE', 'blue', L('Mavi', 'Blue')]].map(([code, cls, label]) => (
                <button key={code} type="button" className={`ck ${cls}`} aria-label={label} onClick={k(code)} />
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ---------- the remote ----------

export function SalonRemote({ tv, tvApps, onKey, onVolume, onType, onOpenApp, padProps, offState }) {
  const [digits, setDigits] = useState(false);
  const [favs, setFavs] = useState([]);
  const [sheet, setSheet] = useState(null);
  const [forced, setForced] = useState(null);   // { mode, until }: what the phone just asked the TV to open
  const [, setNow] = useState(0);
  const off = Boolean(offState);
  const v = tv?.volume;
  const st = tv?.playing?.state;
  const pkg = tv?.app?.package;

  useEffect(() => { hub.favs().then((r) => { if (r?.ok) setFavs(r.favs); }); }, []);
  useEffect(() => {
    if (!forced) return undefined;
    const id = setTimeout(() => { setForced(null); setNow(Date.now()); }, Math.max(0, forced.until - Date.now()));
    return () => clearTimeout(id);
  }, [forced]);

  let mode = 'apps';
  if (off) mode = 'off';
  else if (forced && forced.until > Date.now()) mode = forced.mode;
  else if (isLive(pkg)) mode = 'live';
  else if (tv?.app && tv.app.id !== 'home' && ['playing', 'paused', 'buffering'].includes(st)) mode = 'video';
  useEffect(() => { if (mode !== 'live') setDigits(false); }, [mode]);

  const openApp = (p) => {
    setForced({ mode: isLive(p) ? 'live' : 'apps', until: Date.now() + 8000 });
    onOpenApp(p);
  };
  const [ch, setCh] = useChannel(mode === 'live');
  const tuned = (n) => hub.tuned(n).then((r) => { if (r?.ok) setCh(r); });
  const quick = (tvApps || []).filter((a) => !NOT_QUICK.includes(a.id) && !NOT_QUICK_PKG.includes(a.package) && a.package !== pkg).slice(0, 6);
  const key = (k) => () => { tick(); onKey(k); };

  return (
    <div className={`salon mode-${mode}`}>
      {mode === 'live' && <LiveStrip ch={ch} setCh={setCh} favs={favs} onKey={onKey} onEdit={() => setSheet('favs')} />}
      {mode === 'video' && <VideoStrip onKey={onKey} />}
      {mode === 'apps' && <AppsStrip apps={quick} onOpen={openApp} />}
      <div className="salon-mid">
        <Rocker label={L('Kanal', 'Channel')} upLabel="Channel up" downLabel="Channel down" disabled={off}
          onUp={() => onKey('channel_up')} onDown={() => onKey('channel_down')} onMid={() => setDigits(!digits)}
          midLabel={digits ? L('Yön tuşlarına dön', 'Back to arrows') : L('Kanal numarası yaz', 'Type a channel number')}
          mid={digits ? <><span className="rocker-val">{L('Yön', 'Pad')}</span><span className="rocker-cap">{L('Kanal', 'CH')}</span></>
            : mode === 'live' && ch?.num ? <><span className="rocker-val">{ch.num}</span><span className="rocker-cap">{L('Kanal', 'CH')}</span></>
              : <><Ic.Grid size={20} /><span className="rocker-cap">{L('Numara', 'Number')}</span></>} />
        <div className="salon-pad">
          {digits && !off ? <NumPad onKey={onKey} onClose={() => setDigits(false)} onTuned={tuned} /> : <Pad {...padProps} />}
        </div>
        <VolRocker v={v} onVolume={onVolume} disabled={off} />
      </div>
      <div className="salon-row">
        <button className="round big glass" aria-label={t('back')} onClick={key('back')}><Ic.Back /></button>
        <button className="round big glass" aria-label={t('home')} onClick={key('home')}><Ic.Home /></button>
        <button className="round big glass" aria-label={st === 'playing' ? t('pause') : st === 'paused' ? t('play') : t('play_pause')} onClick={key('play_pause')}>
          {st === 'playing' ? <Ic.Pause /> : st === 'paused' ? <Ic.Play /> : <Ic.PlayPause />}
        </button>
        <button className="round big glass type-key" aria-label={t('type_on_tv')} onClick={() => { tick(); onType(); }}><Ic.Keyboard /></button>
      </div>
      <FavSheet open={sheet === 'favs'} onClose={() => setSheet(null)} favs={favs} onSaved={setFavs} />
    </div>
  );
}
