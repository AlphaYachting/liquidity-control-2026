// SCHRITT 10 — Morgens eine Erinnerung an jede Person mit offenen Tagen.
// Keine Meldung an Vorgesetzte: die Buchungssperre wirkt bereits.
// Seit 28.12.2026 nur noch bei echtem Bedarf (vorher 120 Mails in vier Wochen, auch am 25.12.):
// Arbeitstage je Person, Feiertage, Abwesenheiten und Zeitpflicht stehen in shared/arbeitsregel.js.
import { tageFuerErinnerung } from '../../shared/arbeitsregel.js';

const APP_URL = 'https://riflow.base44.app';

const RUECKBLICK = 14;
// Erst ab diesem Tag wird ein Tagesabschluss eingefordert. Tage davor gelten
// nie als offen — sie sind weder nachzutragen noch abzuschließen.
const PFLICHT_AB = '2026-10-05';

const dauerText = (min) => {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${r} min` : `${h} h`;
};

const fmt = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

export async function schritt10(ctx) {
  const sr = ctx.base44.asServiceRole.entities;
  const [members, abschluesse, eintraege, focusDays, settingRows] = await Promise.all([
    sr.TeamMember.filter({ active: true }, 'name', 200),
    sr.Tagesabschluss.list('-tag', 3000),
    sr.TimeEntry.list('-entry_date', 5000),
    sr.FocusDay.list('-day', 2000),
    sr.Setting.filter({ key: 'zeit_pflicht_ab' }, 'key', 1).catch(() => []),
  ]);

  const settingWert = String(settingRows[0]?.value || '').slice(0, 10);
  const pflichtAb = /^\d{4}-\d{2}-\d{2}$/.test(settingWert) ? settingWert : PFLICHT_AB;

  let n = 0;

  for (const member of members) {
    const eigene = eintraege.filter((e) => e.person_email === member.email);
    const offen = tageFuerErinnerung({
      heute: ctx.today,
      mitglied: member,
      eintraege: eigene,
      abschluesse: abschluesse.filter((a) => a.person_email === member.email),
      abwesenheiten: focusDays.filter((f) => f.person_email === member.email),
      pflichtAb,
      rueckblick: RUECKBLICK,
    })
      .map((t) => ({
        tag: t,
        gebucht: eigene
          .filter((e) => e.entry_date === t)
          .reduce((s, e) => s + (Number(e.duration_minutes) || 0), 0),
      }));

    if (!offen.length) continue;

    const zeilen = offen
      .map((o) => `• ${fmt(o.tag)} — ${o.gebucht > 0 ? `${dauerText(o.gebucht)} erfasst, noch nicht abgeschlossen` : 'nichts erfasst'}`)
      .join('\n');

    await ctx.base44.asServiceRole.integrations.Core.SendEmail({
      to: member.email,
      from_name: 'Rittler & Co.',
      subject: `${offen.length} offene${offen.length === 1 ? 'r' : ''} Arbeitstag${offen.length === 1 ? '' : 'e'}`,
      body: `Hallo ${member.name},\n\nfolgende Tage sind noch nicht abgeschlossen:\n\n${zeilen}\n\nSolange ein Tag offen ist, wird keine neue Zeit gebucht — der Timer läuft aber weiter.\n\nZeiten öffnen: ${ctx.appUrl || APP_URL}/zeiten`,
    }).catch((e) => ctx.errors.push(`Erinnerung offene Tage an ${member.email} fehlgeschlagen: ${e.message}`));
    n += 1;
  }

  return { processed: n, detail: `${members.length} Personen, ${RUECKBLICK} Tage geprüft` };
}
