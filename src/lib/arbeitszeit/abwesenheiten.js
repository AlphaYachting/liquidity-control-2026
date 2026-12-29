import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { queryClientInstance } from '@/lib/query-client';

// Urlaub, Zeitausgleich, Krank, Freistellung, Arzttermin — Zugriff über die Funktion abwesenheit.
// Gerechnet und geprüft wird immer am Server; hier nur Anzeige und Aufruf.
export const ABWESENHEIT_KEY = ['abwesenheitStand'];

export const ART = {
  urlaub: { text: 'Urlaub', farbe: 'hsl(var(--status-done-text))' },
  zeitausgleich: { text: 'Zeitausgleich', farbe: 'hsl(var(--status-info))' },
  arzt: { text: 'Arzttermin', farbe: 'hsl(var(--status-neutral))' },
  krank: { text: 'Krankenstand', farbe: 'hsl(var(--status-critical))' },
  freistellung: { text: 'Freistellung', farbe: 'hsl(var(--status-attention))' },
};
export const STATUS_TEXT = { offen: 'wartet auf Freigabe', genehmigt: 'freigegeben', abgelehnt: 'abgelehnt', gemeldet: 'eingetragen', zurueckgezogen: 'zurückgezogen', entwurf: 'zu klären' };

export const vorgangsnummer = () => { try { return crypto.randomUUID(); } catch { return `${Date.now()}-${Math.random().toString(36).slice(2)}`; } };
const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const tagText = (t) => (t ? `${WT[new Date(`${t}T12:00:00Z`).getUTCDay()]} ${t.slice(8, 10)}.${t.slice(5, 7)}.` : '');
export const zeitraumText = (a) => {
  if (a.art === 'arzt') return `${tagText(a.von)} ${a.ab_uhr}${a.bis_uhr ? ` bis ${a.bis_uhr}` : ''}`;
  if (!a.bis) return `ab ${tagText(a.von)}${a.ab_uhr ? ` ${a.ab_uhr}` : ''}, bis zum nächsten Kommen`;
  if (a.bis < a.von) return tagText(a.von);
  return a.bis === a.von ? tagText(a.von) : `${tagText(a.von)} bis ${tagText(a.bis)}`;
};

export function useAbwesenheitStand(aktiv = true) {
  return useQuery({
    queryKey: ABWESENHEIT_KEY,
    enabled: aktiv,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const res = await base44.functions.invoke('abwesenheit', { aktion: 'stand' });
      if (res?.data?.fehler) throw new Error(res.data.fehler);
      return res?.data;
    },
  });
}

// Aufruf mit verständlicher Meldung. Ergebnis: { fehler } oder die Antwort des Servers.
export async function rufe(funktion, daten) {
  try {
    const res = await base44.functions.invoke(funktion, daten);
    return res?.data || {};
  } catch (e) {
    return e?.response?.data?.fehler ? e.response.data : { fehler: 'Keine Verbindung — bitte noch einmal versuchen (es entsteht nichts doppelt).' };
  }
}

export function allesNeuLaden() {
  [ABWESENHEIT_KEY, ['anwesenheit'], ['anwesenheitWoche'], ['zeitFreigaben'], ['abwesenheiten'], ['vertretungen'], ['zeitEigeneFocusDays'], ['offeneTage'], ['zeitenSeite'], ['laufendeZeitbuchung'], ['mitarbeiterdaten']]
    .forEach((queryKey) => queryClientInstance.invalidateQueries({ queryKey }));
}

// Bestätigung privat hochladen und anhängen (nur über einen kurz gültigen Link zu öffnen)
export async function bestaetigungHochladen({ ziel, id, datei }) {
  if (datei.size > 10 * 1024 * 1024) return { fehler: 'Die Datei ist größer als 10 MB' };
  try {
    const { file_uri } = await base44.integrations.Core.UploadPrivateFile({ file: datei });
    return await rufe('abwesenheit', { aktion: 'nachweis', ziel, id, uri: file_uri, name: datei.name });
  } catch {
    return { fehler: 'Hochladen fehlgeschlagen — bitte noch einmal versuchen' };
  }
}
export async function bestaetigungOeffnen(uri) {
  const fenster = window.open('', '_blank');
  try {
    const { signed_url } = await base44.integrations.Core.CreateFileSignedUrl({ file_uri: uri, expires_in: 300 });
    if (fenster) fenster.location = signed_url; else window.location.assign(signed_url);
  } catch {
    fenster?.close();
  }
}
