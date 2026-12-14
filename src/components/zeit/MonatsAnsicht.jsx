import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Skeleton } from '@/components/ui/skeleton';
import { RITTLER, STATUS_COLORS } from '@/components/sprint/sprintConfig';
import { dauerText, MODELL_FARBE } from '@/lib/zeit/tagesAuswertung';
import { werteMonatAus, monatsGrenzen, monatsName, monatVon, verschiebeMonat } from '@/lib/zeit/monatsAuswertung';
import { GRUND_LABEL } from './VerrechenbarSchalter';
import TaetigkeitBalken from './TaetigkeitBalken';

const GRENZE = 3000;
const MAX_PROJEKTE = 8;
const farbeVon = (kategorie) => MODELL_FARBE[kategorie] || RITTLER.decorGray;

const Titel = ({ children }) => (
  <p className="text-[11px] font-bold uppercase tracking-wide mb-2" style={{ color: RITTLER.textSecondary }}>{children}</p>
);

const Karte = ({ children, className = '' }) => (
  <div className={`bg-white rounded border p-4 ${className}`} style={{ borderColor: RITTLER.line }}>{children}</div>
);

const Kachel = ({ titel, wert, zusatz }) => (
  <div className="p-3 rounded bg-white" style={{ border: `1px solid ${RITTLER.line}` }}>
    <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: RITTLER.textSecondary }}>{titel}</p>
    <p className="text-[19px] font-bold tabular-nums mt-1" style={{ color: RITTLER.black }}>{wert}</p>
    <p className="text-xs mt-0.5" style={{ color: RITTLER.textSecondary }}>{zusatz}</p>
  </div>
);

const Zeile = ({ links, rechts }) => (
  <p className="text-sm flex justify-between gap-3 py-0.5" style={{ color: RITTLER.black }}>
    <span className="truncate">{links}</span>
    <span className="tabular-nums shrink-0" style={{ color: RITTLER.textSecondary }}>{rechts}</span>
  </p>
);

// Die eigenen Zeiten eines Monats. Eigener Baustein mit eigener Abfrage — wird erst geladen,
// wenn jemand in „Meine Zeiten“ auf „Monat“ schaltet. Nur lesen, kein Teamvergleich.
export default function MonatsAnsicht({ email, heute, pflichtAb, projektLabel, onWoche }) {
  const aktuell = monatVon(heute);
  const fruehester = monatVon(pflichtAb) || aktuell;
  const [monat, setMonat] = useState(aktuell);
  const { von, bis } = monatsGrenzen(monat);

  const { data: rows, isLoading, isError, refetch } = useQuery({
    queryKey: ['zeitenMonat', email, monat],
    enabled: !!email,
    queryFn: () => base44.entities.TimeEntry.filter(
      { person_email: email, entry_date: { $gte: von, $lte: bis } }, 'entry_date', GRENZE,
    ),
  });

  const a = useMemo(
    () => (rows ? werteMonatAus({ eintraege: rows, monat, heute, projektVon: (e) => projektLabel(e).voll }) : null),
    [rows, monat, heute, projektLabel],
  );

  const laufend = monat === aktuell;
  const hinweis = laufend
    ? `laufender Monat · ausgewertet bis gestern${a ? ` · ${a.tage} ${a.tage === 1 ? 'Tag' : 'Tage'} mit Buchung` : ''}`
    : `abgeschlossener Monat${a ? ` · ${a.tage} ${a.tage === 1 ? 'Tag' : 'Tage'} mit Buchung` : ''}`;

  const pfeil = 'h-9 w-9 flex items-center justify-center rounded border bg-white disabled:opacity-40';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-label="Monat zurück" className={pfeil} style={{ borderColor: RITTLER.line, color: RITTLER.textSecondary }}
          disabled={monat <= fruehester} onClick={() => setMonat(verschiebeMonat(monat, -1))}>
          <ChevronLeft className="w-4 h-4" />
        </button>
        <p className="min-w-[160px] text-center text-[17px] font-bold" style={{ color: RITTLER.black }}>{monatsName(monat)}</p>
        <button type="button" aria-label="Monat vor" className={pfeil} style={{ borderColor: RITTLER.line, color: RITTLER.textSecondary }}
          disabled={monat >= aktuell} onClick={() => setMonat(verschiebeMonat(monat, 1))}>
          <ChevronRight className="w-4 h-4" />
        </button>
        <p className="text-xs" style={{ color: RITTLER.textSecondary }}>{hinweis}</p>
      </div>

      {isError ? (
        <Karte>
          <p className="text-sm" style={{ color: RITTLER.black }}>Die Monatswerte konnten nicht geladen werden.</p>
          <button type="button" className="mt-2 text-xs font-bold uppercase tracking-wide px-2.5 py-1 rounded border"
            style={{ borderColor: RITTLER.line, color: RITTLER.black }} onClick={() => refetch()}>
            Erneut versuchen
          </button>
        </Karte>
      ) : isLoading || !a ? (
        <div className="space-y-3"><Skeleton className="h-20 w-full bg-muted" /><Skeleton className="h-56 w-full bg-muted" /></div>
      ) : a.anzahl === 0 ? (
        <Karte>
          <p className="text-sm" style={{ color: RITTLER.textSecondary }}>
            {laufend ? 'In diesem Monat gibt es bis gestern noch keine Buchung.' : 'In diesem Monat gibt es keine Buchung.'}
          </p>
        </Karte>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <Kachel titel="Gebucht im Monat" wert={dauerText(a.gebucht)}
              zusatz={`${a.anzahl} ${a.anzahl === 1 ? 'Buchung' : 'Buchungen'} an ${a.tage} ${a.tage === 1 ? 'Tag' : 'Tagen'}`} />
            <Kachel titel="Verrechenbar" wert={dauerText(a.verr)} zusatz={`${a.verrAnteil} % der gebuchten Zeit`} />
            <Kachel titel="Nicht verrechenbar" wert={dauerText(a.nv)} zusatz={`${a.nvAnteil} % der gebuchten Zeit`} />
            <Kachel titel="Ø je Tag" wert={dauerText(a.schnitt)} zusatz="gebuchte Zeit je Tag mit Buchung" />
          </div>

          <Karte>
            <Titel>Wohin meine Zeit ging</Titel>
            <div className="flex h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: RITTLER.surface }}>
              {a.arten.map((art) => (
                <div key={art.key} style={{ width: `${(art.minuten / a.gebucht) * 100}%`, backgroundColor: farbeVon(art.key) }} />
              ))}
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 mt-2.5">
              {a.arten.map((art) => (
                <span key={art.key} className="flex items-center gap-1.5 text-xs" style={{ color: RITTLER.textSecondary }}>
                  <span className="w-2 h-2 rounded-[2px]" style={{ backgroundColor: farbeVon(art.key) }} />
                  {art.label}
                  <span className="font-semibold tabular-nums" style={{ color: RITTLER.black }}>{dauerText(art.minuten)}</span>
                  <span className="tabular-nums">({art.anteil} %)</span>
                </span>
              ))}
            </div>
          </Karte>

          <div className="grid gap-4 lg:grid-cols-3">
            <Karte className="lg:col-span-2">
              <Titel>Wochen im Monat</Titel>
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[520px]">
                  <thead>
                    <tr className="text-[11px] uppercase tracking-wide" style={{ color: RITTLER.textSecondary }}>
                      <th scope="col" className="text-left font-bold py-1.5 pr-2">Woche</th>
                      <th scope="col" className="text-right font-bold py-1.5 px-2">Tage</th>
                      <th scope="col" className="text-right font-bold py-1.5 px-2">Gebucht</th>
                      <th scope="col" className="text-right font-bold py-1.5 px-2">Verrechenbar</th>
                      <th scope="col" className="text-right font-bold py-1.5 px-2">Nicht verr.</th>
                      <th scope="col" className="text-right font-bold py-1.5 pl-2">Ø je Tag</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.wochen.map((w) => (
                      <tr key={w.montag} className="border-t" style={{ borderColor: RITTLER.line }}>
                        <th scope="row" className="text-left font-semibold py-2 pr-2">
                          <button type="button" className="hover:underline text-left" style={{ color: RITTLER.black }}
                            title="Diese Woche in der Wochenansicht öffnen" onClick={() => onWoche?.(w.ersterTag)}>
                            {w.label}
                          </button>
                        </th>
                        <td className="text-right tabular-nums py-2 px-2">{w.tage}</td>
                        <td className="text-right tabular-nums py-2 px-2">{dauerText(w.gebucht)}</td>
                        <td className="text-right tabular-nums py-2 px-2" style={{ color: STATUS_COLORS.doneText }}>{dauerText(w.verr)}</td>
                        <td className="text-right tabular-nums py-2 px-2" style={{ color: STATUS_COLORS.attention }}>{dauerText(w.nv)}</td>
                        <td className="text-right tabular-nums py-2 pl-2">{dauerText(w.schnitt)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t font-bold" style={{ borderColor: RITTLER.black }}>
                      <th scope="row" className="text-left py-2 pr-2">Monat</th>
                      <td className="text-right tabular-nums py-2 px-2">{a.tage}</td>
                      <td className="text-right tabular-nums py-2 px-2">{dauerText(a.gebucht)}</td>
                      <td className="text-right tabular-nums py-2 px-2" style={{ color: STATUS_COLORS.doneText }}>{dauerText(a.verr)}</td>
                      <td className="text-right tabular-nums py-2 px-2" style={{ color: STATUS_COLORS.attention }}>{dauerText(a.nv)}</td>
                      <td className="text-right tabular-nums py-2 pl-2">{dauerText(a.schnitt)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="text-xs mt-2" style={{ color: RITTLER.textSecondary }}>Ein Klick auf eine Woche öffnet sie in der Wochenansicht.</p>
            </Karte>

            <div className="space-y-4">
              <Karte>
                <Titel>Nicht verrechenbar nach Grund</Titel>
                {a.gruende.length === 0 ? (
                  <p className="text-sm" style={{ color: RITTLER.textSecondary }}>Keine nicht verrechenbare Zeit.</p>
                ) : a.gruende.map(([grund, minuten]) => (
                  <Zeile key={grund} links={GRUND_LABEL[grund] || grund} rechts={dauerText(minuten)} />
                ))}
              </Karte>
              <Karte>
                <Titel>Kennzeichen</Titel>
                <Zeile links="Als Mehraufwand markiert" rechts={dauerText(a.mehraufwand)} />
                <Zeile links="Über Kontingent" rechts={dauerText(a.ueberKontingent)} />
              </Karte>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Karte className="lg:col-span-2">
              <Titel>Verteilung auf Projekte</Titel>
              {a.projekte.slice(0, MAX_PROJEKTE).map((p) => (
                <div key={p.label} className="py-1.5">
                  <p className="text-sm flex justify-between gap-3" style={{ color: RITTLER.black }}>
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-1 h-4 rounded-full shrink-0" style={{ backgroundColor: farbeVon(p.kategorie) }} />
                      <span className="truncate">{p.label}</span>
                    </span>
                    <span className="tabular-nums shrink-0" style={{ color: RITTLER.textSecondary }}>{dauerText(p.minuten)}</span>
                  </p>
                  <div className="mt-1 h-1 rounded-full" style={{ backgroundColor: RITTLER.surface }}>
                    <div className="h-1 rounded-full"
                      style={{ width: `${(p.minuten / a.projekte[0].minuten) * 100}%`, backgroundColor: farbeVon(p.kategorie) }} />
                  </div>
                </div>
              ))}
              {a.projekte.length > MAX_PROJEKTE && (
                <Zeile
                  links={`${a.projekte.length - MAX_PROJEKTE} weitere Projekte`}
                  rechts={dauerText(a.projekte.slice(MAX_PROJEKTE).reduce((s, p) => s + p.minuten, 0))}
                />
              )}
            </Karte>
            <Karte>
              <TaetigkeitBalken eintraege={a.eintraege} titel="Tätigkeit im Monat" />
            </Karte>
          </div>

          <p className="text-xs" style={{ color: RITTLER.textSecondary }}>
            Hier stehen nur die eigenen Zeiten. Der laufende Tag zählt noch nicht mit.
            {rows.length >= GRENZE && ' Sehr viele Buchungen — es wurden nur die ersten 3.000 berücksichtigt.'}
          </p>
        </>
      )}
    </div>
  );
}
