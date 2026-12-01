"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { motion, AnimatePresence } from "motion/react";
import FilePool from "@/app/components/filepool";
import TasksPage from "@/app/components/taskspage";
import GoalsPage from "@/app/components/goalspage";
import ProjectsPage from "@/app/components/projectspage";
import CanvasPage from "@/app/components/canvaspage";

// ── MOBILE DETECTION HOOK ─────────────────────────────────────
function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  return isMobile;
}

type Profile = {
  user_id: string;
  name: string;
  current_task: string;
  recent_task: string;
  hours_clocked: number;
  streak: number;
  message: string;
};

const EMPTY_PROFILE = (id: string, name: string): Profile => ({
  user_id: id,
  name,
  current_task: "",
  recent_task: "",
  hours_clocked: 0,
  streak: 0,
  message: "",
});

// ============================================================
// LOGIN SCREEN COMPONENT
// ============================================================
function LoginScreen({ onLogin }: { onLogin: (userId: string) => void }) {
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    if (!username.trim() || !pin.trim()) {
      setError("ENTER BOTH FIELDS");
      return;
    }
    setLoading(true);
    setError("");

    const { data } = await supabase
      .from("profiles")
      .select("user_id, pin")
      .eq("user_id", username.trim().toLowerCase())
      .single();

    if (!data) {
      setError("USER NOT FOUND");
      setLoading(false);
      return;
    }

    if (data.pin !== pin.trim()) {
      setError("WRONG PIN");
      setLoading(false);
      return;
    }

    localStorage.setItem("acc_user_id", data.user_id);
    onLogin(data.user_id);
  };

  return (
    <div style={{
      position: "fixed", inset: 0, backgroundColor: "#000",
      display: "flex", alignItems: "center", justifyContent: "center",
      fontFamily: "'Space Mono', monospace",
    }}>
      {/* Subtle grid bg */}
      <div style={{
        position: "absolute", inset: 0, opacity: 0.03,
        backgroundImage: "linear-gradient(#e8e8e8 1px, transparent 1px), linear-gradient(90deg, #e8e8e8 1px, transparent 1px)",
        backgroundSize: "40px 40px",
      }} />

      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        style={{
          position: "relative", zIndex: 10,
          width: "100%", maxWidth: 400,
          padding: "0 24px",
        }}
      >
        {/* Logo */}
        <div style={{ marginBottom: 56 }}>
          <p style={{
            fontFamily: "'Bebas Neue', sans-serif",
            fontSize: "4rem", letterSpacing: "0.12em",
            color: "#ff3c00", margin: 0, lineHeight: 1,
          }}>ACC</p>
          <p style={{
            fontSize: 9, letterSpacing: "0.4em",
            color: "#888", marginTop: 6, textTransform: "uppercase",
          }}>Accountability System</p>
        </div>

        {/* Fields */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div>
            <p style={{ fontSize: 9, letterSpacing: "0.35em", color: "#888", marginBottom: 8, textTransform: "uppercase" }}>
              Username
            </p>
            <input
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleLogin()}
              placeholder="you / friend"
              style={{
                width: "100%", padding: "11px 14px",
                background: "#080808", border: "1px solid #1e1e1e",
                color: "#e8e8e8", fontFamily: "'Space Mono', monospace",
                fontSize: 13, outline: "none", boxSizing: "border-box",
                letterSpacing: "0.05em",
              }}
              onFocus={(e) => (e.target.style.borderColor = "#ff3c00")}
              onBlur={(e) => (e.target.style.borderColor = "#1e1e1e")}
            />
          </div>

          <div>
            <p style={{ fontSize: 9, letterSpacing: "0.35em", color: "#888", marginBottom: 8, textTransform: "uppercase" }}>
              PIN
            </p>
            <input
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleLogin()}
              placeholder="••••"
              style={{
                width: "100%", padding: "11px 14px",
                background: "#080808", border: "1px solid #1e1e1e",
                color: "#e8e8e8", fontFamily: "'Space Mono', monospace",
                fontSize: 13, outline: "none", boxSizing: "border-box",
                letterSpacing: "0.2em",
              }}
              onFocus={(e) => (e.target.style.borderColor = "#ff3c00")}
              onBlur={(e) => (e.target.style.borderColor = "#1e1e1e")}
            />
          </div>
        </div>

        {/* Error */}
        <AnimatePresence>
          {error && (
            <motion.p
              key={error}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              style={{
                fontSize: 9, letterSpacing: "0.3em",
                color: "#ff3c00", marginTop: 16,
                textTransform: "uppercase",
              }}
            >
              ✕ {error}
            </motion.p>
          )}
        </AnimatePresence>

        {/* Button */}
        <button
          onClick={handleLogin}
          disabled={loading}
          style={{
            width: "100%", marginTop: 32,
            padding: "13px 0", background: loading ? "#1a1a1a" : "#ff3c00",
            color: loading ? "#444" : "#000", border: "none",
            fontFamily: "'Space Mono', monospace", fontSize: 11,
            letterSpacing: "0.35em", textTransform: "uppercase",
            cursor: loading ? "not-allowed" : "pointer",
            transition: "background 0.2s ease, color 0.2s ease",
          }}
        >
          {loading ? "CHECKING..." : "ENTER →"}
        </button>
      </motion.div>
    </div>
  );
}
// ============================================================
// END LOGIN SCREEN
// ============================================================


// ============================================================
// HOME PAGE
// ============================================================
export default function Home() {

  // ── STATE ──────────────────────────────────────────────────
  const [mouse, setMouse] = useState({ x: -999, y: -999 });
  const [myUserId, setMyUserId] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [you, setYou] = useState<Profile>(EMPTY_PROFILE("you", "YOU"));
  const [friend, setFriend] = useState<Profile>(EMPTY_PROFILE("friend", "FRIEND"));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Profile | null>(null);
  const [saving, setSaving] = useState(false);
  const [activePage, setActivePage] = useState<"home" | "tasks" | "goals" | "projects" | "canvas">("home"); // tracks which page is showing

  // ── EFFECT: CHECK LOCALSTORAGE FOR EXISTING SESSION ────────
  useEffect(() => {
    const stored = localStorage.getItem("acc_user_id");
    if (stored) setMyUserId(stored);
    setAuthChecked(true);
  }, []);

  // ── EFFECT: CHECK LOCALSTORAGE FOR EXISTING SESSION ────────
  useEffect(() => {
    const stored = localStorage.getItem("acc_user_id");
    if (stored) setMyUserId(stored);
    setAuthChecked(true);
  }, []);

  // ── EFFECT: MOUSE TRACKING ─────────────────────────────────
  useEffect(() => {
    const dot = document.getElementById("cursor-dot");
    const spotlight = document.getElementById("spotlight");
    let rafID: number;

    const move = (e: MouseEvent) => {
      if (dot) {
        dot.style.left = e.clientX - 4 + "px";
        dot.style.top = e.clientY - 4 + "px";
      }
      if (spotlight) {
        spotlight.style.background = `radial-gradient(300px circle at ${e.clientX}px ${e.clientY}px, rgba(255,255,255,0.045) 0%, transparent 70%)`;
      }
      cancelAnimationFrame(rafID);
      rafID = requestAnimationFrame(() => {
        setMouse({ x: e.clientX, y: e.clientY });
      });
    };
    window.addEventListener("mousemove", move);
    return () => {
      window.removeEventListener("mousemove", move);
      cancelAnimationFrame(rafID);
    };
  }, []);

  // ── EFFECT: SCANNING HEADLINE ──────────────────────────────
  useEffect(() => {
    if (!myUserId) return;

    const lines = [
      { text: "What did you ", accent: "actually do", after: " today?" },
      { text: "Remember why you ", accent: "started", after: "." },
      { text: "These tasks aren't ", accent: "going anywhere", after: "." },
      { text: "Think, ", accent: "Do,", after: " Think, Do." },
    ];

    let current = 0;
    let cancelled = false;

    const hl = document.getElementById("scan-hl") as HTMLElement;
    const sl = document.getElementById("scan-line") as HTMLElement;
    if (!hl || !sl) return;

    function buildHTML(line: (typeof lines)[0]) {
      return `${line.text}<span style="color:#ff3c00">${line.accent}</span>${line.after}`;
    }

    function measureWidth(line: (typeof lines)[0]) {
      hl.style.visibility = "hidden";
      hl.style.clipPath = "none";
      hl.innerHTML = buildHTML(line);
      const w = hl.offsetWidth;
      hl.style.visibility = "visible";
      return w;
    }

    function animateFrame(
      duration: number,
      easing: (t: number) => number,
      onProgress: (p: number) => void,
      onDone: () => void
    ) {
      let start: number | null = null;
      function frame(ts: number) {
        if (cancelled) return;
        if (!start) start = ts;
        const raw = Math.min((ts - start) / duration, 1);
        onProgress(easing(raw));
        if (raw < 1) requestAnimationFrame(frame);
        else onDone();
      }
      requestAnimationFrame(frame);
    }

    const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
    const easeIn = (t: number) => Math.pow(t, 3);

    function scanIn(W: number, onDone: () => void) {
      hl.innerHTML = buildHTML(lines[current]);
      hl.style.clipPath = `inset(0 ${W}px 0 0)`;
      sl.style.opacity = "1";
      sl.style.left = "-2px";
      animateFrame(860, easeOut, (p) => {
        const x = p * W;
        hl.style.clipPath = `inset(0 ${W - x}px 0 0)`;
        sl.style.left = x - 1 + "px";
      }, () => {
        sl.style.opacity = "0";
        hl.style.clipPath = "none";
        onDone();
      });
    }

    function scanOut(W: number, onDone: () => void) {
      hl.style.clipPath = "none";
      sl.style.opacity = "1";
      sl.style.left = W - 1 + "px";
      animateFrame(720, easeIn, (p) => {
        const x = p * W;
        sl.style.left = W - x - 1 + "px";
        hl.style.clipPath = `inset(0 ${x}px 0 0)`;
      }, () => {
        sl.style.opacity = "0";
        hl.style.clipPath = `inset(0 ${W}px 0 0)`;
        onDone();
      });
    }

    function wait(ms: number, cb: () => void) {
      setTimeout(() => { if (!cancelled) cb(); }, ms);
    }

    function cycle() {
      if (cancelled) return;
      const W = measureWidth(lines[current]);
      scanIn(W, () => {
        wait(1800, () => {
          scanOut(W, () => {
            wait(350, () => {
              current = (current + 1) % lines.length;
              cycle();
            });
          });
        });
      });
    }

    wait(700, cycle);
    return () => { cancelled = true; };
  }, [myUserId]);

  // ── EFFECT: FETCH PROFILES ─────────────────────────────────
  useEffect(() => {
    if (!myUserId) return;

    const fetchProfiles = async () => {
      const { data } = await supabase.from("profiles").select("*");
      if (!data) return;
      applyProfiles(data, myUserId);
    };
    fetchProfiles();
  }, [myUserId]);

  // ── EFFECT: REALTIME SUBSCRIPTION ─────────────────────────
  useEffect(() => {
    if (!myUserId) return;

    const channel = supabase
      .channel("profiles-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles" },
        (payload) => {
          const updated = payload.new as Profile;
          if (updated.user_id === myUserId) {
            setYou(updated);
          } else {
            setFriend(updated);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [myUserId]);

  // ── HELPER: APPLY PROFILES FROM DATA ──────────────────────
  function applyProfiles(data: Profile[], userId: string) {
    const mine = data.find((p) => p.user_id === userId);
    const theirs = data.find((p) => p.user_id !== userId);
    if (mine) setYou(mine);
    if (theirs) setFriend(theirs);
  }

  // ── SAVE EDIT ──────────────────────────────────────────────
  const saveEdit = async () => {
    if (!draft) return;
    setSaving(true);
    await supabase.from("profiles").upsert(draft, { onConflict: "user_id" });
    setYou(draft);
    setEditing(false);
    setSaving(false);
  };

  // ── LOGOUT ────────────────────────────────────────────────
  const handleLogout = () => {
    localStorage.removeItem("acc_user_id");
    setMyUserId(null);
    setYou(EMPTY_PROFILE("you", "YOU"));
    setFriend(EMPTY_PROFILE("friend", "FRIEND"));
  };

  const isMobile = useIsMobile();
  const today = new Date().toLocaleDateString("en-US", {
    weekday: "long", year: "numeric", month: "long", day: "numeric",
  });

  // ── RENDER ─────────────────────────────────────────────────
  return (
    <div style={{ cursor: isMobile ? "auto" : "none", backgroundColor: "#000", minHeight: "100vh", position: "relative", overflow: "hidden" }}>

      {/* ── SPOTLIGHT ── hidden on mobile */}
      {!isMobile && <div id="spotlight" style={{ pointerEvents: "none", position: "fixed", inset: 0, zIndex: 50 }} />}

      {/* ── CURSOR DOT ── hidden on mobile */}
      {!isMobile && <div id="cursor-dot" style={{ pointerEvents: "none", position: "fixed", zIndex: 9999, width: 8, height: 8, borderRadius: "50%", backgroundColor: "#ff3c00", left: -4, top: -4 }} />}

      {/* ── AUTH GATE ── */}
      {!authChecked ? null : !myUserId ? (
        <LoginScreen onLogin={(id) => setMyUserId(id)} />
      ) : (<>

        {/* ── PAGE CONTENT — switches between home and tasks ── */}
        <AnimatePresence mode="wait">
          {activePage === "tasks" ? (
            <TasksPage
              key="tasks"
              myUserId={myUserId}
              onClose={() => setActivePage("home")}
            />
          ) : activePage === "goals" ? (
            <GoalsPage
              key="goals"
              myUserId={myUserId}
              onClose={() => setActivePage("home")}
            />
          ) : activePage === "projects" ? (
            <ProjectsPage
              key="projects"
              myUserId={myUserId}
              onClose={() => setActivePage("home")}
            />
          ) : activePage === "canvas" ? (
            <CanvasPage
              key="canvas"
              myUserId={myUserId}
              onClose={() => setActivePage("home")}
            />
          ) : (
            <motion.div
              key="home"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              {/* ── PAGE CONTENT ── */}
              <div style={{ position: "relative", zIndex: 10, maxWidth: 1100, margin: "0 auto", padding: isMobile ? "32px 20px" : "56px 48px" }}>

                {/* ── DATE ── */}
                <p style={{ fontSize: 11, letterSpacing: "0.3em", color: "#888", textTransform: "uppercase", marginBottom: 32, fontFamily: "'Space Mono', monospace" }}>
                  {today}
                </p>

                {/* ── HERO: SCANNING HEADLINE ── */}
                <div style={{ marginBottom: 80 }}>
                  <div style={{ position: "relative", display: "inline-block", minHeight: "4.5rem" }}>
                    <div
                      id="scan-hl"
                      style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: "clamp(3.5rem, 9vw, 7rem)", lineHeight: 0.95, letterSpacing: "0.02em", color: "#e8e8e8", margin: 0, maxWidth: "90vw" }}
                    />
                    <div
                      id="scan-line"
                      style={{ position: "absolute", top: -6, bottom: -6, width: 2, opacity: 0, pointerEvents: "none", background: "linear-gradient(to bottom, transparent 0%, rgba(255,255,255,0.0) 5%, rgba(255,255,255,0.5) 25%, rgba(255,255,255,0.85) 50%, rgba(255,255,255,0.5) 75%, rgba(255,255,255,0.0) 95%, transparent 100%)", boxShadow: "0 0 6px rgba(255,255,255,0.5), 0 0 14px rgba(255,255,255,0.2), 0 0 1px rgba(255,255,255,0.9)" }}
                    />
                  </div>
                </div>

                {/* ── CARDS + FILE POOL STRIP ── */}
                <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", gap: 16, alignItems: isMobile ? "stretch" : "stretch" }}>
                  <FilePool myUserId={myUserId} />
                  <div style={{ flex: 1 }}>
                    <CardGrid
                      you={you}
                      friend={friend}
                      mouse={mouse}
                      onEdit={() => { setDraft({ ...you }); setEditing(true); }}
                    />
                  </div>
                </div>

              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── EDIT MODAL ── */}
        {editing && draft && (
          <div style={{ position: "fixed", inset: 0, zIndex: 100, backgroundColor: "rgba(0,0,0,0.88)", display: "flex", alignItems: "center", justifyContent: "center", padding: "0 16px" }}>
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              style={{ width: "100%", maxWidth: 480, background: "#0d0d0d", border: "1px solid #222", padding: 40 }}
            >
              <h2 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: "2rem", letterSpacing: "0.1em", color: "#ff3c00", marginBottom: 32 }}>
                Update Your Status
              </h2>
              <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                {([
                  ["current_task", "CURRENT TASK"],
                  ["recent_task", "RECENT TASK"],
                  ["message", "MESSAGE TO FRIEND"],
                ] as [keyof Profile, string][]).map(([field, label]) => (
                  <div key={field}>
                    <p style={{ fontSize: 10, letterSpacing: "0.3em", color: "#888", marginBottom: 8, fontFamily: "'Space Mono', monospace" }}>{label}</p>
                    <input
                      style={{ width: "100%", padding: "10px 12px", background: "#000", border: "1px solid #222", color: "#e8e8e8", fontFamily: "'Space Mono', monospace", fontSize: 13, outline: "none", boxSizing: "border-box" }}
                      value={(draft[field] as string) ?? ""}
                      onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
                      onFocus={(e) => (e.target.style.borderColor = "#ff3c00")}
                      onBlur={(e) => (e.target.style.borderColor = "#222")}
                    />
                  </div>
                ))}
                <div>
                  <p style={{ fontSize: 10, letterSpacing: "0.3em", color: "#888", marginBottom: 8, fontFamily: "'Space Mono', monospace" }}>HOURS CLOCKED TODAY</p>
                  <input
                    type="number"
                    style={{ width: "100%", padding: "10px 12px", background: "#000", border: "1px solid #222", color: "#e8e8e8", fontFamily: "'Space Mono', monospace", fontSize: 13, outline: "none", boxSizing: "border-box" }}
                    value={draft.hours_clocked ?? 0}
                    onChange={(e) => setDraft({ ...draft, hours_clocked: Number(e.target.value) })}
                    onFocus={(e) => (e.target.style.borderColor = "#ff3c00")}
                    onBlur={(e) => (e.target.style.borderColor = "#222")}
                  />
                </div>
              </div>
              <div style={{ display: "flex", gap: 12, marginTop: 32 }}>
                <button
                  onClick={saveEdit}
                  disabled={saving}
                  style={{ flex: 1, padding: "12px 0", background: "#ff3c00", color: "#000", border: "none", fontFamily: "'Space Mono', monospace", fontSize: 11, letterSpacing: "0.3em", textTransform: "uppercase", cursor: "pointer", opacity: saving ? 0.5 : 1 }}
                >
                  {saving ? "SAVING..." : "SAVE"}
                </button>
                <button
                  onClick={() => setEditing(false)}
                  style={{ flex: 1, padding: "12px 0", background: "transparent", color: "#888", border: "1px solid #222", fontFamily: "'Space Mono', monospace", fontSize: 11, letterSpacing: "0.3em", textTransform: "uppercase", cursor: "pointer" }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = "#e8e8e8")}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = "#222")}
                >
                  CANCEL
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {/* ── SIDE PANEL ── */}
        <SidePanel onLogout={handleLogout} myUserId={myUserId} onNavigate={(page) => setActivePage(page as "home" | "tasks" | "goals")} />
      </>)}

    </div>
  );
}
// ============================================================
// END HOME PAGE
// ============================================================


// ============================================================
// PROFILE CARD COMPONENT
// ============================================================
function ProfileCard({
  profile, isYou, mouseX, mouseY, onEdit,
}: {
  profile: Profile;
  isYou: boolean;
  mouseX: number;
  mouseY: number;
  onEdit?: () => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const isMobile = useIsMobile();

  let spotX = 50;
  let spotY = 50;
  if (cardRef.current) {
    const rect = cardRef.current.getBoundingClientRect();
    spotX = ((mouseX - rect.left) / rect.width) * 100;
    spotY = ((mouseY - rect.top) / rect.height) * 100;
  }

  return (
    <div
      ref={cardRef}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        padding: 36,
        border: `1px solid ${hovered ? "#ff3c00" : "#1e1e1e"}`,
        background: hovered
          ? `radial-gradient(ellipse 90% 90% at ${spotX}% ${spotY}%, #1c1c1c 0%, #0e0e0e 55%, #080808 100%)`
          : "#080808",
        transition: "border-color 0.3s ease, background 0.3s ease",
      }}
    >
      {/* ── CARD HEADER ── */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 28 }}>
        <div>
          <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: "3.2rem", letterSpacing: "0.08em", lineHeight: 1, color: hovered ? "#ff3c00" : "#e8e8e8", transition: "color 0.3s ease" }}>
            {profile.name}
          </span>
          {isYou && (
            <p style={{ fontFamily: "'Space Mono', monospace", fontSize: 9, letterSpacing: "0.25em", color: "#777", marginTop: 4, textTransform: "uppercase" }}>
              — you
            </p>
          )}
        </div>
        {isYou && (
          <button
            onClick={onEdit}
            style={{ fontSize: 10, letterSpacing: "0.25em", color: "#888", border: "1px solid #222", background: "transparent", padding: "4px 10px", fontFamily: "'Space Mono', monospace", cursor: "pointer", marginTop: 6 }}
            onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#ff3c00"; e.currentTarget.style.color = "#ff3c00"; }}
            onMouseLeave={(e) => { e.currentTarget.style.borderColor = "#222"; e.currentTarget.style.color = "#444"; }}
          >
            EDIT
          </button>
        )}
      </div>

      {/* ── CARD STATS ── */}
      <div style={{ display: "flex", gap: 40, marginBottom: 28 }}>
        <div>
          <p style={{ fontSize: 10, letterSpacing: "0.3em", color: "#888", marginBottom: 6, fontFamily: "'Space Mono', monospace" }}>STREAK</p>
          <p style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: "2.4rem", lineHeight: 1 }}>
            {profile.streak}<span style={{ fontSize: 13, color: "#888", marginLeft: 4 }}>days</span>
          </p>
        </div>
        <div>
          <p style={{ fontSize: 10, letterSpacing: "0.3em", color: "#888", marginBottom: 6, fontFamily: "'Space Mono', monospace" }}>HOURS TODAY</p>
          <p style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: "2.4rem", lineHeight: 1 }}>
            {profile.hours_clocked}<span style={{ fontSize: 13, color: "#888", marginLeft: 4 }}>hrs</span>
          </p>
        </div>
      </div>

      {/* ── CARD TASKS ── */}
      <div style={{ display: "flex", flexDirection: "column", gap: 18, marginBottom: 28 }}>
        <div>
          <p style={{ fontSize: 10, letterSpacing: "0.3em", color: "#888", marginBottom: 6, fontFamily: "'Space Mono', monospace" }}>CURRENT TASK</p>
          <p style={{ fontSize: 13, fontFamily: "'Space Mono', monospace", color: profile.current_task ? "#e8e8e8" : "#444" }}>
            {profile.current_task || "—"}
          </p>
        </div>
        <div>
          <p style={{ fontSize: 10, letterSpacing: "0.3em", color: "#888", marginBottom: 6, fontFamily: "'Space Mono', monospace" }}>RECENT TASK</p>
          <p style={{ fontSize: 13, fontFamily: "'Space Mono', monospace", color: profile.recent_task ? "#e8e8e8" : "#444" }}>
            {profile.recent_task || "—"}
          </p>
        </div>
      </div>

      {/* ── CARD MESSAGE ── */}
      <div style={{ borderTop: "1px solid #1a1a1a", paddingTop: 20 }}>
        <p style={{ fontSize: 10, letterSpacing: "0.3em", color: "#888", marginBottom: 8, fontFamily: "'Space Mono', monospace" }}>
          {isYou ? "YOUR MESSAGE" : "MESSAGE FROM FRIEND"}
        </p>
        <p style={{ fontSize: 13, fontFamily: "'Space Mono', monospace", color: profile.message ? "#e8e8e8" : "#333", lineHeight: 1.6 }}>
          {profile.message || "— nothing yet —"}
        </p>
      </div>

    </div>
  );
}
// ============================================================
// END PROFILE CARD COMPONENT
// ============================================================


// ============================================================
// CARD GRID COMPONENT (with drag/swap)
// ============================================================
function CardGrid({
  you, friend, mouse, onEdit,
}: {
  you: Profile;
  friend: Profile;
  mouse: { x: number; y: number };
  onEdit: () => void;
}) {
  const isMobile = useIsMobile();
  const [swapped, setSwapped] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const SWAP_THRESHOLD = 200;

  function handleDragStart() { setIsDragging(true); }

  function handleDragEnd(_: never, info: { offset: { x: number } }) {
    setIsDragging(false);
    if (Math.abs(info.offset.x) > SWAP_THRESHOLD) {
      setSwapped((s) => !s);
    }
  }

  const youCard = (
    <motion.div
      drag
      dragMomentum={false}
      dragElastic={0.12}
      dragConstraints={{ top: 0, bottom: 0, left: 0, right: 0 }}
      animate={{ x: 0, y: 0, rotate: 0 }}
      transition={{ type: "spring", stiffness: 80, damping: 18, mass: 1.4 }}
      style={{ cursor: isDragging ? "grabbing" : "grab", zIndex: isDragging ? 10 : 1, position: "relative", willChange: "transform" }}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      whileDrag={{ scale: 1.02, rotate: 2 }}
    >
      <ProfileCard profile={you} isYou={true} mouseX={mouse.x} mouseY={mouse.y} onEdit={onEdit} />
      {!isDragging && (
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: [0.2, 0.08, 0.2] }}
          transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
          style={{ position: "absolute", bottom: -22, left: 0, right: 0, textAlign: "center", fontFamily: "'Space Mono', monospace", fontSize: 9, letterSpacing: "0.25em", color: "#fff", textTransform: "uppercase", pointerEvents: "none" }}
        >
          drag to swap
        </motion.p>
      )}
    </motion.div>
  );

  const friendCard = (
    <motion.div
      layout
      transition={{ type: "spring", stiffness: 120, damping: 22 }}
      style={{ position: "relative" }}
    >
      <ProfileCard profile={friend} isYou={false} mouseX={mouse.x} mouseY={mouse.y} />
    </motion.div>
  );

  return (
    <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 24, alignItems: "start" }}>
      {swapped ? <>{friendCard}{youCard}</> : <>{youCard}{friendCard}</>}
    </div>
  );
}
// ============================================================
// END CARD GRID COMPONENT
// ============================================================


// ============================================================
// SIDE PANEL COMPONENT
// ============================================================
function SidePanel({ onLogout, myUserId, onNavigate }: { onLogout: () => void; myUserId: string; onNavigate: (page: "home" | "tasks" | "goals" | "projects" | "canvas") => void }) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [activePage, setActivePage] = useState("stats");

  const pages = [
    { id: "projects", label: "PROJECTS", icon: "◉" },
    { id: "tasks", label: "TASKS", icon: "◎" },
    { id: "goals", label: "GOALS", icon: "◈" },
    { id: "canvas", label: "CANVAS", icon: "◫" },
    { id: "stats", label: "STATS", icon: "▲" },
    { id: "settings", label: "SETTINGS", icon: "⊟" },
  ];

  function handleNavClick(id: string) {
    setActivePage(id);
    if (id === "tasks" || id === "goals" || id === "projects" || id === "canvas") {
      onNavigate(id as "tasks" | "goals" | "projects" | "canvas");
      setOpen(false);
    } else {
      onNavigate("home");
    }
  }

  return (
    <>
      {/* ── TRIGGER: hamburger on mobile, hover strip on desktop ── */}
      {isMobile ? (
        <button
          onClick={() => setOpen(true)}
          style={{
            position: "fixed", left: 16, top: 16, zIndex: 200,
            background: "#0a0a0a", border: "1px solid #222",
            color: "#e8e8e8", width: 40, height: 40,
            display: "flex", alignItems: "center", justifyContent: "center",
            cursor: "pointer", fontSize: 18,
          }}
        >
          ☰
        </button>
      ) : (
        <div
          onMouseEnter={() => setOpen(true)}
          style={{ position: "fixed", left: 0, top: 0, bottom: 0, width: 20, zIndex: 200, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
        >
          <motion.div
            animate={{ opacity: open ? 0 : 1 }}
            transition={{ duration: 0.2 }}
            style={{ width: 1, height: "40%", background: "linear-gradient(to bottom, transparent, #2a2a2a 30%, #2a2a2a 70%, transparent)" }}
          />
        </div>
      )}

      {/* ── BACKDROP ── */}
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setOpen(false)}
          style={{ position: "fixed", inset: 0, zIndex: 201, background: "rgba(0,0,0,0.5)" }}
        />
      )}

      {/* ── PANEL ── */}
      <motion.div
        initial={{ x: "-100%" }}
        animate={{ x: open ? "0%" : "-100%" }}
        transition={{ type: "spring", stiffness: 260, damping: 32, mass: 0.9 }}
        onMouseLeave={() => { if (!isMobile) setOpen(false); }}
        style={{ position: "fixed", left: 0, top: 0, bottom: 0, width: 280, zIndex: 202, background: "#0a0a0a", borderRight: "1px solid #1a1a1a", display: "flex", flexDirection: "column" }}
      >
        {/* Header — click ACC to go home */}
        <div
          onClick={() => { onNavigate("home"); setActivePage("stats"); setOpen(false); }}
          style={{ padding: "40px 28px 24px", borderBottom: "1px solid #141414", cursor: "pointer" }}
        >
          <p style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: "1.6rem", letterSpacing: "0.12em", color: "#ff3c00", margin: 0 }}>ACC</p>
          <p style={{ fontFamily: "'Space Mono', monospace", fontSize: 9, letterSpacing: "0.3em", color: "#777", textTransform: "uppercase", marginTop: 4 }}>
            Logged in as <span style={{ color: "#777" }}>{myUserId}</span>
          </p>
        </div>

        {/* Nav */}
        <nav style={{ padding: "16px 0", flex: 1 }}>
          {pages.map((page) => (
            <div
              key={page.id}
              onClick={() => handleNavClick(page.id)}
              style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 28px", cursor: "pointer", borderLeft: `2px solid ${activePage === page.id ? "#ff3c00" : "transparent"}`, transition: "border-color 0.2s ease, padding-left 0.2s ease" }}
              onMouseEnter={(e) => { e.currentTarget.style.paddingLeft = "34px"; }}
              onMouseLeave={(e) => { e.currentTarget.style.paddingLeft = "28px"; }}
            >
              <span style={{ fontSize: 11, color: activePage === page.id ? "#ff3c00" : "#333", transition: "color 0.2s ease" }}>{page.icon}</span>
              <span style={{ fontFamily: "'Space Mono', monospace", fontSize: 11, letterSpacing: "0.2em", color: activePage === page.id ? "#e8e8e8" : "#444", textTransform: "uppercase", transition: "color 0.2s ease" }}>{page.label}</span>
            </div>
          ))}
        </nav>

        {/* Footer */}
        <div style={{ padding: "20px 28px", borderTop: "1px solid #141414", display: "flex", flexDirection: "column", gap: 12 }}>
          <button
            onClick={onLogout}
            style={{ width: "100%", padding: "9px 0", background: "transparent", color: "#777", border: "1px solid #1e1e1e", fontFamily: "'Space Mono', monospace", fontSize: 9, letterSpacing: "0.3em", textTransform: "uppercase", cursor: "pointer", transition: "color 0.2s, border-color 0.2s" }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "#ff3c00"; e.currentTarget.style.borderColor = "#ff3c00"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "#333"; e.currentTarget.style.borderColor = "#1e1e1e"; }}
          >
            Log Out
          </button>
          <p style={{ fontFamily: "'Space Mono', monospace", fontSize: 9, letterSpacing: "0.2em", color: "#888", textTransform: "uppercase", margin: 0 }}>— private access only —</p>
        </div>
      </motion.div>
    </>
  );
}
// ============================================================
// END SIDE PANEL COMPONENT
// ============================================================