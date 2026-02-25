import { useState, useEffect, useRef, useCallback } from "react";
import { db } from "./firebase";
import { doc, getDoc, setDoc } from "firebase/firestore";

const MONTH_NAMES  = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const SHORT_MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAY_LABELS   = ["Su","Mo","Tu","We","Th","Fr","Sa"];

function toKey(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
function todayParts() {
  const t = new Date();
  return { y: t.getFullYear(), m: t.getMonth(), d: t.getDate() };
}
function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }
function weekdayOf(y, m)   { return new Date(y, m, 1).getDay(); }

function monthStats(data, players, monthPrefix, benRules) {
  const days = [...new Set(
    Object.keys(data)
      .filter(k => k.includes(`||${monthPrefix}`))
      .map(k => k.split("||")[1])
  )];
  return players.map(name => {
    let drinks = 0, wins = 0, pts = 0;
    days.forEach(day => {
      const v = data[`${name}||${day}`];
      if (v != null) {
        drinks += v;
        if (v === 0)                  { wins++; pts += 1; }
        else if (benRules && v === 1) { pts += 0.5; }
      }
    });
    return { name, drinks, wins, pts };
  });
}

// Compress image to a small square base64 jpeg
function compressImage(file, size = 120) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width  = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      // crop to square from center
      const min = Math.min(img.width, img.height);
      const sx  = (img.width  - min) / 2;
      const sy  = (img.height - min) / 2;
      ctx.drawImage(img, sx, sy, min, min, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = reject;
    img.src = url;
  });
}

async function fbGet(docId) {
  const snap = await getDoc(doc(db, "clean-living", docId));
  return snap.exists() ? snap.data().value : null;
}
async function fbSet(docId, value) {
  await setDoc(doc(db, "clean-living", docId), { value });
}

const TODAY = todayParts();

// Avatar component — shows photo or initials fallback
function Avatar({ name, photo, size = 36 }) {
  const initials = name ? name.slice(0, 2).toUpperCase() : "?";
  return (
    <div style={{
      width: size, height: size, borderRadius: "50%", flexShrink: 0,
      overflow: "hidden", background: "#1e293b", border: "2px solid #334155",
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: size * 0.35, fontWeight: "bold", color: "#94a3b8"
    }}>
      {photo
        ? <img src={photo} alt={name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        : initials}
    </div>
  );
}

export default function App() {
  const [phase,      setPhase]      = useState("loading");
  const [data,       setData]       = useState({});
  const [players,    setPlayers]    = useState([]);
  const [photos,     setPhotos]     = useState({}); // { playerName: base64string }
  const [setupNames, setSetupNames] = useState(["","","","",""]);

  const [view,       setView]       = useState("log");
  const [calY,       setCalY]       = useState(TODAY.y);
  const [calM,       setCalM]       = useState(TODAY.m);
  const [selDay,     setSelDay]     = useState(TODAY.d);

  const [boardMonth, setBoardMonth] = useState(
    `${TODAY.y}-${String(TODAY.m + 1).padStart(2, "0")}`
  );
  const [benRules,   setBenRules]   = useState(false);
  const [saveMsg,    setSaveMsg]    = useState("");
  const [newName,    setNewName]    = useState("");
  const [editIdx,    setEditIdx]    = useState(null);
  const [editName,   setEditName]   = useState("");
  const [uploading,  setUploading]  = useState(null); // player name currently uploading

  const dataRef    = useRef(data);
  const playersRef = useRef(players);
  const photosRef  = useRef(photos);
  useEffect(() => { dataRef.current    = data;    }, [data]);
  useEffect(() => { playersRef.current = players; }, [players]);
  useEffect(() => { photosRef.current  = photos;  }, [photos]);

  const saveTimer = useRef(null);

  // ── load ─────────────────────────────────────────────────────────────────

  useEffect(() => {
    fbGet("players")
      .then(p => {
        return Promise.all([
          fbGet("drinks"),
          fbGet("photos")
        ]).then(([d, ph]) => {
          if (p && p.length > 0) {
            setPlayers(p);
            setData(d || {});
            setPhotos(ph || {});
            setPhase("ready");
          } else {
            setPhase("setup");
          }
        });
      })
      .catch(err => {
        console.error("Firebase load error:", err);
        setPhase("setup");
      });
  }, []);

  // ── persist ───────────────────────────────────────────────────────────────

  const persist = useCallback((nextData, nextPlayers, nextPhotos) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const d  = nextData    ?? dataRef.current;
      const p  = nextPlayers ?? playersRef.current;
      const ph = nextPhotos  ?? photosRef.current;
      try {
        await fbSet("drinks",  d);
        await fbSet("players", p);
        await fbSet("photos",  ph);
        setSaveMsg("saved");
        setTimeout(() => setSaveMsg(""), 2000);
      } catch(e) {
        console.error("save error:", e);
        setSaveMsg("error");
      }
    }, 400);
  }, []);

  // ── photo upload ──────────────────────────────────────────────────────────

  async function handlePhotoUpload(playerName, file) {
    if (!file) return;
    setUploading(playerName);
    try {
      const compressed = await compressImage(file, 120);
      const np = { ...photosRef.current, [playerName]: compressed };
      setPhotos(np);
      persist(null, null, np);
    } catch(e) {
      console.error("photo error:", e);
    }
    setUploading(null);
  }

  function removePhoto(playerName) {
    const np = { ...photosRef.current };
    delete np[playerName];
    setPhotos(np);
    persist(null, null, np);
  }

  // ── drink mutations ───────────────────────────────────────────────────────

  function setDrinks(player, key, rawVal) {
    const v  = Math.max(0, parseInt(rawVal) || 0);
    const nd = { ...dataRef.current, [`${player}||${key}`]: v };
    setData(nd);
    persist(nd, null, null);
  }

  function getDrinks(player, key) {
    const v = data[`${player}||${key}`];
    return v === undefined ? null : v;
  }

  // ── setup ─────────────────────────────────────────────────────────────────

  async function completeSetup() {
    const valid = setupNames.map(n => n.trim()).filter(Boolean);
    if (!valid.length) return;
    try {
      await fbSet("players", valid);
      await fbSet("drinks", {});
      await fbSet("photos", {});
    } catch(e) { console.error("setup error:", e); }
    setPlayers(valid);
    setData({});
    setPhotos({});
    setPhase("ready");
  }

  // ── roster mutations ──────────────────────────────────────────────────────

  function addPlayer() {
    const name = newName.trim();
    if (!name || playersRef.current.includes(name)) return;
    const np = [...playersRef.current, name];
    setPlayers(np);
    setNewName("");
    persist(null, np, null);
  }

  function deletePlayer(idx) {
    const name = playersRef.current[idx];
    const np   = playersRef.current.filter((_, i) => i !== idx);
    const nph  = { ...photosRef.current };
    delete nph[name];
    setPlayers(np);
    setPhotos(nph);
    persist(null, np, nph);
  }

  function saveEdit(idx) {
    const name = editName.trim();
    if (!name) return;
    const old = playersRef.current[idx];
    const nd  = {};
    Object.entries(dataRef.current).forEach(([k, v]) => {
      nd[k.startsWith(`${old}||`) ? `${name}||${k.slice(old.length + 2)}` : k] = v;
    });
    const nph = { ...photosRef.current };
    if (nph[old]) { nph[name] = nph[old]; delete nph[old]; }
    const np  = [...playersRef.current];
    np[idx]   = name;
    setPlayers(np);
    setData(nd);
    setPhotos(nph);
    setEditIdx(null);
    persist(nd, np, nph);
  }

  // ── calendar ──────────────────────────────────────────────────────────────

  function prevMonth() {
    if (calM === 0) { setCalY(y => y - 1); setCalM(11); } else setCalM(m => m - 1);
    setSelDay(1);
  }
  function nextMonth() {
    if (calM === 11) { setCalY(y => y + 1); setCalM(0); } else setCalM(m => m + 1);
    setSelDay(1);
  }

  function dayDotColor(y, m, d) {
    const key  = toKey(y, m, d);
    const vals = players.map(p => data[`${p}||${key}`]).filter(v => v != null);
    if (!vals.length) return null;
    const sum = vals.reduce((a, b) => a + b, 0);
    return sum === 0 ? "#22c55e" : sum <= players.length * 2 ? "#f59e0b" : "#ef4444";
  }

  // ── derived ───────────────────────────────────────────────────────────────

  const todayKey  = toKey(TODAY.y, TODAY.m, TODAY.d);
  const selKey    = toKey(calY, calM, selDay);
  const blanks    = weekdayOf(calY, calM);
  const numDays   = daysInMonth(calY, calM);
  const stats     = monthStats(data, players, boardMonth, benRules);
  const byWins    = [...stats].sort((a, b) => b.pts - a.pts    || a.drinks - b.drinks);
  const byDrinks  = [...stats].sort((a, b) => a.drinks - b.drinks || b.pts - a.pts);
  const monthOpts = Array.from({ length: 12 }, (_, i) => {
    const d   = new Date(TODAY.y, TODAY.m - i, 1);
    const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    return { val, label: `${SHORT_MONTHS[d.getMonth()]} ${d.getFullYear()}` };
  });

  // ── render guards ─────────────────────────────────────────────────────────

  if (phase === "loading") return (
    <div style={css.splash}>
      <div style={{ fontSize: 44 }}>🤖</div>
      <div style={css.splashTitle}>Clean Living</div>
      <div style={css.splashSub}>loading…</div>
    </div>
  );

  if (phase === "setup") return (
    <div style={css.setupWrap}>
      <div style={css.setupCard}>
        <div style={{ fontSize: 36, textAlign: "center", marginBottom: 8 }}>🤖</div>
        <div style={css.setupTitle}>Clean Living</div>
        <div style={css.setupSub}>Enter your crew's names to get started. Add photos anytime in the Roster tab.</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 }}>
          {setupNames.map((n, i) => (
            <input key={i} value={n} style={css.input}
              placeholder={`Player ${i + 1}${i < 2 ? " (required)" : " (optional)"}`}
              onChange={e => { const d = [...setupNames]; d[i] = e.target.value; setSetupNames(d); }}
              onKeyDown={e => e.key === "Enter" && completeSetup()} />
          ))}
        </div>
        <button style={{ ...css.btn, width: "100%", opacity: setupNames.some(n => n.trim()) ? 1 : 0.4 }}
          onClick={completeSetup}>Start Tracking →</button>
      </div>
    </div>
  );

  // ── main app ──────────────────────────────────────────────────────────────

  return (
    <div style={css.app}>

      <div style={css.header}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div>
            <div style={css.brand}>🤖 Clean Living</div>
            <div style={css.brandSub}>drink less · live more</div>
          </div>
          {saveMsg && (
            <div style={{ ...css.chip, background: saveMsg === "saved" ? "#14532d" : "#7f1d1d", color: saveMsg === "saved" ? "#4ade80" : "#fca5a5" }}>
              {saveMsg === "saved" ? "✓ saved" : "⚠ error"}
            </div>
          )}
        </div>
        <div style={css.tabs}>
          {[["log","📅 Log"],["wins","🌟 Win Totals"],["drinks","📊 Drink Totals"],["roster","👥 Roster"]].map(([v, l]) => (
            <button key={v} style={{ ...css.tab, ...(view === v ? css.tabOn : {}) }} onClick={() => setView(v)}>{l}</button>
          ))}
        </div>
      </div>

      <div style={css.body}>

        {/* ── LOG ── */}
        {view === "log" && (
          <>
            <div style={css.calWrap}>
              <div style={css.calHeader}>
                <button style={css.calNav} onClick={prevMonth}>‹</button>
                <span style={css.calTitle}>{MONTH_NAMES[calM]} {calY}</span>
                <button style={css.calNav} onClick={nextMonth}>›</button>
              </div>
              <div style={css.calGrid}>
                {DAY_LABELS.map(d => <div key={d} style={css.dayLabel}>{d}</div>)}
                {Array.from({ length: blanks }).map((_, i) => <div key={`b${i}`} />)}
                {Array.from({ length: numDays }, (_, i) => i + 1).map(d => {
                  const key      = toKey(calY, calM, d);
                  const isSel    = d === selDay;
                  const isToday  = key === todayKey;
                  const isFuture = key > todayKey;
                  const dot      = dayDotColor(calY, calM, d);
                  return (
                    <button key={d} onClick={() => setSelDay(d)} style={{
                      ...css.calDay,
                      background: isSel ? "#166534" : "transparent",
                      border:     isToday ? "2px solid #4ade80" : isSel ? "2px solid #4ade80" : "2px solid transparent",
                      color:      isSel ? "#fff" : isFuture ? "#334155" : "#e2e8f0",
                      fontWeight: isToday || isSel ? "bold" : "normal",
                    }}>
                      <span>{d}</span>
                      {dot && <div style={{ width: 4, height: 4, borderRadius: "50%", background: dot, marginTop: 2 }} />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              {selKey === todayKey && <span style={css.todayBadge}>Today</span>}
              <span style={{ fontSize: 14, color: "#94a3b8", fontStyle: "italic" }}>
                {MONTH_NAMES[calM]} {selDay}, {calY}
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
              {players.map(name => {
                const val         = getDrinks(name, selKey);
                const borderColor = val === 0 ? "#22c55e" : val == null ? "#1e293b" : val <= 2 ? "#f59e0b" : "#ef4444";
                const boxBg       = val === 0 ? "#166534" : val == null ? "#1e293b" : val <= 2 ? "#92400e" : "#7f1d1d";
                return (
                  <div key={name} style={{ ...css.playerCard, borderLeft: `4px solid ${borderColor}` }}>
                    <Avatar name={name} photo={photos[name]} size={40} />
                    <div style={css.playerName}>{name}</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <button style={css.cBtn} onClick={() => setDrinks(name, selKey, (val || 0) - 1)}>−</button>
                      <div style={{ ...css.countBox, background: boxBg }}>{val == null ? "—" : val}</div>
                      <button style={css.cBtn} onClick={() => setDrinks(name, selKey, (val || 0) + 1)}>+</button>
                    </div>
                    {val === 0 && <span style={{ fontSize: 12, color: "#4ade80", width: "100%", paddingLeft: 48 }}>🎉 Nice win!</span>}
                    {val === 1 && <span style={{ fontSize: 12, color: "#a78bfa", width: "100%", paddingLeft: 48 }}>Ben would call it a win</span>}
                  </div>
                );
              })}
            </div>
            <div style={css.hint}>Tap any day on the calendar to log or edit it</div>
          </>
        )}

        {/* ── WIN TOTALS ── */}
        {view === "wins" && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <div style={css.boardTitle}>🌟 Win Totals</div>
              <select value={boardMonth} onChange={e => setBoardMonth(e.target.value)} style={css.sel}>
                {monthOpts.map(o => <option key={o.val} value={o.val}>{o.label}</option>)}
              </select>
            </div>
            <div style={css.toggle}>
              <button style={{ ...css.toggleBtn, ...(benRules ? {} : css.toggleOn) }} onClick={() => setBenRules(false)}>Real Rules</button>
              <button style={{ ...css.toggleBtn, ...(benRules ? css.toggleOn : {}) }} onClick={() => setBenRules(true)}>Ben Rules</button>
            </div>
            {benRules && <div style={{ fontSize: 12, color: "#a78bfa", textAlign: "center", marginBottom: 6, fontStyle: "italic" }}>1 drink = ½ pt · 0 drinks = 1 pt</div>}
            <div style={css.boardSub}>{benRules ? "Most win points wins" : "Most clean nights wins · ties broken by fewer drinks"}</div>
            {byWins.map((p, i) => (
              <div key={p.name} style={{ ...css.rankCard, background: i === 0 ? "#052e16" : "#0f172a", borderColor: i === 0 ? "#166534" : "#1e293b" }}>
                <div style={css.medal}>{["🥇","🥈","🥉"][i] || `#${i + 1}`}</div>
                <Avatar name={p.name} photo={photos[p.name]} size={36} />
                <div style={css.rankName}>{p.name}</div>
                <div style={{ textAlign: "right" }}>
                  <div style={css.bigNum}>{benRules ? (p.pts % 1 === 0 ? p.pts : p.pts.toFixed(1)) : p.wins}</div>
                  <div style={css.bigLabel}>{benRules ? "win pts" : "clean nights"}</div>
                  <div style={css.smNum}>{p.drinks} total drinks</div>
                </div>
              </div>
            ))}
          </>
        )}

        {/* ── DRINK TOTALS ── */}
        {view === "drinks" && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <div style={css.boardTitle}>📊 Drink Totals</div>
              <select value={boardMonth} onChange={e => setBoardMonth(e.target.value)} style={css.sel}>
                {monthOpts.map(o => <option key={o.val} value={o.val}>{o.label}</option>)}
              </select>
            </div>
            <div style={css.boardSub}>Fewest drinks wins · ties broken by more clean nights</div>
            {byDrinks.map((p, i) => (
              <div key={p.name} style={{ ...css.rankCard, background: i === 0 ? "#052e16" : "#0f172a", borderLeft: `4px solid ${["#22c55e","#84cc16","#f59e0b","#f97316","#ef4444"][i] || "#ef4444"}`, borderColor: undefined }}>
                <div style={css.medal}>{["🥇","🥈","🥉"][i] || `#${i + 1}`}</div>
                <Avatar name={p.name} photo={photos[p.name]} size={36} />
                <div style={css.rankName}>{p.name}</div>
                <div style={{ textAlign: "right" }}>
                  <div style={css.bigNum}>{p.drinks}</div>
                  <div style={css.bigLabel}>drinks</div>
                  <div style={css.smNum}>{p.wins} clean nights</div>
                </div>
              </div>
            ))}
          </>
        )}

        {/* ── ROSTER ── */}
        {view === "roster" && (
          <>
            <div style={css.boardTitle}>👥 Roster</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
              {players.map((name, idx) => (
                <div key={`${name}-${idx}`} style={css.rosterCard}>
                  {editIdx === idx ? (
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <input value={editName} style={css.input} autoFocus
                        onChange={e => setEditName(e.target.value)}
                        onKeyDown={e => e.key === "Enter" && saveEdit(idx)} />
                      <button style={css.btn}      onClick={() => saveEdit(idx)}>Save</button>
                      <button style={css.btnGhost} onClick={() => setEditIdx(null)}>✕</button>
                    </div>
                  ) : (
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      {/* Avatar + upload trigger */}
                      <label style={{ cursor: "pointer", position: "relative", flexShrink: 0 }}>
                        <Avatar name={name} photo={photos[name]} size={44} />
                        <div style={{
                          position: "absolute", bottom: 0, right: 0,
                          background: "#166534", borderRadius: "50%",
                          width: 16, height: 16, display: "flex", alignItems: "center", justifyContent: "center",
                          fontSize: 10, color: "#fff", border: "2px solid #030712"
                        }}>
                          {uploading === name ? "…" : "+"}
                        </div>
                        <input type="file" accept="image/*" style={{ display: "none" }}
                          onChange={e => e.target.files[0] && handlePhotoUpload(name, e.target.files[0])} />
                      </label>

                      <div style={{ flex: 1, fontSize: 16, color: "#f0fdf4" }}>{name}</div>

                      {photos[name] && (
                        <button style={{ ...css.iconBtn, fontSize: 13, color: "#64748b" }}
                          onClick={() => removePhoto(name)}>✕ photo</button>
                      )}
                      <button style={css.iconBtn} onClick={() => { setEditIdx(idx); setEditName(name); }}>✏️</button>
                      <button style={css.iconBtn} onClick={() => deletePlayer(idx)}>🗑</button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div style={css.rosterCard}>
              <div style={{ fontSize: 12, color: "#64748b", textTransform: "uppercase", letterSpacing: 1, marginBottom: 10 }}>Add a player</div>
              <div style={{ display: "flex", gap: 8 }}>
                <input value={newName} style={css.input} placeholder="Enter name…"
                  onChange={e => setNewName(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && addPlayer()} />
                <button style={{ ...css.btn, whiteSpace: "nowrap" }} onClick={addPlayer}>Add</button>
              </div>
            </div>
          </>
        )}

      </div>
    </div>
  );
}

const css = {
  app:        { maxWidth: 480, margin: "0 auto", fontFamily: "Georgia, serif", background: "#030712", minHeight: "100vh", color: "#e2e8f0" },
  splash:     { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100vh", background: "#030712", gap: 10 },
  splashTitle:{ fontSize: 28, fontWeight: "bold", color: "#f0fdf4" },
  splashSub:  { fontSize: 13, color: "#4ade80", letterSpacing: 2 },
  setupWrap:  { display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", background: "#030712", padding: 20 },
  setupCard:  { background: "#0f172a", border: "1px solid #1e293b", borderRadius: 20, padding: 32, width: "100%", maxWidth: 400 },
  setupTitle: { fontSize: 26, fontWeight: "bold", color: "#f0fdf4", textAlign: "center", marginBottom: 6 },
  setupSub:   { fontSize: 13, color: "#64748b", textAlign: "center", marginBottom: 24, lineHeight: 1.6 },
  header:     { background: "#0a0f1a", borderBottom: "1px solid #1e293b", padding: "18px 16px 0" },
  brand:      { fontSize: 24, fontWeight: "bold", color: "#f0fdf4" },
  brandSub:   { fontSize: 11, color: "#4ade80", letterSpacing: 2, textTransform: "uppercase", marginTop: 2 },
  chip:       { fontSize: 11, padding: "4px 10px", borderRadius: 20, border: "1px solid #166534" },
  tabs:       { display: "flex", gap: 1 },
  tab:        { flex: 1, background: "transparent", border: "none", color: "#64748b", padding: "10px 4px", fontSize: 11, cursor: "pointer", borderBottom: "3px solid transparent", whiteSpace: "nowrap" },
  tabOn:      { color: "#4ade80", borderBottom: "3px solid #4ade80" },
  body:       { padding: 16 },
  calWrap:    { background: "#0a0f1a", border: "1px solid #1e293b", borderRadius: 14, padding: 14, marginBottom: 16 },
  calHeader:  { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  calTitle:   { fontWeight: "bold", fontSize: 16, color: "#f0fdf4" },
  calNav:     { background: "#1e293b", border: "none", color: "#94a3b8", width: 32, height: 32, borderRadius: 8, fontSize: 18, cursor: "pointer" },
  calGrid:    { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 3 },
  dayLabel:   { textAlign: "center", fontSize: 11, color: "#475569", padding: "4px 0", fontWeight: "bold" },
  calDay:     { height: 36, borderRadius: 7, cursor: "pointer", fontSize: 12, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 0 },
  todayBadge: { background: "#166534", color: "#4ade80", fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: "bold" },
  playerCard: { background: "#0a0f1a", border: "1px solid #1e293b", borderRadius: 12, padding: "12px 14px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" },
  playerName: { flex: 1, fontSize: 16, fontWeight: "bold", color: "#f0fdf4" },
  cBtn:       { width: 34, height: 34, borderRadius: 8, background: "#1e293b", border: "none", color: "#e2e8f0", fontSize: 20, cursor: "pointer" },
  countBox:   { width: 42, height: 42, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: "bold", color: "#fff" },
  hint:       { textAlign: "center", fontSize: 11, color: "#334155", marginTop: 16, fontStyle: "italic" },
  boardTitle: { fontSize: 18, fontWeight: "bold", color: "#f0fdf4", marginBottom: 8 },
  boardSub:   { fontSize: 12, color: "#64748b", marginBottom: 14, fontStyle: "italic" },
  sel:        { background: "#1e293b", border: "1px solid #334155", color: "#e2e8f0", borderRadius: 8, padding: "6px 10px", fontSize: 13, outline: "none" },
  rankCard:   { borderRadius: 12, padding: "14px 16px", marginBottom: 10, display: "flex", alignItems: "center", gap: 12, border: "1px solid" },
  medal:      { fontSize: 22, width: 32 },
  rankName:   { flex: 1, fontSize: 16, fontWeight: "bold", color: "#f0fdf4" },
  bigNum:     { fontSize: 26, fontWeight: "bold", color: "#f0fdf4", lineHeight: 1 },
  bigLabel:   { fontSize: 11, color: "#64748b" },
  smNum:      { fontSize: 12, color: "#475569", marginTop: 2 },
  toggle:     { display: "flex", background: "#1e293b", borderRadius: 10, padding: 3, marginBottom: 8 },
  toggleBtn:  { flex: 1, background: "transparent", border: "none", color: "#64748b", padding: 7, borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: "bold" },
  toggleOn:   { background: "#166534", color: "#4ade80" },
  rosterCard: { background: "#0a0f1a", border: "1px solid #1e293b", borderRadius: 10, padding: "10px 14px", marginBottom: 8 },
  iconBtn:    { background: "none", border: "none", cursor: "pointer", fontSize: 16, padding: 4 },
  input:      { flex: 1, background: "#1e293b", border: "1px solid #334155", color: "#e2e8f0", borderRadius: 8, padding: "8px 10px", fontSize: 14, outline: "none" },
  btn:        { background: "#166534", color: "#4ade80", border: "none", borderRadius: 8, padding: "8px 14px", cursor: "pointer", fontSize: 13, fontWeight: "bold" },
  btnGhost:   { background: "#1e293b", color: "#94a3b8", border: "none", borderRadius: 8, padding: "8px 10px", cursor: "pointer", fontSize: 13 },
};
