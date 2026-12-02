import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { applyT430 } from "../src/t430Fix";
import { T430_UNITS } from "../src/t430Data";
import { readFileSync } from "node:fs";

const schema = `CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT);
  CREATE TABLE cur (id TEXT PRIMARY KEY, subject TEXT, yr TEXT, term TEXT, title TEXT, sc TEXT DEFAULT '[]', sc_ar TEXT DEFAULT '[]', ar_review INTEGER DEFAULT 0, updated INTEGER, by_name TEXT);
  CREATE TABLE trk_ov (student TEXT, unit TEXT, i INTEGER, val TEXT, by_name TEXT, at INTEGER, PRIMARY KEY (student, unit, i));`;
const sqlOf = (db: DatabaseSync) => ({ exec: (q: string, ...a: unknown[]) => { const st = db.prepare(q); const rows = (/^\s*SELECT/i.test(q) ? st.all(...(a as never[])) : (st.run(...(a as never[])), [])) as Record<string, unknown>[]; return { toArray: () => rows }; } });

test("t430 data: eight units, three Surah-format SC each, no SC starts with 'I can'", () => {
  assert.equal(T430_UNITS.length, 8);
  assert.equal(new Set(T430_UNITS.map((u) => u.id)).size, 8);
  for (const u of T430_UNITS) {
    assert.equal(u.sc.length, 3);
    assert.match(u.sc[0], /^Recite /); assert.match(u.sc[1], /^Explain /); assert.match(u.sc[2], /^Apply /);
    for (const s of u.sc) assert.ok(!/^I can/i.test(s));
  }
});

test("t430 replaces only the SC of Term 2 Islamic B units, keeps marks, backs up first and runs once", () => {
  const db = new DatabaseSync(":memory:"); db.exec(schema);
  for (const u of T430_UNITS) db.prepare(`INSERT INTO cur (id, subject, yr, term, title, sc, sc_ar) VALUES (?, 'Islamic B', ?, 'Term 2', ?, '["old a","old b"]', '["قديم"]')`).run(u.id, u.yr, u.lesson);
  // one unit with the wrong term must be left alone
  const bad = T430_UNITS[1].id; db.prepare(`UPDATE cur SET term='Term 1' WHERE id=?`).run(bad);
  db.prepare(`INSERT INTO trk_ov VALUES ('s1', ?, 0, '2', 'Teacher', 1)`).run(T430_UNITS[0].id);
  const r = applyT430(sqlOf(db), 5)!;
  assert.equal(r.changed, 7); assert.deepEqual(r.skipped, [bad]); assert.equal(r.overrides, 1);
  const sc = (id: string) => JSON.parse(String((db.prepare(`SELECT sc FROM cur WHERE id=?`).get(id) as { sc: string }).sc));
  assert.deepEqual(sc(T430_UNITS[0].id), T430_UNITS[0].sc);
  assert.deepEqual(sc(bad), ["old a", "old b"]);
  assert.equal(String((db.prepare(`SELECT sc_ar FROM cur WHERE id=?`).get(T430_UNITS[0].id) as { sc_ar: string }).sc_ar), "[]");
  assert.equal((db.prepare(`SELECT COUNT(*) c FROM trk_ov`).get() as { c: number }).c, 1); // mark untouched
  const log = JSON.parse(String((db.prepare(`SELECT v FROM settings WHERE k='mig:t430:log'`).get() as { v: string }).v));
  assert.equal(log.units_before.length, 8); assert.equal(log.trk_ov_before.length, 1);
  assert.equal(applyT430(sqlOf(db), 6), null); // once
});

test("t430 units match the lesson units in the hidden Term 2 assessments (public/content/quizzes.json)", () => {
  const quizzes = JSON.parse(readFileSync(new URL("../../../public/content/quizzes.json", import.meta.url), "utf8")).quizzes as { id: string; topic?: string; visible: boolean; active: boolean; published: boolean; topicInfo?: { term: string }; questions: { sc?: string }[] }[];
  const t2 = quizzes.filter((q) => q.topicInfo?.term === "Term 2");
  assert.equal(t2.length, 8);
  for (const q of t2) {
    assert.equal(q.visible, false); assert.equal(q.active, false); assert.equal(q.published, false); // hidden until approved
    assert.equal(q.questions.length, 10);
    assert.ok(T430_UNITS.some((u) => u.id === q.topic));
    const per = [0, 0, 0];
    for (const x of q.questions) { const m = /^(.+)#(\d)$/.exec(String(x.sc)); assert.ok(m && m[1] === q.topic); per[Number(m[2])]++; }
    assert.ok(per.every((n) => n >= 3), `${q.id} SC spread ${per}`);
  }
});
