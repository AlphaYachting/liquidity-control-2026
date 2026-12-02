import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Loader2, AlertTriangle, PauseCircle, RefreshCw } from 'lucide-react';
import { formatCurrency } from '@/lib/liquidityUtils';

// Monatsübertrag (02.12.2026): Was aus Vormonaten nicht automatisch übertragen wurde.
//  „Zu prüfen“ — vermutlich schon verrechnet oder erledigt, ein Mensch entscheidet.
//  „Ruhend“    — Planungen „on hold“, bleiben in ihrem Monat.
// Die Liste kommt aus der Funktion abrechnungUebertrag (aktion 'stand'), dieselbe Regel wie der tägliche Lauf.

const summe = (liste) => liste.reduce((s, x) => s + (Number(x.betrag) || 0), 0);

function Zeile({ eintrag, darfAendern, onAktion, getMonthLabel }) {
  const [entfaelltOffen, setEntfaelltOffen] = useState(false);
  const [grund, setGrund] = useState('');
  const [laeuft, setLaeuft] = useState(null);
  const [fehler, setFehler] = useState('');
  const istPlan = eintrag.art === 'planung';
  const ursprung = eintrag.ursprung && eintrag.ursprung !== eintrag.monat
    ? `${getMonthLabel(eintrag.monat)} (ursprünglich ${getMonthLabel(eintrag.ursprung)})`
    : getMonthLabel(eintrag.monat);

  const ausfuehren = async (aktion, extra = {}) => {
    setLaeuft(aktion); setFehler('');
    try {
      await onAktion({
        aktion,
        ...(istPlan ? { plan_id: eintrag.id } : { anweisung_id: eintrag.id }),
        grund_text: eintrag.grund_text,
        ...extra,
      });
      setEntfaelltOffen(false);
    } catch (e) {
      setFehler(e?.response?.data?.error || e.message || 'Fehler');
    } finally {
      setLaeuft(null);
    }
  };

  return (
    <div className="p-2 bg-white/80 rounded-lg border text-xs space-y-1.5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge className="text-xs py-0 bg-slate-100 text-slate-700">{istPlan ? 'Planung' : 'Anweisung'}</Badge>
            <span className="font-medium">{eintrag.kunde || '—'}</span>
            <span className="font-semibold">{formatCurrency(eintrag.betrag, { decimals: 2 })}</span>
            <span className="text-muted-foreground">{ursprung}</span>
          </div>
          <p className="text-muted-foreground truncate max-w-[520px]">{eintrag.projekt || '—'}</p>
          <p className="text-amber-800">{eintrag.grund_text}</p>
        </div>
        {darfAendern && !entfaelltOffen && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {(istPlan || eintrag.rechnung_id) && (
              <Button size="sm" variant="outline" className="h-6 text-xs px-2" disabled={!!laeuft}
                onClick={() => ausfuehren('ist_verrechnet', eintrag.rechnung_id ? { rechnung_id: eintrag.rechnung_id } : {})}>
                {laeuft === 'ist_verrechnet' && <Loader2 className="w-3 h-3 animate-spin mr-1" />}
                {eintrag.rechnung_nummer ? `Ist verrechnet (Rg. ${eintrag.rechnung_nummer})` : 'Ist verrechnet'}
              </Button>
            )}
            {istPlan && (
              <Button size="sm" variant="outline" className="h-6 text-xs px-2" disabled={!!laeuft}
                onClick={() => ausfuehren('doch_uebertragen')}>
                {laeuft === 'doch_uebertragen' && <Loader2 className="w-3 h-3 animate-spin mr-1" />}
                Doch übertragen
              </Button>
            )}
            <Button size="sm" variant="outline" className="h-6 text-xs px-2" disabled={!!laeuft}
              onClick={() => { setEntfaelltOffen(true); setGrund(''); }}>
              Entfällt …
            </Button>
          </div>
        )}
      </div>
      {entfaelltOffen && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <Input value={grund} onChange={(e) => setGrund(e.target.value)} placeholder="Grund (Pflicht)"
            className="h-7 text-xs flex-1 min-w-[240px] bg-white" />
          <Button size="sm" className="h-7 text-xs px-2" disabled={!grund.trim() || !!laeuft}
            onClick={() => ausfuehren('entfaellt', { grund: grund.trim() })}>
            {laeuft === 'entfaellt' && <Loader2 className="w-3 h-3 animate-spin mr-1" />}
            Entfällt
          </Button>
          <button type="button" onClick={() => setEntfaelltOffen(false)} className="text-xs text-muted-foreground hover:text-foreground px-1">Abbrechen</button>
        </div>
      )}
      {fehler && <p className="text-xs text-destructive">{fehler}</p>}
    </div>
  );
}

export default function UebertragPanel({ stand, isLoading, error, onRetry, darfAendern, onAktion, getMonthLabel }) {
  const [pruefenOffen, setPruefenOffen] = useState(false);
  const [ruhendOffen, setRuhendOffen] = useState(false);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="w-3 h-3 animate-spin" /> Vormonate werden gegen die Rechnungen geprüft …
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex items-center gap-2 text-xs text-destructive">
        <AlertTriangle className="w-3.5 h-3.5" />
        Prüfung der Vormonate fehlgeschlagen: {error?.response?.data?.error || error.message}
        <button type="button" onClick={onRetry} className="underline flex items-center gap-1"><RefreshCw className="w-3 h-3" />Erneut versuchen</button>
      </div>
    );
  }
  if (!stand) return null;

  const pruefen = [...(stand.pruefen || []), ...(stand.anweisungen_pruefen || [])]
    .sort((a, b) => (a.ursprung || a.monat || '').localeCompare(b.ursprung || b.monat || ''));
  const ruhend = stand.ruhend || [];
  if (!pruefen.length && !ruhend.length) return null;

  return (
    <div className="space-y-3">
      {pruefen.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/50 p-3 space-y-2">
          <button type="button" onClick={() => setPruefenOffen((o) => !o)} className="w-full flex items-center justify-between text-left">
            <span className="flex items-center gap-2 text-xs font-semibold text-amber-800 uppercase tracking-wider">
              <AlertTriangle className="w-3.5 h-3.5" />
              Zu prüfen — vermutlich schon verrechnet ({pruefen.length})
            </span>
            <span className="text-xs text-amber-800">{formatCurrency(summe(pruefen), { decimals: 2 })} netto {pruefenOffen ? '▲' : '▼'}</span>
          </button>
          {pruefenOffen && (
            <>
              <p className="text-xs text-amber-900">
                Diese Einträge aus Vormonaten wurden nicht in den laufenden Monat übernommen, weil die Rechnungen dagegen sprechen.
                Sie zählen in keiner Summe, bis jemand entscheidet.
              </p>
              {pruefen.map((e) => (
                <Zeile key={`${e.art}-${e.id}`} eintrag={e} darfAendern={darfAendern} onAktion={onAktion} getMonthLabel={getMonthLabel} />
              ))}
            </>
          )}
        </div>
      )}
      {ruhend.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
          <button type="button" onClick={() => setRuhendOffen((o) => !o)} className="w-full flex items-center justify-between text-left">
            <span className="flex items-center gap-2 text-xs font-semibold text-slate-700 uppercase tracking-wider">
              <PauseCircle className="w-3.5 h-3.5" />
              Ruhend (on hold) ({ruhend.length})
            </span>
            <span className="text-xs text-slate-700">{formatCurrency(summe(ruhend), { decimals: 2 })} netto {ruhendOffen ? '▲' : '▼'}</span>
          </button>
          {ruhendOffen && ruhend.map((e) => (
            <div key={e.id} className="flex items-center justify-between gap-2 p-2 bg-white/80 rounded-lg border text-xs">
              <div className="min-w-0">
                <span className="font-medium">{e.kunde || '—'}</span>
                <span className="text-muted-foreground"> · {e.projekt || '—'}</span>
                {e.hinweis && <p className="text-amber-800">{e.hinweis}</p>}
              </div>
              <div className="flex items-center gap-2 whitespace-nowrap">
                <span className="text-muted-foreground">{getMonthLabel(e.monat)}</span>
                <span className="font-semibold">{formatCurrency(e.betrag, { decimals: 2 })}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
