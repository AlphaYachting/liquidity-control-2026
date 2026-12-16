import React from 'react';
import useCockpitKennzahlen from '@/hooks/useCockpitKennzahlen';

// Fortschritt in vier getrennten Balken — keine gemischte Gesamtzahl.
// Aufgaben und Zeitbudget stehen bewusst nebeneinander, damit ein Auseinanderlaufen sichtbar wird.

const std = (min) => Math.round((min || 0) / 60);
const h1 = (min) => (Math.round(((min || 0) / 60) * 10) / 10).toLocaleString('de-AT', { maximumFractionDigits: 1 });

// text: statt Prozent eine Stundenzahl zeigen (Projekte ohne Budgetstunden) — dann ohne Balken
function Balken({ label, value, subtitle, colorClass, muted, text }) {
  return (
    <div className="bg-card rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">{label}</p>
        <span className={`text-sm font-bold ${muted ? 'text-muted-foreground' : colorClass.text}`}>
          {text ?? `${Math.round(value)}%`}
        </span>
      </div>
      {text == null && (
        <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${muted ? 'bg-muted-foreground/40' : colorClass.bar}`}
            style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
          />
        </div>
      )}
      {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
    </div>
  );
}

export default function ProjectProgressBlock({ projectId, aworkProjectId, billingPct = 0, paymentPct = 0, showFinancialBars = true }) {
  // projectId = verknüpftes App-Projekt (nicht die Cockpit-ID)
  const { kennzahlen, quelle } = useCockpitKennzahlen({ appProjektId: projectId, aworkProjectId });
  const appDaten = quelle === 'app';
  // Herkunft der Stunden: aWork bis zur Umstellung, danach App
  const herkunft = appDaten && kennzahlen.gebucht_aus_awork_stunden > 0
    ? ` · davon ${h1(kennzahlen.gebucht_aus_awork_stunden * 60)} h aus aWork`
    : '';
  const veraltet = kennzahlen.daten_veraltet;

  const aufgabenPct = kennzahlen.erledigt_prozent;
  const budgetPct = kennzahlen.budget_verbraucht_prozent;

  const balken = [
    {
      label: 'Aufgaben erledigt',
      value: aufgabenPct,
      subtitle: `${kennzahlen.erledigt} von ${kennzahlen.gesamt} erledigt`,
      colorClass: { bar: 'bg-status-done', text: 'text-status-done-text' },
    },
  ];

  if (budgetPct !== null) {
    balken.push({
      label: 'Zeitbudget verbraucht',
      value: budgetPct,
      subtitle: `${std(kennzahlen.gebuchte_minuten)} von ${std(kennzahlen.geplante_minuten)} Stunden${herkunft}`,
      colorClass: { bar: 'bg-status-attention', text: 'text-status-attention' },
    });
  } else if (appDaten) {
    // Ohne Budgetstunden (Retainer, Regie, Sprint ohne Sollstunden): gebuchte Zeit als Zahl
    balken.push({
      label: 'Gebuchte Zeit',
      value: 0,
      text: `${h1(kennzahlen.gebuchte_minuten)} h`,
      subtitle: `gesamt${herkunft} · kein Zeitbudget hinterlegt`,
      colorClass: { bar: 'bg-status-attention', text: 'text-foreground' },
    });
  }

  if (showFinancialBars) {
    balken.push(
      { label: 'Abrechnungsfortschritt', value: billingPct, subtitle: null, colorClass: { bar: 'bg-primary', text: 'text-primary' } },
      { label: 'Zahlungsfortschritt', value: paymentPct, subtitle: null, colorClass: { bar: 'bg-status-neutral', text: 'text-status-neutral' } },
    );
  }

  const laeuftAuseinander = budgetPct !== null && budgetPct - aufgabenPct > 20;

  const standLabel = kennzahlen.zuletzt_synchronisiert
    ? new Date(kennzahlen.zuletzt_synchronisiert).toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit' })
    : null;

  return (
    <div className="space-y-2">
      {veraltet && (
        <p className="text-xs text-muted-foreground">
          Stand vom {standLabel || '—'}, nicht aktuell
        </p>
      )}
      <div className={`grid gap-3 ${balken.length === 4 ? 'grid-cols-2 lg:grid-cols-4' : balken.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {balken.map(b => <Balken key={b.label} {...b} muted={veraltet} />)}
      </div>
      {laeuftAuseinander && (
        <p className="text-xs text-status-critical">
          Es wird schneller Budget verbraucht als Arbeit fertig — {budgetPct} % der Zeit verbraucht,
          {' '}{aufgabenPct} % der Aufgaben erledigt.
        </p>
      )}
    </div>
  );
}