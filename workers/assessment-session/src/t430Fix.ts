/**
 * t430 one-time (Islamic B Term 2 Surah lessons): give the eight Term 2 Surah units the Surah-format SC (SC1 recite,
 * SC2 explain the lesson, SC3 apply it) that the lessons and the hidden assessments use.
 *  - Backup first (settings "mig:t430:log", never overwritten): every affected unit row and every override on those units.
 *  - Only a unit that still exists, is Islamic B, has the same year and is Term 2 is changed; anything else is skipped and logged.
 *  - Only the SC list changes (title, week, status, lessons, quiz link, standards stay). The old Arabic SC no longer match, so
 *    they are cleared and the unit is flagged for Arabic review (the old Arabic SC are in the backup).
 *  - No teacher mark (trk_ov) is deleted or moved. Marks already on these units stay at their SC number; the ones that exist are
 *    listed in settings "mig:t430:result" (overrides_on_changed) so they can be checked against the new wording.
 * Runs once (settings "mig:t430").
 */
import { T430_UNITS } from "./t430Data";
type Sql = { exec: (q: string, ...a: unknown[]) => { toArray: () => Record<string, unknown>[] } };
export const T430_BY = "Term 2 Surah SC (t430)";
export function applyT430(sql: Sql, now = Date.now()) {
  const done = sql.exec(`SELECT v FROM settings WHERE k='mig:t430'`).toArray()[0];
  if (done && String(done.v) === "1") return null;
  sql.exec(`CREATE TABLE IF NOT EXISTS trk_ov (student TEXT, unit TEXT, i INTEGER, val TEXT, by_name TEXT, at INTEGER, PRIMARY KEY (student, unit, i))`);
  const ids = T430_UNITS.map((u) => u.id), qs = ids.map(() => "?").join(",");
  sql.exec(`INSERT INTO settings (k, v) VALUES ('mig:t430:log', ?) ON CONFLICT(k) DO NOTHING`, JSON.stringify({
    at: now,
    units_before: sql.exec(`SELECT * FROM cur WHERE id IN (${qs})`, ...ids).toArray(),
    trk_ov_before: sql.exec(`SELECT * FROM trk_ov WHERE unit IN (${qs})`, ...ids).toArray(),
  }));
  const changed: string[] = [], skipped: string[] = [];
  for (const u of T430_UNITS) {
    const r = sql.exec(`SELECT subject, yr, term FROM cur WHERE id=?`, u.id).toArray()[0];
    if (!r || String(r.subject) !== "Islamic B" || String(r.yr) !== u.yr || String(r.term) !== "Term 2") { skipped.push(u.id); continue; }
    sql.exec(`UPDATE cur SET sc=?, sc_ar='[]', ar_review=1, updated=?, by_name=? WHERE id=?`, JSON.stringify(u.sc), now, T430_BY, u.id);
    changed.push(u.id);
  }
  const cq = changed.map(() => "?").join(",");
  const overrides = changed.length ? sql.exec(`SELECT * FROM trk_ov WHERE unit IN (${cq})`, ...changed).toArray() : [];
  sql.exec(`INSERT INTO settings (k, v) VALUES ('mig:t430:result', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`, JSON.stringify({ at: now, changed, skipped, overrides_on_changed: overrides }));
  sql.exec(`INSERT INTO settings (k, v) VALUES ('mig:t430', '1') ON CONFLICT(k) DO UPDATE SET v='1'`);
  return { changed: changed.length, skipped, overrides: overrides.length };
}
