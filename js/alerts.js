// Amtliche Warnungen des DWD über Bright Sky.

export const alertsUrl = ({ lat, lon }) => `https://api.brightsky.dev/alerts?${new URLSearchParams({ lat, lon })}`;

/** So lange gilt eine erfolgreiche Abfrage als aktuell genug für "keine Warnungen". */
export const ALERTS_FRESH = 30 * 60;

const LEVELS = {
  minor: { level: 1, name: 'Wetterwarnung', health: 'gering' },
  moderate: { level: 2, name: 'Markantes Wetter', health: 'mäßig' },
  severe: { level: 3, name: 'Unwetter', health: 'schwer' },
  extreme: { level: 4, name: 'Extremes Unwetter', health: 'extrem' },
};

const seconds = (iso) => {
  const ms = Date.parse(iso ?? '');
  return Number.isNaN(ms) ? null : ms / 1000;
};

/** Wirft bei jeder unerwarteten Antwort: Sie darf nie wie "keine Warnungen" aussehen. */
export function parseAlerts(json) {
  if (!Array.isArray(json?.alerts)) throw new Error('Unerwartete Antwort des Warndienstes');
  const list = json.alerts
    .filter((a) => a.status !== 'test' && a.response_type !== 'allclear')
    .map((a) => {
      const known = LEVELS[a.severity];
      const health = a.category === 'health';
      let label = 'Warnung, Stufe unbekannt';
      if (known) label = health ? `Gesundheitswarnung (${known.health})` : `Stufe ${known.level} von 4 · ${known.name}`;
      if (a.urgency === 'future') label = `Vorabinformation · ${label}`;
      return {
        id: String(a.alert_id ?? a.id), level: known?.level ?? 0, label,
        title: a.headline_de || a.event_de || 'Amtliche Warnung',
        start: seconds(a.onset) ?? seconds(a.effective), end: seconds(a.expires),
        description: a.description_de || a.description_en || '', instruction: a.instruction_de || '',
      };
    })
    .sort((a, b) => b.level - a.level || (a.start ?? 0) - (b.start ?? 0));
  return { list, cell: json.location?.name || null };
}

export const activeAlerts = (list, now) => list.filter((a) => a.end === null || a.end > now);

/**
 * Entscheidet, was über Warnungen gesagt werden darf.
 * entry: { data, at, error, loading }. "none" gibt es nur nach frischer, erfolgreicher Abfrage.
 */
export function alertState(entry, now) {
  const list = entry?.data ? activeAlerts(entry.data.list, now) : [];
  const base = { list, at: entry?.at ?? null, cell: entry?.data?.cell ?? null };
  if (entry?.error?.kind === 'uncovered') return { ...base, list: [], kind: 'uncovered' };
  if (entry?.error) return { ...base, kind: 'failed' };
  if (!entry?.data || now - entry.at > ALERTS_FRESH) return { ...base, kind: 'checking' };
  return { ...base, kind: list.length ? 'active' : 'none' };
}
