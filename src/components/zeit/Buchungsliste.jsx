import React from 'react';
import { Pencil, Trash2, Plus } from 'lucide-react';
import { RITTLER, STATUS_COLORS } from '@/components/sprint/sprintConfig';
import BuchungZeile from './BuchungZeile';
import { regelnFuer } from '@/lib/zeit/rundung';
import { minuteVonIso, uhr, dauerText } from '@/lib/zeit/tagesAuswertung';

// Jede Buchung des Tages als Zeile — Korrekturen stehen unter ihrem Original.
// Mit Anwesenheitserfassung (Pilot oder ab Stichtag) stehen Kommen, Pause und Gehen als schmale
// Zeilen dazwischen, nach Uhrzeit einsortiert. Die Buchungszeilen selbst bleiben unverändert.
// Stempel ändert man nur per Antrag (Stift / Papierkorb öffnen den Antrag).

const zeitVon = (iso) => (iso ? uhr(minuteVonIso(iso)) : '');

// Kommen, Pause und Arztbesuch (Beginn + Ende in einer Zeile), Gehen aus den gültigen Stempeln des Tages
const PAAR = { pause_start: 'pause', pause_ende: 'pause', arzt_start: 'arzt', arzt_ende: 'arzt' };
function anwesenheitsZeilen(stempel = []) {
  const gueltig = stempel.filter((s) => (s.status || 'gueltig') === 'gueltig').sort((a, b) => a.zeit.localeCompare(b.zeit));
  const zeilen = [];
  let offen = null; // begonnene Pause oder begonnener Arztbesuch
  let block = null; // alle Stempel von Kommen bis Gehen — „Entfernen“ beim Kommen meint den ganzen Block
  for (const s of gueltig) {
    if (s.art === 'kommen') { block = []; zeilen.push({ typ: 'kommen', zeit: s.zeit, stempel: [s], block, homeoffice: s.ort === 'homeoffice' }); }
    block?.push(s);
    if (s.art === 'kommen') continue;
    if (s.art.endsWith('_start')) offen = s;
    else if (s.art.endsWith('_ende')) { zeilen.push({ typ: PAAR[s.art], zeit: offen ? offen.zeit : s.zeit, bis: s.zeit, stempel: [offen, s].filter(Boolean) }); offen = null; }
    else if (s.art === 'gehen') {
      if (offen) { zeilen.push({ typ: PAAR[offen.art], zeit: offen.zeit, bis: s.zeit, stempel: [offen] }); offen = null; }
      zeilen.push({ typ: 'gehen', zeit: s.zeit, stempel: [s], automatisch: s.quelle === 'auto' });
    }
  }
  if (offen) zeilen.push({ typ: PAAR[offen.art], zeit: offen.zeit, bis: null, stempel: [offen] });
  return zeilen;
}

const FARBE = { kommen: STATUS_COLORS.done, pause: STATUS_COLORS.attention, arzt: STATUS_COLORS.neutral, gehen: RITTLER.textSecondary };

function AnwesenheitsZeile({ z, offenFuer, kannAntrag, onAntrag, arztStatus }) {
  const paar = z.typ === 'pause' || z.typ === 'arzt';
  const offen = z.stempel.some((s) => offenFuer.has(s.id));
  const text = z.typ === 'kommen' ? (z.homeoffice ? 'Gekommen · Homeoffice' : 'Gekommen')
    : paar ? `${z.typ === 'arzt' ? 'Arztbesuch' : 'Pause'}${z.bis ? ` bis ${zeitVon(z.bis)} · ${dauerText((Date.parse(z.bis) - Date.parse(z.zeit)) / 60000)}` : ' läuft'}`
      : z.automatisch ? 'Gehen nicht gestempelt — automatisch beendet' : 'Gegangen';
  const letzter = z.block?.[z.block.length - 1];
  const loeschen = paar ? (z.stempel.length === 2 && { stempel: z.stempel, titel: z.typ === 'arzt' ? 'Arztbesuch entfernen' : 'Pause entfernen', text: `${z.typ === 'arzt' ? 'Arztbesuch' : 'Pause'} ${zeitVon(z.zeit)}–${zeitVon(z.bis)}` })
    : z.typ === 'kommen' ? (letzter?.art === 'gehen' && { stempel: z.block, titel: 'Arbeitszeit von Kommen bis Gehen entfernen', text: `Arbeitszeit ${zeitVon(z.zeit)}–${zeitVon(letzter.zeit)} samt Pausen` })
      : null;
  const quelleAntrag = z.stempel.some((s) => s.quelle === 'antrag');
  return (
    <div className="flex items-center gap-3 px-3 py-1.5" style={{ backgroundColor: 'hsl(var(--muted) / 0.45)' }}>
      <span className="w-1 h-5 rounded-full shrink-0" style={{ backgroundColor: FARBE[z.typ] }} />
      <span className="w-[150px] shrink-0 text-sm font-semibold tabular-nums" style={{ color: RITTLER.black }}>{zeitVon(z.zeit)}</span>
      <span className="flex-1 min-w-0 text-sm font-semibold" style={{ color: z.automatisch ? STATUS_COLORS.attention : RITTLER.black }}>{text}</span>
      {quelleAntrag && (
        <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-[2px]" style={{ color: RITTLER.textSecondary, backgroundColor: RITTLER.surface }}>per Antrag</span>
      )}
      {z.typ === 'arzt' && arztStatus && arztStatus !== 'genehmigt' && (
        <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-[2px]" style={{ color: STATUS_COLORS.attention, backgroundColor: STATUS_COLORS.attentionSurface }}>
          {arztStatus === 'abgelehnt' ? 'zählt nicht' : 'wartet auf Freigabe'}
        </span>
      )}
      {offen && (
        <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-[2px]" style={{ color: STATUS_COLORS.attention, backgroundColor: STATUS_COLORS.attentionSurface }}>Antrag offen</span>
      )}
      {kannAntrag && !offen && !z.automatisch && (
        <span className="flex items-center gap-0.5 shrink-0">
          {z.stempel.map((s) => (
            <button key={s.id} type="button" onClick={() => onAntrag({ typ: 'stempel_aendern', stempel: s })}
              aria-label="Uhrzeit ändern (Antrag)" title={paar ? (s.art.endsWith('_start') ? 'Beginn ändern (Antrag)' : 'Ende ändern (Antrag)') : 'Uhrzeit ändern (Antrag)'}
              className="p-1.5 rounded hover:bg-muted flex items-center gap-1 text-[10px]" style={{ color: RITTLER.textSecondary }}>
              <Pencil className="w-3.5 h-3.5" />{paar ? (s.art.endsWith('_start') ? 'Beginn' : 'Ende') : ''}
            </button>
          ))}
          {loeschen && (
            <button type="button" onClick={() => onAntrag({ typ: 'stempel_loeschen', stempel: loeschen.stempel[0], ids: loeschen.stempel.map((s) => s.id), text: loeschen.text })}
              aria-label={`${loeschen.titel} (Antrag)`} title={`${loeschen.titel} (Antrag)`} className="p-1.5 rounded hover:bg-muted">
              <Trash2 className="w-3.5 h-3.5" style={{ color: RITTLER.textSecondary }} />
            </button>
          )}
        </span>
      )}
    </div>
  );
}

export default function Buchungsliste({
  auswertung, eintraege, projektLabel, gesperrt, projekteById = {}, settings = {}, onAendern, onLoeschen, onGeaendert, onWeiter,
  anwesenheit = null, antragOffenFuer = new Set(), kannStempelAntrag = false, onStempelAntrag, arztStatus = null,
}) {
  const regelnVon = (e) => regelnFuer(projekteById[e.project_id], settings);
  const ueberschneidend = new Set(auswertung.blocks.filter((b) => b.ueberschneidet).map((b) => b.entry.id));
  const anw = anwesenheit ? anwesenheitsZeilen(anwesenheit) : [];

  if (!eintraege.length && !anw.length) {
    return (
      <div className="p-8 text-center text-sm bg-white rounded border" style={{ borderColor: RITTLER.line, color: RITTLER.textSecondary }}>
        <p>Für diesen Tag ist nichts erfasst.</p>
        {kannStempelAntrag && anwesenheit && (
          <button type="button" onClick={() => onStempelAntrag({ typ: 'stempel_fehlt', leer: !anw.length })} className="mt-2 text-xs underline">
            Kommen, Pause, Arztbesuch oder Gehen vergessen? Nachtragen
          </button>
        )}
      </div>
    );
  }

  const korrekturen = eintraege.filter((e) => e.korrektur_zu);
  const korrekturenZu = korrekturen.reduce((acc, k) => {
    (acc[k.korrektur_zu] = acc[k.korrektur_zu] || []).push(k);
    return acc;
  }, {});
  const originale = eintraege.filter((e) => !e.korrektur_zu);

  // Eine Liste nach Uhrzeit: Buchungen und Anwesenheit gemischt. Buchungen ohne Zeitfenster ans Ende.
  const RANG = { kommen: 0, buchung: 1, pause: 2, arzt: 2, gehen: 3 };
  // Ohne Anwesenheitserfassung bleibt die Reihenfolge genau so, wie sie übergeben wird.
  const buchungen = originale.map((e) => ({ typ: 'buchung', zeit: e.started_at || null, e }));
  const zeilen = !anwesenheit ? buchungen : [...buchungen, ...anw].sort((a, b) => {
    if (!a.zeit && !b.zeit) return 0;
    if (!a.zeit) return 1;
    if (!b.zeit) return -1;
    return a.zeit.localeCompare(b.zeit) || RANG[a.typ] - RANG[b.typ];
  });

  return (
    <div className="bg-white rounded border divide-y" style={{ borderColor: RITTLER.line }}>
      {zeilen.map((z, i) => (z.typ === 'buchung' ? (
        <React.Fragment key={z.e.id}>
          <BuchungZeile
            eintrag={z.e}
            label={projektLabel(z.e)}
            ueberschneidet={ueberschneidend.has(z.e.id)}
            gesperrt={gesperrt}
            korrigiert={!!korrekturenZu[z.e.id]}
            regeln={regelnVon(z.e)}
            onAendern={onAendern}
            onLoeschen={onLoeschen}
            onGeaendert={onGeaendert}
            onWeiter={onWeiter}
          />
          {(korrekturenZu[z.e.id] || []).map((k) => (
            <BuchungZeile key={k.id} eintrag={k} label={projektLabel(k)} istKorrektur gesperrt />
          ))}
        </React.Fragment>
      ) : (
        <AnwesenheitsZeile key={`a${i}-${z.zeit}`} z={z} offenFuer={antragOffenFuer} arztStatus={arztStatus} kannAntrag={kannStempelAntrag} onAntrag={onStempelAntrag} />
      )))}
      {kannStempelAntrag && anwesenheit && (
        <div className="px-3 py-1.5 flex justify-end">
          <button type="button" onClick={() => onStempelAntrag({ typ: 'stempel_fehlt', leer: !anw.length })}
            className="text-xs flex items-center gap-1 underline" style={{ color: RITTLER.textSecondary }}>
            <Plus className="w-3 h-3" /> Kommen, Pause, Arztbesuch oder Gehen vergessen? Nachtragen
          </button>
        </div>
      )}
    </div>
  );
}
