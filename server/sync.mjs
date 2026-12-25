const answer = (value, status = 200) => Response.json(value, {
  status,
  headers: { "cache-control": "private, no-store", "referrer-policy": "no-referrer" }
});
const valid = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const encrypted = (s) => typeof s === "string" && /^[a-zA-Z0-9+/]+={0,2}$/.test(s) && s.length >= 40;
async function digest(key) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, "0")).join("");
}
async function exchange(req, db) {
  const fail = (status = 400) => answer({ error: true }, status);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") return fail(403);
  if (Number(req.headers.get("content-length")) > 145e4) return fail(413);
  const data = await req.json().catch(() => null);
  if (!data || !valid(data.key)) return fail();
  const { key, action, owner, rev, cipher, peer, state } = data;
  const id = await digest(key);
  const now = Date.now();
  if (action === "leave") {
    if (typeof peer !== "string" || !/^[0-9]{1,10}$/.test(peer)) return fail();
    await db.prepare("DELETE FROM peers WHERE sheet=? AND peer=?").bind(id, peer).run();
    return answer({ left: true });
  }
  if (action === "remove") {
    if (!valid(owner)) return fail();
    const result = await db.prepare("DELETE FROM sheets WHERE id=? AND owner=?").bind(id, await digest(owner)).run();
    return result.meta.changes ? answer({ removed: true }) : fail(403);
  }
  if (cipher != null && (!encrypted(cipher) || cipher.length > 14e5)) return fail(413);
  if (action === "create") {
    if (!cipher || !valid(owner)) return fail();
    const result = await db.prepare("INSERT OR IGNORE INTO sheets(id,rev,cipher,owner,modified) VALUES(?,1,?,?,?)").bind(id, cipher, await digest(owner), now).run();
    return result.meta.changes ? answer({ rev: 1 }) : fail(409);
  }
  if (action !== "sync" || !Number.isSafeInteger(rev) || rev < 0 || typeof peer !== "string" || !/^[0-9]{1,10}$/.test(peer)) return fail();
  if (state != null && (!encrypted(state) || state.length > 3072)) return fail();
  const jobs = [];
  if (cipher) jobs.push(db.prepare("UPDATE sheets SET rev=rev+1,cipher=?,modified=? WHERE id=? AND rev=?").bind(cipher, now, id, rev));
  if (state) {
    jobs.push(db.prepare("DELETE FROM peers WHERE sheet=? AND seen<?").bind(id, now - 3e4));
    jobs.push(db.prepare("INSERT OR REPLACE INTO peers(sheet,peer,state,seen) SELECT id,?,?,? FROM sheets WHERE id=?").bind(peer, state, now, id));
  }
  jobs.push(db.prepare("SELECT rev, CASE WHEN rev<>? THEN cipher ELSE NULL END AS cipher FROM sheets WHERE id=?").bind(rev, id));
  jobs.push(db.prepare("SELECT peer,state FROM peers WHERE sheet=? AND peer<>? AND seen>? ORDER BY seen DESC LIMIT 40").bind(id, peer, now - 24e3));
  const results = await db.batch(jobs);
  const current = results[results.length - 2].results[0];
  if (!current) return fail(404);
  const accepted = Boolean(cipher && results[0].meta.changes === 1);
  return answer({ accepted, rev: current.rev, cipher: accepted ? null : current.cipher, peers: results[results.length - 1].results });
}
export {
  exchange
};
