// Fire 5 perf probe — attribute the `duckbrain query` cost.
// Read-only. Replicates the product's own view DDL (src/duckdb/query-surface.ts:418-430)
// to compare (a) raw read_json parse vs (b) full windowed memories view.
const path = require("path");
const fs = require("fs");
const { Database } = require("/home/kara/duckbrain/node_modules/duckdb");

const READ_JSON_COLUMNS =
  "columns={id:'VARCHAR', key:'VARCHAR', domain:'VARCHAR', timestamp:'VARCHAR', valid_from:'VARCHAR', valid_until:'VARCHAR', author:'VARCHAR', action:'VARCHAR', embedding_text:'VARCHAR', attributes:'VARCHAR'}";

function collect(namespacePath) {
  const files = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if ([".git", ".embeddings", ".search", ".keys"].includes(ent.name)) continue;
        walk(full);
      } else if (ent.name.endsWith(".jsonl")) files.push(full.replace(/\\/g, "/"));
    }
  };
  walk(namespacePath);
  return files;
}

const exec = (db, sql) =>
  new Promise((res, rej) => db.exec(sql, (e) => (e ? rej(e) : res())));
const all = (db, sql) =>
  new Promise((res, rej) => db.all(sql, (e, r) => (e ? rej(e) : res(r))));

async function measure(ns) {
  const dir = `/home/kara/duckbrain/namespaces/${ns}`;
  const t0 = process.hrtime.bigint();
  const files = collect(dir);
  const walkMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const bytes = files.reduce((s, f) => s + fs.statSync(f).size, 0);
  const fileList = files.map((f) => `'${f}'`).join(", ");
  const raw = `read_json([${fileList}], format='newline_delimited', ignore_errors=true, ${READ_JSON_COLUMNS})`;

  const out = { ns, files: files.length, bytes, walkMs: +walkMs.toFixed(1) };

  for (const round of [1, 2]) {
    // (a) parse only — no window
    let db = new Database(":memory:");
    let t = process.hrtime.bigint();
    const a = await all(db, `SELECT count(*) AS n FROM ${raw}`);
    out[`rawCount_r${round}_s`] = +(Number(process.hrtime.bigint() - t) / 1e9).toFixed(2);
    out[`rawCount_r${round}_n`] = Number(a[0].n);
    db.close();

    // (b) the product's view: parse + whole-corpus ROW_NUMBER dedup window
    db = new Database(":memory:");
    t = process.hrtime.bigint();
    await exec(
      db,
      `CREATE TEMP VIEW memories AS
SELECT id, key, domain, timestamp, author, action, embedding_text, attributes
FROM (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY id ORDER BY try_cast(timestamp AS TIMESTAMP) DESC NULLS LAST) AS __rn
  FROM ${raw}
) sub
WHERE __rn = 1
  AND action != 'tombstone'
  AND (valid_until IS NULL OR try_cast(valid_until AS TIMESTAMP) >= now())
  AND (valid_from IS NULL OR try_cast(valid_from AS TIMESTAMP) <= now())`,
    );
    const b = await all(db, "SELECT count(*) AS n FROM memories");
    out[`viewCount_r${round}_s`] = +(Number(process.hrtime.bigint() - t) / 1e9).toFixed(2);
    out[`viewCount_r${round}_n`] = Number(b[0].n);
    db.close();
  }
  out.rssMb = +(process.memoryUsage.rss() / 1048576).toFixed(0);
  return out;
}

(async () => {
  for (const ns of process.argv.slice(2)) {
    try {
      console.log(JSON.stringify(await measure(ns)));
    } catch (e) {
      console.log(JSON.stringify({ ns, error: String(e).slice(0, 300) }));
    }
  }
})();
