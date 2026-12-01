// Salon TV's phone remote (fork only), design B "smart": the strip at the top changes with what is on
// the TV (Live TV: favourite channels and previous channel; a video: skip and subtitles; home or an
// app: open another app). The pad, volume, channel and the bottom row never move, so a change on the
// TV cannot put a different button under the thumb. Rare keys live in the "More keys" panel.
import { useEffect, useState } from 'react';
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

function NumPad({ onKey, onClose }) {
  const press = (k) => () => { tick(); onKey(k); };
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

function LiveStrip({ favs, onKey, onEdit }) {
  const [busy, setBusy] = useState(null);
  const go = async (f) => {
    tick(); setBusy(f.num);
    try { for (const d of f.num) await onKey(d); } finally { setTimeout(() => setBusy(null), 900); }
  };
  return (
    <div className="ctx ctx-live">
      <div className="ctx-live-head">
        <span className="ctx-tag"><Ic.Screen size={16} /> {L('Canlı TV', 'Live TV')}</span>
        <button type="button" className="prev-ch" onClick={() => { tick(); onKey('LAST_CHANNEL'); }}>
          <Ic.Replay size={18} /> {L('Önceki kanal', 'Previous channel')}
        </button>
      </div>
      <div className="fav-row" role="group" aria-label={L('Favori kanallar', 'Favourite channels')}>
        {favs.map((f) => (
          <button key={`${f.num}-${f.name}`} type="button" className={`fav glass ${busy === f.num ? 'lit' : ''}`} onClick={() => go(f)}>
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

function KeysSheet({ open, onClose, onKey, onOpen }) {
  const k = (name) => () => { tick(); onKey(name); onClose(); };
  const keys = [
    [L('Canlı TV', 'Live TV'), <Ic.Screen size={22} />, () => { tick(); onOpen(LIVE_TV); onClose(); }],
    [L('Kaynak', 'Input'), <Ic.Input size={22} />, k('input')],
    [L('Bilgi', 'Info'), <span className="x-txt">i</span>, k('info')],
    [L('Rehber', 'Guide'), <Ic.Grid size={22} />, k('guide')],
    [L('Altyazı', 'Subtitles'), <Ic.Captions size={22} />, k('captions')],
    [L('Ses dili', 'Audio'), <Ic.Speaker size={22} />, k('MEDIA_AUDIO_TRACK')],
    [L('Menü', 'Menu'), <Ic.More size={22} />, k('menu')],
    [L('Ayarlar', 'Settings'), <Ic.Gear size={22} />, k('settings')],
  ];
  return (
    <Sheet open={open} onClose={onClose} title={L('Diğer tuşlar', 'More keys')} className="keys-sheet">
      <div className="keys-grid">
        {keys.map(([label, icon, fn]) => (
          <button key={label} type="button" className="x-key glass" onClick={fn}>{icon}<span>{label}</span></button>
        ))}
      </div>
      <div className="color-keys" role="group" aria-label={L('Renk tuşları', 'Colour keys')}>
        {[['PROG_RED', 'red', L('Kırmızı', 'Red')], ['PROG_GREEN', 'green', L('Yeşil', 'Green')],
          ['PROG_YELLOW', 'yellow', L('Sarı', 'Yellow')], ['PROG_BLUE', 'blue', L('Mavi', 'Blue')]].map(([code, cls, label]) => (
          <button key={code} type="button" className={`ck ${cls}`} aria-label={label} onClick={k(code)} />
        ))}
      </div>
    </Sheet>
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
  const quick = (tvApps || []).filter((a) => !NOT_QUICK.includes(a.id) && !NOT_QUICK_PKG.includes(a.package) && a.package !== pkg).slice(0, 6);
  const key = (k) => () => { tick(); onKey(k); };

  return (
    <div className={`salon mode-${mode}`}>
      {mode === 'live' && <LiveStrip favs={favs} onKey={onKey} onEdit={() => setSheet('favs')} />}
      {mode === 'video' && <VideoStrip onKey={onKey} />}
      {mode === 'apps' && <AppsStrip apps={quick} onOpen={openApp} />}
      <div className="salon-mid">
        <Rocker label={t('volume')} upLabel="Volume up" downLabel="Volume down" disabled={off}
          onUp={() => onVolume('up')} onDown={() => onVolume('down')} onMid={() => onVolume('mute')}
          midLabel={v?.muted ? 'Unmute' : 'Mute'}
          mid={<>{v?.muted ? <Ic.Muted size={20} /> : <Ic.Speaker size={20} />}
            <span className="rocker-val">{v?.muted ? L('Sessiz', 'Mute') : (v?.known ? v.level : L('Ses', 'Vol'))}</span></>} />
        <div className="salon-pad">
          {digits && !off ? <NumPad onKey={onKey} onClose={() => setDigits(false)} /> : <Pad {...padProps} />}
        </div>
        <Rocker label={L('Kanal', 'Channel')} upLabel="Channel up" downLabel="Channel down" disabled={off}
          onUp={() => onKey('channel_up')} onDown={() => onKey('channel_down')} onMid={() => setDigits(!digits)}
          midLabel={digits ? L('Yön tuşlarına dön', 'Back to arrows') : L('Kanal numarası yaz', 'Type a channel number')}
          mid={<><span className="rocker-val">{digits ? L('Yön', 'Pad') : '123'}</span><span className="rocker-cap">{L('Kanal', 'CH')}</span></>} />
      </div>
      <div className="salon-row">
        <button className="round big glass" aria-label={t('back')} onClick={key('back')}><Ic.Back /></button>
        <button className="round big glass" aria-label={t('home')} onClick={key('home')}><Ic.Home /></button>
        <button className="round big glass" aria-label={st === 'playing' ? t('pause') : st === 'paused' ? t('play') : t('play_pause')} onClick={key('play_pause')}>
          {st === 'playing' ? <Ic.Pause /> : st === 'paused' ? <Ic.Play /> : <Ic.PlayPause />}
        </button>
        <button className="round big glass type-key" aria-label={t('type_on_tv')} onClick={() => { tick(); onType(); }}><Ic.Keyboard /></button>
        <button className="round big glass" aria-label={L('Diğer tuşlar', 'More keys')} onClick={() => { tick(); setSheet('keys'); }}><Ic.More /></button>
      </div>
      <KeysSheet open={sheet === 'keys'} onClose={() => setSheet(null)} onKey={onKey} onOpen={openApp} />
      <FavSheet open={sheet === 'favs'} onClose={() => setSheet(null)} favs={favs} onSaved={setFavs} />
    </div>
  );
}
