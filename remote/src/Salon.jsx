// Salon TV's phone remote layout (fork only): a smaller round pad between a big volume rocker and a
// channel rocker, the round buttons under it, and a row of extra keys. It reuses couch-tv's own Pad,
// so swiping, holding OK and the "TV is off" messages work as before.
import { useState } from 'react';
import * as Ic from './icons.jsx';
import { tick } from './haptics.js';
import { locale, t } from './i18n.js';
import { Pad, useRepeat } from './Remote.jsx';
import './salon.css';

const tr = () => String(locale() || '').startsWith('tr');
const L = (a, b) => (tr() ? a : b);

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
      <button type="button" className="np-side" aria-label={L('Kapat', 'Close')} onClick={() => { tick(); onClose(); }}><Ic.Close size={20} /></button>
      <button type="button" onClick={press('0')}>0</button>
      <button type="button" className="np-side" aria-label="OK" onClick={press('ok')}>OK</button>
    </div>
  );
}

export function SalonRemote({ tv, onKey, onVolume, onType, onLaunch, padProps, offState }) {
  const [digits, setDigits] = useState(false);
  const v = tv?.volume;
  const st = tv?.playing?.state;
  const off = Boolean(offState);
  const key = (k) => () => { tick(); onKey(k); };
  const extras = [
    ['live', L('Canlı TV', 'Live TV'), <Ic.Screen size={20} />, () => { tick(); onLaunch(); }],
    ['captions', L('Altyazı', 'Subtitles'), <Ic.Captions size={20} />, key('captions')],
    ['audio', L('Ses dili', 'Audio'), <Ic.Speaker size={20} />, key('MEDIA_AUDIO_TRACK')],
    ['info', L('Bilgi', 'Info'), <span className="x-txt">i</span>, key('info')],
    ['input', L('Kaynak', 'Input'), <Ic.Input size={20} />, key('input')],
    ['settings', L('Ayarlar', 'Settings'), <Ic.Gear size={20} />, key('settings')],
  ];
  return (
    <div className="salon">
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
          midLabel={L('Kanal numarası yaz', 'Type a channel number')}
          mid={<><span className="rocker-val">{digits ? L('Yön', 'Arrows') : '123'}</span><span className="rocker-cap">{L('Kanal', 'CH')}</span></>} />
      </div>
      <div className="salon-row">
        <button className="round big glass" aria-label={t('back')} onClick={key('back')}><Ic.Back /></button>
        <button className="round big glass" aria-label={t('home')} onClick={key('home')}><Ic.Home /></button>
        <button className="round big glass" aria-label={st === 'playing' ? t('pause') : st === 'paused' ? t('play') : t('play_pause')} onClick={key('play_pause')}>
          {st === 'playing' ? <Ic.Pause /> : st === 'paused' ? <Ic.Play /> : <Ic.PlayPause />}
        </button>
        <button className="round big glass type-key" aria-label={t('type_on_tv')} onClick={() => { tick(); onType(); }}><Ic.Keyboard /></button>
      </div>
      <div className="salon-extras" role="group" aria-label={L('Diğer tuşlar', 'More keys')}>
        {extras.map(([id, label, icon, fn]) => (
          <button key={id} type="button" className="x-key glass" disabled={off} onClick={fn}>
            {icon}<span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
