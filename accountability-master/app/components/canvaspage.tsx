"use client";

// ============================================================
// CANVAS PAGE
// Two canvas types:
//   SHORT-FORM — live word cloud, ephemeral (clears on leave)
//   LONG-FORM  — persistent drag-and-drop mind map with
//                connectable cards and optional labels
//
// STRUCTURE:
//   CanvasPage         — home screen, lists canvases, pick type
//   ShortCanvas        — word cloud view
//   LongCanvas         — mind map view
//   MindMapCard        — draggable card on the canvas
//   ConnectionLayer    — SVG lines drawn between cards
//   WordCloud          — renders the word wall
// ============================================================

import { useEffect, useRef, useState, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import { motion, AnimatePresence } from "motion/react";

// ============================================================
// MOBILE DETECTION HOOK
// ============================================================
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

// ============================================================
// TYPES
// ============================================================

type CanvasType = "short" | "long";

type Canvas = {
  id: string;
  created_by: string;
  title: string;
  type: CanvasType;
  is_private: boolean;
  editors: string[];
  created_at: string;
};

type CanvasCard = {
  id: string;
  canvas_id: string;
  content: string;
  x: number;
  y: number;
  width: number;
  created_by: string;
  created_at: string;
};

type CanvasConnection = {
  id: string;
  canvas_id: string;
  from_card_id: string;
  to_card_id: string;
  label: string;
  created_by: string;
  created_at: string;
};

// A word in the cloud with computed display properties
type CloudWord = {
  id: string;
  text: string;
  size: number;       // font size in px
  color: string;      // from WORD_COLORS palette
  x: number;          // % from left
  y: number;          // % from top
  rotation: number;   // slight tilt in degrees
  opacity: number;
};

// ============================================================
// CONSTANTS
// ← CHANGE users here if more are added later
// ============================================================

const USERS = ["krrish", "benaka"] as const;

// Word cloud color palette — muted but visible on dark bg
// ← CHANGE or ADD colors to adjust the word cloud palette
const WORD_COLORS = [
  "#e8e8e8",   // near white
  "#ff3c00",   // accent orange
  "#3b82f6",   // blue
  "#22c55e",   // green
  "#a855f7",   // purple
  "#eab308",   // yellow
  "#ec4899",   // pink
  "#14b8a6",   // teal
  "#fb923c",   // warm orange
  "#94a3b8",   // slate
];

// Card color options for mind map cards
// ← CHANGE to adjust card accent colors
const CARD_COLORS = [
  "#ff3c00", "#3b82f6", "#22c55e",
  "#a855f7", "#eab308", "#ec4899",
];

const mono: React.CSSProperties = {
  fontFamily: "'Space Mono', monospace",
};

// ============================================================
// HELPERS
// ============================================================

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// Seeded random — same word always gets same properties
// This prevents words jumping around on re-render
function seededRandom(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash) + seed.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash % 1000) / 1000;
}

// ============================================================
// MAIN EXPORT — CANVAS PAGE (home screen)
// Shows list of canvases, create button, type picker
// ============================================================

export default function CanvasPage({
  myUserId,
  onClose,
}: {
  myUserId: string;
  onClose: () => void;
}) {
  // ── STATE ────────────────────────────────────────────────
  const [canvases, setCanvases] = useState<Canvas[]>([]);
  const [activeCanvas, setActiveCanvas] = useState<Canvas | null>(null);
  const [showTypePicker, setShowTypePicker] = useState(false);
  const [creatingTitle, setCreatingTitle] = useState("");
  const [pickedType, setPickedType] = useState<CanvasType | null>(null);

  // ── FETCH ON MOUNT ───────────────────────────────────────
  useEffect(() => {
    fetchCanvases();
  }, []);

  // ── REALTIME ─────────────────────────────────────────────
  useEffect(() => {
    const channel = supabase
      .channel("canvases-realtime")

      .on("postgres_changes", { event: "INSERT", schema: "public", table: "canvases" }, (p) => {
        const c = p.new as Canvas;
        // Guard: skip if already in state (optimistic insert)
        setCanvases((prev) => prev.find((x) => x.id === c.id) ? prev : [c, ...prev]);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "canvases" }, (p) => {
        const c = p.new as Canvas;
        setCanvases((prev) => prev.map((x) => x.id === c.id ? c : x));
        // Keep active canvas meta in sync
        setActiveCanvas((prev) => prev?.id === c.id ? c : prev);
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "canvases" }, (p) => {
        const deleted = p.old as { id: string };
        setCanvases((prev) => prev.filter((x) => x.id !== deleted.id));
        setActiveCanvas((prev) => prev?.id === deleted.id ? null : prev);
      })

      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, []);

  // ── FETCH ────────────────────────────────────────────────
  async function fetchCanvases() {
    const { data } = await supabase
      .from("canvases")
      .select("*")
      .order("created_at", { ascending: false });
    if (data) setCanvases(data as Canvas[]);
  }

  // ── CREATE CANVAS ────────────────────────────────────────
  async function createCanvas() {
    if (!pickedType) return;
    const title = creatingTitle.trim() || (pickedType === "short" ? "New Word Cloud" : "New Mind Map");

    const { data } = await supabase
      .from("canvases")
      .insert({
        created_by: myUserId,
        title,
        type: pickedType,
        is_private: false,
        editors: [myUserId], // creator is always an editor
      })
      .select()
      .single();

    if (data) {
      // Optimistic: add to list immediately
      setCanvases((prev) => prev.find((x) => x.id === (data as Canvas).id) ? prev : [data as Canvas, ...prev]);
      setActiveCanvas(data as Canvas);
    }

    // Reset picker state
    setShowTypePicker(false);
    setCreatingTitle("");
    setPickedType(null);
  }

  // ── DELETE CANVAS ────────────────────────────────────────
  async function deleteCanvas(id: string) {
    setCanvases((prev) => prev.filter((c) => c.id !== id));
    await supabase.from("canvases").delete().eq("id", id);
  }

  // ── UPDATE CANVAS META ───────────────────────────────────
  // Used for toggling private, toggling editors
  async function updateCanvas(id: string, patch: Partial<Canvas>) {
    setCanvases((prev) => prev.map((c) => c.id === id ? { ...c, ...patch } : c));
    setActiveCanvas((prev) => prev?.id === id ? { ...prev, ...patch } : prev);
    await supabase.from("canvases").update(patch).eq("id", id);
  }

  // ── RENDER ───────────────────────────────────────────────
  const isMobile = useIsMobile();
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 24 }}
      transition={{ type: "spring", stiffness: 260, damping: 28 }}
      style={{ position: "relative", zIndex: 10, minHeight: "100vh" }}
    >
      <AnimatePresence mode="wait">

        {/* ── ACTIVE CANVAS VIEW ── */}
        {activeCanvas ? (
          activeCanvas.type === "short" ? (
            <ShortCanvas
              key={activeCanvas.id}
              canvas={activeCanvas}
              myUserId={myUserId}
              onClose={() => setActiveCanvas(null)}
              onUpdate={(patch) => updateCanvas(activeCanvas.id, patch)}
            />
          ) : (
            <LongCanvas
              key={activeCanvas.id}
              canvas={activeCanvas}
              myUserId={myUserId}
              onClose={() => setActiveCanvas(null)}
              onUpdate={(patch) => updateCanvas(activeCanvas.id, patch)}
            />
          )
        ) : (

          /* ── HOME SCREEN ── */
          <motion.div
            key="home"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            style={{ maxWidth: 1100, margin: "0 auto", padding: isMobile ? "32px 20px" : "56px 48px" }}
          >

            {/* ── HEADER ── */}
            <div style={{ marginBottom: 48 }}>
              <button
                onClick={onClose}
                style={{
                  ...mono, fontSize: 11, letterSpacing: "0.3em", color: "#aaa",
                  background: "transparent", border: "1px solid #2a2a2a",
                  cursor: "pointer", padding: "6px 14px", marginBottom: 24,
                  textTransform: "uppercase", display: "block",
                }}
                onMouseEnter={(e) => { e.currentTarget.style.color = "#ff3c00"; e.currentTarget.style.borderColor = "#ff3c00"; }}
                onMouseLeave={(e) => { e.currentTarget.style.color = "#aaa"; e.currentTarget.style.borderColor = "#2a2a2a"; }}
              >
                ← BACK
              </button>

              <div style={{ display: "flex", alignItems: isMobile ? "flex-start" : "flex-end", flexDirection: isMobile ? "column" : "row", justifyContent: "space-between", gap: isMobile ? 16 : 0 }}>
                <div>
                  <h1 style={{
                    fontFamily: "'Bebas Neue', sans-serif",
                    fontSize: "clamp(3rem, 7vw, 5.5rem)",
                    letterSpacing: "0.04em", lineHeight: 0.95,
                    color: "#e8e8e8", margin: 0,
                  }}>
                    CANVAS
                  </h1>
                  <p style={{ ...mono, fontSize: 11, letterSpacing: "0.3em", color: "#555", marginTop: 8, textTransform: "uppercase" }}>
                    {canvases.length} canvas{canvases.length !== 1 ? "es" : ""}
                  </p>
                </div>

                {/* Create button */}
                <button
                  onClick={() => setShowTypePicker(true)}
                  style={{
                    ...mono, fontSize: 11, letterSpacing: "0.2em",
                    color: "#000", background: "#ff3c00",
                    border: "none", padding: "10px 20px",
                    cursor: "pointer", textTransform: "uppercase",
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.opacity = "0.85"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.opacity = "1"; }}
                >
                  + NEW CANVAS
                </button>
              </div>
            </div>

            <div style={{ height: 1, background: "#111", marginBottom: 40 }} />

            {/* ── CANVAS LIST ── */}
            {canvases.length === 0 ? (
              // Empty state — blinking prompt
              <motion.p
                animate={{ opacity: [0.6, 0.15, 0.6] }}
                transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
                style={{
                  ...mono, fontSize: 13, letterSpacing: "0.25em",
                  color: "#ccc", textAlign: "center",
                  padding: "100px 0", textTransform: "uppercase",
                }}
              >
                — nothing here yet. create a new canvas to begin —
              </motion.p>
            ) : (
              <div style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                gap: 16,
              }}>
                <AnimatePresence>
                  {canvases.map((canvas) => (
                    <CanvasCard
                      key={canvas.id}
                      canvas={canvas}
                      myUserId={myUserId}
                      onClick={() => setActiveCanvas(canvas)}
                      onDelete={() => deleteCanvas(canvas.id)}
                      onUpdate={(patch) => updateCanvas(canvas.id, patch)}
                    />
                  ))}
                </AnimatePresence>
              </div>
            )}

          </motion.div>
        )}
      </AnimatePresence>

      {/* ── TYPE PICKER MODAL ── */}
      <AnimatePresence>
        {showTypePicker && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowTypePicker(false)}
            style={{
              position: "fixed", inset: 0, zIndex: 400,
              background: "rgba(0,0,0,0.88)",
              display: "flex", alignItems: "center", justifyContent: "center",
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "100%", maxWidth: 480,
                background: "#0d0d0d", border: "1px solid #222",
                padding: 40,
              }}
            >
              <h2 style={{
                fontFamily: "'Bebas Neue', sans-serif",
                fontSize: "2rem", letterSpacing: "0.1em",
                color: "#ff3c00", margin: "0 0 28px",
              }}>
                NEW CANVAS
              </h2>

              {/* Title input */}
              <input
                placeholder="Canvas title (optional)..."
                value={creatingTitle}
                onChange={(e) => setCreatingTitle(e.target.value)}
                style={{
                  display: "block", width: "100%",
                  background: "#000", border: "1px solid #222",
                  color: "#e8e8e8", ...mono, fontSize: 12,
                  outline: "none", padding: "10px 14px",
                  marginBottom: 28, boxSizing: "border-box",
                }}
                onFocus={(e) => (e.target.style.borderColor = "#ff3c00")}
                onBlur={(e) => (e.target.style.borderColor = "#222")}
              />

              {/* Type options */}
              <p style={{ ...mono, fontSize: 9, letterSpacing: "0.3em", color: "#555", marginBottom: 14, textTransform: "uppercase" }}>
                Choose type
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 28 }}>
                {([
                  { type: "short" as CanvasType, icon: "◈", label: "SHORT-FORM", desc: "Word cloud · ephemeral" },
                  { type: "long" as CanvasType, icon: "◉", label: "LONG-FORM", desc: "Mind map · persistent" },
                ] as { type: CanvasType; icon: string; label: string; desc: string }[]).map(({ type, icon, label, desc }) => (
                  <div
                    key={type}
                    onClick={() => setPickedType(type)}
                    style={{
                      padding: 20, cursor: "pointer",
                      border: `1px solid ${pickedType === type ? "#ff3c00" : "#1e1e1e"}`,
                      background: pickedType === type ? "rgba(255,60,0,0.06)" : "transparent",
                      transition: "all 0.2s",
                    }}
                    onMouseEnter={(e) => { if (pickedType !== type) e.currentTarget.style.borderColor = "#333"; }}
                    onMouseLeave={(e) => { if (pickedType !== type) e.currentTarget.style.borderColor = "#1e1e1e"; }}
                  >
                    <p style={{ fontSize: 18, margin: "0 0 8px", color: pickedType === type ? "#ff3c00" : "#555" }}>{icon}</p>
                    <p style={{ ...mono, fontSize: 11, letterSpacing: "0.15em", color: pickedType === type ? "#e8e8e8" : "#666", margin: "0 0 4px", textTransform: "uppercase" }}>{label}</p>
                    <p style={{ ...mono, fontSize: 9, color: "#444", margin: 0 }}>{desc}</p>
                  </div>
                ))}
              </div>

              {/* Create button */}
              <button
                onClick={createCanvas}
                disabled={!pickedType}
                style={{
                  width: "100%", padding: "12px 0",
                  background: pickedType ? "#ff3c00" : "#111",
                  color: pickedType ? "#000" : "#333",
                  border: "none", ...mono, fontSize: 11,
                  letterSpacing: "0.3em", textTransform: "uppercase",
                  cursor: pickedType ? "pointer" : "not-allowed",
                  transition: "all 0.2s",
                }}
              >
                CREATE →
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
// ============================================================
// END CANVAS PAGE
// ============================================================


// ============================================================
// CANVAS CARD (home screen list item)
// Shows type, title, created-by, privacy status,
// editor toggles, delete button
// ============================================================
function CanvasCard({
  canvas, myUserId, onClick, onDelete, onUpdate,
}: {
  canvas: Canvas;
  myUserId: string;
  onClick: () => void;
  onDelete: () => void;
  onUpdate: (patch: Partial<Canvas>) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const isMobile = useIsMobile();
  const isOwn = canvas.created_by === myUserId;

  // Toggle editor access for a user
  function toggleEditor(user: string) {
    const has = canvas.editors.includes(user);
    // Creator can never be removed
    if (has && user === canvas.created_by) return;
    const next = has
      ? canvas.editors.filter((e) => e !== user)
      : [...canvas.editors, user];
    onUpdate({ editors: next });
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        background: "#080808",
        border: `1px solid ${hovered ? "#2a2a2a" : "#141414"}`,
        transition: "border-color 0.2s",
        position: "relative",
      }}
    >
      {/* Type indicator strip — top */}
      <div style={{
        height: 2,
        background: canvas.type === "short" ? "#a855f7" : "#3b82f6",
        boxShadow: `0 0 10px ${canvas.type === "short" ? "#a855f744" : "#3b82f644"}`,
      }} />

      <div style={{ padding: 22 }}>

        {/* Type badge + private badge */}
        <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          <span style={{
            ...mono, fontSize: 9, letterSpacing: "0.2em",
            color: canvas.type === "short" ? "#a855f7" : "#3b82f6",
            border: `1px solid ${canvas.type === "short" ? "#a855f744" : "#3b82f644"}`,
            padding: "2px 8px", textTransform: "uppercase",
          }}>
            {canvas.type === "short" ? "WORD CLOUD" : "MIND MAP"}
          </span>
          {canvas.is_private && (
            <span style={{
              ...mono, fontSize: 9, letterSpacing: "0.2em",
              color: "#555", border: "1px solid #222",
              padding: "2px 8px", textTransform: "uppercase",
            }}>
              PRIVATE
            </span>
          )}
        </div>

        {/* Title */}
        <p
          onClick={onClick}
          style={{
            ...mono, fontSize: 14, color: "#e8e8e8",
            margin: "0 0 16px", cursor: "pointer",
            lineHeight: 1.3,
          }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "#e8e8e8")}
        >
          {canvas.title}
        </p>

        {/* Editor toggles — own canvas only */}
        {isOwn && (
          <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
            {USERS.map((user) => {
              const isEditor = canvas.editors.includes(user);
              const isCreator = user === canvas.created_by;
              return (
                <div
                  key={user}
                  onClick={(e) => { e.stopPropagation(); toggleEditor(user); }}
                  title={isCreator ? "Creator — always editor" : (isEditor ? "Remove editor access" : "Grant editor access")}
                  style={{
                    ...mono, fontSize: 9, letterSpacing: "0.15em",
                    color: isEditor ? "#000" : "#444",
                    background: isEditor ? "#ff3c00" : "transparent",
                    border: `1px solid ${isEditor ? "#ff3c00" : "#222"}`,
                    padding: "2px 8px", textTransform: "uppercase",
                    cursor: isCreator ? "default" : "pointer",
                    transition: "all 0.15s",
                    opacity: isCreator ? 0.6 : 1,
                  }}
                >
                  {user}
                </div>
              );
            })}
          </div>
        )}

        {/* Bottom row: meta + actions */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <p style={{ ...mono, fontSize: 9, color: "#444", margin: 0 }}>
            {timeAgo(canvas.created_at)}
          </p>

          <div style={{ display: "flex", gap: 8 }}>
            {/* Private toggle — own canvas only */}
            {isOwn && (
              <button
                onClick={(e) => { e.stopPropagation(); onUpdate({ is_private: !canvas.is_private }); }}
                style={{
                  ...mono, fontSize: 8, letterSpacing: "0.15em",
                  color: canvas.is_private ? "#ff3c00" : "#555",
                  background: "transparent",
                  border: `1px solid ${canvas.is_private ? "#ff3c0044" : "#1e1e1e"}`,
                  padding: "2px 8px", cursor: "pointer",
                  textTransform: "uppercase", transition: "all 0.15s",
                }}
              >
                {canvas.is_private ? "PRIVATE" : "PUBLIC"}
              </button>
            )}

            {/* Delete — own canvas only */}
            {isOwn && (
              <AnimatePresence>
                {(hovered || isMobile) && (
                  <motion.button
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={(e) => { e.stopPropagation(); onDelete(); }}
                    style={{
                      background: "transparent", border: "none",
                      color: "#444", cursor: "pointer",
                      ...mono, fontSize: 11, padding: "0 2px",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
                    onMouseLeave={(e) => (e.currentTarget.style.color = "#444")}
                  >
                    ✕
                  </motion.button>
                )}
              </AnimatePresence>
            )}
          </div>
        </div>

      </div>
    </motion.div>
  );
}
// ============================================================
// END CANVAS CARD
// ============================================================


// ============================================================
// SHORT CANVAS — WORD CLOUD
// User types words into a command bar at the bottom.
// Each word appears on the canvas with random-but-seeded
// position, size, color, and slight rotation.
// NOT persisted — clears when you navigate away.
// ============================================================
function ShortCanvas({
  canvas, myUserId, onClose, onUpdate,
}: {
  canvas: Canvas;
  myUserId: string;
  onClose: () => void;
  onUpdate: (patch: Partial<Canvas>) => void;
}) {
  // ── STATE ────────────────────────────────────────────────
  const [words, setWords] = useState<CloudWord[]>([]);
  const [input, setInput] = useState("");
  const [showMeta, setShowMeta] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const canEdit = canvas.editors.includes(myUserId);
  const isMobile = useIsMobile();

  // Auto-focus input on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // ============================================================
  // ADD WORD — Spiral placement algorithm
  // Words are placed by spiraling outward from canvas center.
  // Each candidate position is checked against all existing
  // words for overlap before being accepted.
  // If no valid position is found, the word is rejected.
  // ============================================================
  function addWord() {
    const text = input.trim();
    if (!text) return;

    // ── WORD DISPLAY PROPERTIES ────────────────────────────
    // Count existing occurrences to scale size (more = bigger)
    const count = words.filter(
      (w) => w.text.toLowerCase() === text.toLowerCase()
    ).length + 1;

    // Seeded values so same word always gets same color/rotation
    // ← TWEAK: change WORD_COLORS array at top of file to adjust palette
    const seed = text.toLowerCase();
    const r3 = seededRandom(seed + "color");
    const r4 = seededRandom(seed + "rot");
    const r5 = seededRandom(seed + words.length + "opacity");

    // ← TWEAK: adjust base size (14), scale factor (10), max (72)
    const fontSize = Math.min(14 + (count * 10) + (seededRandom(seed + "size") * 20), 72);
    const color = WORD_COLORS[Math.floor(r3 * WORD_COLORS.length)];
    // ← TWEAK: rotation range — currently -15 to +15 degrees
    const rotation = (r4 - 0.5) * 30;
    const opacity = 0.7 + (r5 * 0.3);

    // ── BOUNDING BOX ESTIMATION ────────────────────────────
    // We can't measure real DOM size here, so we estimate:
    // Bebas Neue is roughly 0.6× width-to-height ratio per char
    // ← TWEAK: adjust charWidthRatio if words still overlap too much
    const charWidthRatio = 0.62;
    const wordWidthPx = text.length * fontSize * charWidthRatio;
    const wordHeightPx = fontSize * 1.2;

    // ── CANVAS DIMENSIONS ─────────────────────────────────
    // We work in pixels using the canvas container ref.
    // Falls back to window size if ref not available.
    const containerEl = document.querySelector("[data-wordcloud-canvas]");
    const canvasW = containerEl ? containerEl.clientWidth : window.innerWidth;
    const canvasH = containerEl ? containerEl.clientHeight : window.innerHeight;

    // ── PADDING ────────────────────────────────────────────
    // Minimum gap between word bounding boxes in pixels
    // ← TWEAK: increase for more breathing room between words
    const PADDING = 12;

    // ── SPIRAL PARAMETERS ─────────────────────────────────
    // Archimedean spiral: r = a * theta
    // ← TWEAK: STEP controls how fast we spiral out (smaller = denser search)
    // ← TWEAK: MAX_ATTEMPTS controls how hard we try before rejecting
    const STEP = 0.25;
    const MAX_ATTEMPTS = 800;

    // Start from canvas center (in px)
    const centerX = canvasW / 2;
    const centerY = canvasH / 2;

    // ── COLLISION CHECK HELPER ─────────────────────────────
    // Returns true if the candidate box overlaps any existing word box
    // All values in px, accounting for rotation via a circular proxy
    function overlaps(cx: number, cy: number): boolean {
      for (const w of words) {
        // Estimate existing word's box the same way
        const wWidthPx = w.text.length * w.size * charWidthRatio;
        const wHeightPx = w.size * 1.2;

        // Convert existing word's % position back to px
        const wCx = (w.x / 100) * canvasW + wWidthPx / 2;
        const wCy = (w.y / 100) * canvasH + wHeightPx / 2;

        // AABB overlap check with padding
        const overlapX = Math.abs(cx - wCx) < (wordWidthPx + wWidthPx) / 2 + PADDING;
        const overlapY = Math.abs(cy - wCy) < (wordHeightPx + wHeightPx) / 2 + PADDING;

        if (overlapX && overlapY) return true;
      }
      return false;
    }

    // ── EDGE BOUNDS CHECK ─────────────────────────────────
    // Returns true if the word box fits within canvas edges
    function inBounds(cx: number, cy: number): boolean {
      const margin = PADDING;
      return (
        cx - wordWidthPx / 2 > margin &&
        cx + wordWidthPx / 2 < canvasW - margin &&
        cy - wordHeightPx / 2 > margin &&
        cy + wordHeightPx / 2 < canvasH - margin
      );
    }

    // ── SPIRAL SEARCH ─────────────────────────────────────
    // Walk the spiral until we find a valid non-overlapping spot
    let placed = false;
    let finalX = 50; // fallback % (unused if rejected)
    let finalY = 50;

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const angle = STEP * i;
      // ← TWEAK: spread (4) controls how quickly spiral expands outward
      const radius = 4 * angle;

      const candidatePxX = centerX + radius * Math.cos(angle);
      const candidatePxY = centerY + radius * Math.sin(angle);

      if (!inBounds(candidatePxX, candidatePxY)) continue;
      if (overlaps(candidatePxX, candidatePxY)) continue;

      // Valid spot found — convert px back to %
      // We store top-left corner of the word box as the position
      finalX = ((candidatePxX - wordWidthPx / 2) / canvasW) * 100;
      finalY = ((candidatePxY - wordHeightPx / 2) / canvasH) * 100;
      placed = true;
      break;
    }

    // ── REJECT IF NO SPACE ────────────────────────────────
    // ← TWEAK: change the alert message or swap for a toast notification
    if (!placed) {
      alert("Canvas is full — clear some words to add more.");
      return;
    }

    // ── BUILD & APPEND WORD ───────────────────────────────
    const newWord: CloudWord = {
      id: `${seed}-${Date.now()}`,
      text,
      size: fontSize,
      color,
      x: finalX,
      y: finalY,
      rotation,
      opacity,
    };

    setWords((prev) => [...prev, newWord]);
    setInput("");
  }
  // ============================================================
  // END ADD WORD
  // ============================================================

  // ── CLEAR ────────────────────────────────────────────────
  function clearCanvas() {
    setWords([]);
    inputRef.current?.focus();
  }

  // ── RENDER ───────────────────────────────────────────────
  return (
    <motion.div
      key="short-canvas"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      style={{
        position: "fixed", inset: 0, zIndex: 20,
        background: "#000",
        display: "flex", flexDirection: "column",
      }}
    >
      {/* ── TOP BAR ── */}
      <div style={{
        display: "flex", alignItems: "center",
        justifyContent: "space-between",
        padding: isMobile ? "12px 16px" : "16px 28px",
        borderBottom: "1px solid #111",
        flexShrink: 0, zIndex: 10,
        background: "#000",
        flexWrap: isMobile ? "wrap" : "nowrap",
        gap: isMobile ? 8 : 0,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <button
            onClick={onClose}
            style={{
              ...mono, fontSize: 10, letterSpacing: "0.3em", color: "#666",
              background: "transparent", border: "1px solid #1e1e1e",
              cursor: "pointer", padding: "5px 12px", textTransform: "uppercase",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "#ff3c00"; e.currentTarget.style.borderColor = "#ff3c00"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "#666"; e.currentTarget.style.borderColor = "#1e1e1e"; }}
          >
            ← CANVAS
          </button>
          <span style={{
            fontFamily: "'Bebas Neue', sans-serif",
            fontSize: "1.4rem", letterSpacing: "0.08em", color: "#e8e8e8",
          }}>
            {canvas.title}
          </span>
          <span style={{
            ...mono, fontSize: 9, letterSpacing: "0.2em",
            color: "#a855f7", border: "1px solid #a855f744",
            padding: "2px 8px", textTransform: "uppercase",
          }}>
            WORD CLOUD
          </span>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {/* Word count */}
          <span style={{ ...mono, fontSize: 10, color: "#444", letterSpacing: "0.15em" }}>
            {words.length} word{words.length !== 1 ? "s" : ""}
          </span>

          {/* Clear button */}
          {words.length > 0 && (
            <button
              onClick={clearCanvas}
              style={{
                ...mono, fontSize: 9, letterSpacing: "0.2em",
                color: "#555", background: "transparent",
                border: "1px solid #1e1e1e", padding: "5px 12px",
                cursor: "pointer", textTransform: "uppercase",
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = "#ff3c00"; e.currentTarget.style.borderColor = "#ff3c00"; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = "#555"; e.currentTarget.style.borderColor = "#1e1e1e"; }}
            >
              CLEAR
            </button>
          )}

          {/* Meta toggle (private / editors) */}
          <button
            onClick={() => setShowMeta((v) => !v)}
            style={{
              ...mono, fontSize: 9, letterSpacing: "0.2em",
              color: showMeta ? "#ff3c00" : "#555",
              background: "transparent",
              border: `1px solid ${showMeta ? "#ff3c0044" : "#1e1e1e"}`,
              padding: "5px 12px", cursor: "pointer", textTransform: "uppercase",
            }}
          >
            ⊟ SETTINGS
          </button>
        </div>
      </div>

      {/* ── SETTINGS PANEL (slides down) ── */}
      <AnimatePresence>
        {showMeta && (
          <CanvasSettingsBar
            canvas={canvas}
            myUserId={myUserId}
            onUpdate={onUpdate}
          />
        )}
      </AnimatePresence>

      {/* ── WORD CLOUD CANVAS AREA ── */}
      <div data-wordcloud-canvas style={{ flex: 1, position: "relative", overflow: "hidden" }}>
        {/* Empty hint */}
        {words.length === 0 && (
          <motion.p
            animate={{ opacity: [0.4, 0.1, 0.4] }}
            transition={{ duration: 2.5, repeat: Infinity }}
            style={{
              position: "absolute", inset: 0,
              display: "flex", alignItems: "center", justifyContent: "center",
              ...mono, fontSize: 13, letterSpacing: "0.3em",
              color: "#ccc", textTransform: "uppercase",
              pointerEvents: "none",
            }}
          >
            — type a word below and press enter —
          </motion.p>
        )}

        {/* Words rendered at absolute positions */}
        <AnimatePresence>
          {words.map((word) => (
            <motion.span
              key={word.id}
              initial={{ opacity: 0, scale: 0.4 }}
              animate={{ opacity: word.opacity, scale: 1 }}
              exit={{ opacity: 0, scale: 0.4 }}
              transition={{ type: "spring", stiffness: 300, damping: 20 }}
              style={{
                position: "absolute",
                left: `${word.x}%`,
                top: `${word.y}%`,
                fontSize: word.size,
                color: word.color,
                fontFamily: "'Bebas Neue', sans-serif",
                letterSpacing: "0.04em",
                transform: `rotate(${word.rotation}deg)`,
                pointerEvents: "none",
                userSelect: "none",
                whiteSpace: "nowrap",
                // Subtle glow matching word color
                textShadow: `0 0 20px ${word.color}33`,
              }}
            >
              {word.text}
            </motion.span>
          ))}
        </AnimatePresence>
      </div>

      {/* ── COMMAND BAR ── */}
      {/* IDE-style input pinned to bottom */}
      <div style={{
        flexShrink: 0,
        borderTop: "1px solid #111",
        background: "#050505",
        padding: "0 0 0 0",
      }}>
        {/* Bar chrome */}
        <div style={{
          display: "flex", alignItems: "center",
          borderBottom: "1px solid #0d0d0d",
          padding: "4px 16px",
        }}>
          <span style={{ ...mono, fontSize: 8, letterSpacing: "0.2em", color: "#222", textTransform: "uppercase" }}>
            word cloud · {canvas.title}
          </span>
          <span style={{ ...mono, fontSize: 8, color: "#222", marginLeft: "auto" }}>
            {canEdit ? "editor" : "read only"}
          </span>
        </div>

        {/* Input row */}
        <div style={{ display: "flex", alignItems: "center", padding: "10px 16px", gap: 12 }}>
          {/* Prompt symbol */}
          <span style={{
            ...mono, fontSize: 14, color: "#ff3c00",
            flexShrink: 0, userSelect: "none",
          }}>
            &gt;_
          </span>

          <input
            ref={inputRef}
            value={input}
            onChange={(e) => {
              // Only allow single words — no spaces
              const val = e.target.value.replace(/\s/g, "");
              setInput(val);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                if (canEdit) addWord();
              }
            }}
            placeholder={canEdit ? "type a word, press enter..." : "read only — request editor access"}
            disabled={!canEdit}
            style={{
              flex: 1, background: "transparent",
              border: "none", outline: "none",
              color: "#e8e8e8", ...mono, fontSize: 14,
              caretColor: "#ff3c00",
            }}
          />

          {/* Enter hint */}
          <span style={{ ...mono, fontSize: 9, color: "#222", flexShrink: 0 }}>
            ENTER ↵
          </span>
        </div>
      </div>

    </motion.div>
  );
}
// ============================================================
// END SHORT CANVAS
// ============================================================


// ============================================================
// LONG CANVAS — MIND MAP
// Drag-and-drop cards on a free canvas.
// Cards can be connected with labeled arrows.
// Positions are saved to Supabase in real time.
// ============================================================
function LongCanvas({
  canvas, myUserId, onClose, onUpdate,
}: {
  canvas: Canvas;
  myUserId: string;
  onClose: () => void;
  onUpdate: (patch: Partial<Canvas>) => void;
}) {
  // ── STATE ────────────────────────────────────────────────
  const [cards, setCards] = useState<CanvasCard[]>([]);
  const [connections, setConnections] = useState<CanvasConnection[]>([]);
  const [showMeta, setShowMeta] = useState(false);
  // Connecting mode: id of the card we're drawing a line FROM
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null);
  // Label input for new connection
  const [pendingLabel, setPendingLabel] = useState("");
  const [showLabelFor, setShowLabelFor] = useState<{ from: string; to: string } | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const canEdit = canvas.editors.includes(myUserId);
  const isMobile = useIsMobile();

  // ── FETCH ON MOUNT ───────────────────────────────────────
  useEffect(() => {
    fetchCards();
    fetchConnections();
  }, [canvas.id]);

  // ── REALTIME ─────────────────────────────────────────────
  useEffect(() => {
    const channel = supabase
      .channel(`long-canvas-${canvas.id}`)

      // Cards
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "canvas_cards",
        filter: `canvas_id=eq.${canvas.id}`
      }, (p) => {
        const c = p.new as CanvasCard;
        // Guard against double-fire
        setCards((prev) => prev.find((x) => x.id === c.id) ? prev : [...prev, c]);
      })
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "canvas_cards",
        filter: `canvas_id=eq.${canvas.id}`
      }, (p) => {
        const c = p.new as CanvasCard;
        setCards((prev) => prev.map((x) => x.id === c.id ? c : x));
      })
      .on("postgres_changes", {
        event: "DELETE", schema: "public", table: "canvas_cards",
        filter: `canvas_id=eq.${canvas.id}`
      }, (p) => {
        const deleted = p.old as { id: string };
        setCards((prev) => prev.filter((x) => x.id !== deleted.id));
        // Remove any connections that referenced this card
        setConnections((prev) => prev.filter(
          (c) => c.from_card_id !== deleted.id && c.to_card_id !== deleted.id
        ));
      })

      // Connections
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "canvas_connections",
        filter: `canvas_id=eq.${canvas.id}`
      }, (p) => {
        const c = p.new as CanvasConnection;
        setConnections((prev) => prev.find((x) => x.id === c.id) ? prev : [...prev, c]);
      })
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "canvas_connections",
        filter: `canvas_id=eq.${canvas.id}`
      }, (p) => {
        const c = p.new as CanvasConnection;
        setConnections((prev) => prev.map((x) => x.id === c.id ? c : x));
      })
      .on("postgres_changes", {
        event: "DELETE", schema: "public", table: "canvas_connections",
        filter: `canvas_id=eq.${canvas.id}`
      }, (p) => {
        const deleted = p.old as { id: string };
        setConnections((prev) => prev.filter((x) => x.id !== deleted.id));
      })

      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [canvas.id]);

  // ── FETCH FUNCTIONS ──────────────────────────────────────

  async function fetchCards() {
    const { data } = await supabase
      .from("canvas_cards")
      .select("*")
      .eq("canvas_id", canvas.id);
    if (data) setCards(data as CanvasCard[]);
  }

  async function fetchConnections() {
    const { data } = await supabase
      .from("canvas_connections")
      .select("*")
      .eq("canvas_id", canvas.id);
    if (data) setConnections(data as CanvasConnection[]);
  }

  // ── ADD CARD ─────────────────────────────────────────────
  async function addCard() {
    if (!canEdit) return;
    // Place new cards offset from each other
    const offset = cards.length * 20;

    const { data } = await supabase
      .from("canvas_cards")
      .insert({
        canvas_id: canvas.id,
        content: "",
        x: 120 + offset,
        y: 100 + offset,
        width: 260,
        created_by: myUserId,
      })
      .select()
      .single();

    if (data) {
      setCards((prev) => prev.find((x) => x.id === (data as CanvasCard).id) ? prev : [...prev, data as CanvasCard]);
    }
  }

  // ── DELETE CARD ──────────────────────────────────────────
  async function deleteCard(id: string) {
    setCards((prev) => prev.filter((c) => c.id !== id));
    setConnections((prev) => prev.filter(
      (c) => c.from_card_id !== id && c.to_card_id !== id
    ));
    // DB cascade will handle connections automatically
    await supabase.from("canvas_cards").delete().eq("id", id);
  }

  // ── UPDATE CARD POSITION (called while dragging ends) ────
  async function updateCardPosition(id: string, x: number, y: number) {
    setCards((prev) => prev.map((c) => c.id === id ? { ...c, x, y } : c));
    await supabase.from("canvas_cards").update({ x, y }).eq("id", id);
  }

  // ── UPDATE CARD CONTENT ──────────────────────────────────
  async function updateCardContent(id: string, content: string) {
    setCards((prev) => prev.map((c) => c.id === id ? { ...c, content } : c));
    await supabase.from("canvas_cards").update({ content }).eq("id", id);
  }

  // ── CONNECT CARDS ─────────────────────────────────────────
  // Two-step: click first card (sets connectingFrom),
  // click second card (opens label prompt, then saves)
  function handleCardConnectClick(cardId: string) {
    if (!connectingFrom) {
      // Step 1: select the source card
      setConnectingFrom(cardId);
    } else if (connectingFrom === cardId) {
      // Clicked same card — cancel
      setConnectingFrom(null);
    } else {
      // Step 2: show label prompt before saving
      setShowLabelFor({ from: connectingFrom, to: cardId });
      setConnectingFrom(null);
    }
  }

  async function saveConnection(label: string) {
    if (!showLabelFor) return;
    const { from, to } = showLabelFor;

    // Prevent duplicate connections
    const exists = connections.find(
      (c) => c.from_card_id === from && c.to_card_id === to
    );
    if (exists) { setShowLabelFor(null); setPendingLabel(""); return; }

    const { data } = await supabase
      .from("canvas_connections")
      .insert({
        canvas_id: canvas.id,
        from_card_id: from,
        to_card_id: to,
        label,
        created_by: myUserId,
      })
      .select()
      .single();

    if (data) {
      setConnections((prev) => prev.find((x) => x.id === (data as CanvasConnection).id) ? prev : [...prev, data as CanvasConnection]);
    }

    setShowLabelFor(null);
    setPendingLabel("");
  }

  // ── DELETE CONNECTION ────────────────────────────────────
  async function deleteConnection(id: string) {
    setConnections((prev) => prev.filter((c) => c.id !== id));
    await supabase.from("canvas_connections").delete().eq("id", id);
  }

  // ── RENDER ───────────────────────────────────────────────
  return (
    <motion.div
      key="long-canvas"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      style={{
        position: "fixed", inset: 0, zIndex: 20,
        background: "#000",
        display: "flex", flexDirection: "column",
      }}
    >
      {/* ── TOP BAR ── */}
      <div style={{
        display: "flex", alignItems: "center",
        justifyContent: "space-between",
        padding: isMobile ? "12px 16px" : "16px 28px",
        borderBottom: "1px solid #111",
        flexShrink: 0, background: "#000", zIndex: 10,
        flexWrap: isMobile ? "wrap" : "nowrap",
        gap: isMobile ? 8 : 0,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <button
            onClick={onClose}
            style={{
              ...mono, fontSize: 10, letterSpacing: "0.3em", color: "#666",
              background: "transparent", border: "1px solid #1e1e1e",
              cursor: "pointer", padding: "5px 12px", textTransform: "uppercase",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "#ff3c00"; e.currentTarget.style.borderColor = "#ff3c00"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "#666"; e.currentTarget.style.borderColor = "#1e1e1e"; }}
          >
            ← CANVAS
          </button>
          <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: "1.4rem", letterSpacing: "0.08em", color: "#e8e8e8" }}>
            {canvas.title}
          </span>
          <span style={{
            ...mono, fontSize: 9, letterSpacing: "0.2em",
            color: "#3b82f6", border: "1px solid #3b82f644",
            padding: "2px 8px", textTransform: "uppercase",
          }}>
            MIND MAP
          </span>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {/* Connect mode indicator */}
          {connectingFrom && (
            <motion.span
              animate={{ opacity: [1, 0.4, 1] }}
              transition={{ duration: 1, repeat: Infinity }}
              style={{ ...mono, fontSize: 10, color: "#ff3c00", letterSpacing: "0.15em" }}
            >
              SELECT TARGET CARD →
            </motion.span>
          )}

          {/* Connect mode toggle */}
          {canEdit && (
            <button
              onClick={() => setConnectingFrom(connectingFrom ? null : "")}
              style={{
                ...mono, fontSize: 9, letterSpacing: "0.2em",
                color: connectingFrom !== null ? "#ff3c00" : "#555",
                background: "transparent",
                border: `1px solid ${connectingFrom !== null ? "#ff3c0044" : "#1e1e1e"}`,
                padding: "5px 12px", cursor: "pointer", textTransform: "uppercase",
              }}
            >
              {connectingFrom !== null ? "⊗ CANCEL CONNECT" : "◈ CONNECT"}
            </button>
          )}

          {/* Add card */}
          {canEdit && (
            <button
              onClick={addCard}
              style={{
                ...mono, fontSize: 9, letterSpacing: "0.2em",
                color: "#000", background: "#ff3c00",
                border: "none", padding: "7px 16px",
                cursor: "pointer", textTransform: "uppercase",
              }}
              onMouseEnter={(e) => { e.currentTarget.style.opacity = "0.85"; }}
              onMouseLeave={(e) => { e.currentTarget.style.opacity = "1"; }}
            >
              + CARD
            </button>
          )}

          {/* Settings */}
          <button
            onClick={() => setShowMeta((v) => !v)}
            style={{
              ...mono, fontSize: 9, letterSpacing: "0.2em",
              color: showMeta ? "#ff3c00" : "#555",
              background: "transparent",
              border: `1px solid ${showMeta ? "#ff3c0044" : "#1e1e1e"}`,
              padding: "5px 12px", cursor: "pointer", textTransform: "uppercase",
            }}
          >
            ⊟ SETTINGS
          </button>
        </div>
      </div>

      {/* ── SETTINGS PANEL ── */}
      <AnimatePresence>
        {showMeta && (
          <CanvasSettingsBar
            canvas={canvas}
            myUserId={myUserId}
            onUpdate={onUpdate}
          />
        )}
      </AnimatePresence>

      {/* ── FREE CANVAS AREA ── */}
      <div
        ref={canvasRef}
        style={{
          flex: 1, position: "relative", overflow: "hidden",
          // Subtle dot grid background — gives spatial reference
          backgroundImage: "radial-gradient(circle, #1a1a1a 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
      >
        {/* Empty state */}
        {cards.length === 0 && (
          <motion.p
            animate={{ opacity: [0.4, 0.1, 0.4] }}
            transition={{ duration: 2.5, repeat: Infinity }}
            style={{
              position: "absolute", inset: 0,
              display: "flex", alignItems: "center", justifyContent: "center",
              ...mono, fontSize: 13, letterSpacing: "0.3em",
              color: "#ccc", textTransform: "uppercase",
              pointerEvents: "none",
            }}
          >
            {canEdit ? "— press + CARD to start —" : "— no cards yet —"}
          </motion.p>
        )}

        {/* ── SVG CONNECTION LINES ── */}
        {/* Rendered behind cards via z-index */}
        <ConnectionLayer
          cards={cards}
          connections={connections}
          onDeleteConnection={deleteConnection}
          canEdit={canEdit}
        />

        {/* ── DRAGGABLE CARDS ── */}
        {cards.map((card) => (
          <MindMapCard
            key={card.id}
            card={card}
            myUserId={myUserId}
            canEdit={canEdit}
            isConnectMode={connectingFrom !== null}
            isConnectSource={connectingFrom === card.id}
            onDragEnd={(x, y) => updateCardPosition(card.id, x, y)}
            onContentChange={(content) => updateCardContent(card.id, content)}
            onDelete={() => deleteCard(card.id)}
            onConnectClick={() => handleCardConnectClick(card.id)}
          />
        ))}
      </div>

      {/* ── LABEL PROMPT MODAL ── */}
      <AnimatePresence>
        {showLabelFor && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            style={{
              position: "absolute", inset: 0, zIndex: 50,
              display: "flex", alignItems: "center", justifyContent: "center",
              background: "rgba(0,0,0,0.7)",
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              style={{
                background: "#0d0d0d", border: "1px solid #222",
                padding: 28, width: 320,
              }}
            >
              <p style={{ ...mono, fontSize: 11, letterSpacing: "0.2em", color: "#888", marginBottom: 14, textTransform: "uppercase" }}>
                Connection label (optional)
              </p>
              <input
                autoFocus
                value={pendingLabel}
                onChange={(e) => setPendingLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveConnection(pendingLabel);
                  if (e.key === "Escape") { setShowLabelFor(null); setPendingLabel(""); }
                }}
                placeholder="e.g. leads to, blocks, requires..."
                style={{
                  display: "block", width: "100%",
                  background: "#000", border: "1px solid #222",
                  color: "#e8e8e8", ...mono, fontSize: 11,
                  outline: "none", padding: "9px 12px",
                  marginBottom: 16, boxSizing: "border-box",
                }}
                onFocus={(e) => (e.target.style.borderColor = "#ff3c00")}
                onBlur={(e) => (e.target.style.borderColor = "#222")}
              />
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  onClick={() => saveConnection(pendingLabel)}
                  style={{
                    flex: 1, padding: "9px 0",
                    background: "#ff3c00", color: "#000",
                    border: "none", ...mono, fontSize: 10,
                    letterSpacing: "0.2em", cursor: "pointer",
                    textTransform: "uppercase",
                  }}
                >
                  CONNECT
                </button>
                <button
                  onClick={() => { setShowLabelFor(null); setPendingLabel(""); }}
                  style={{
                    flex: 1, padding: "9px 0",
                    background: "transparent", color: "#555",
                    border: "1px solid #222", ...mono, fontSize: 10,
                    letterSpacing: "0.2em", cursor: "pointer",
                    textTransform: "uppercase",
                  }}
                >
                  CANCEL
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </motion.div>
  );
}
// ============================================================
// END LONG CANVAS
// ============================================================


// ============================================================
// MIND MAP CARD
// Draggable card on the free canvas.
// Has: color accent, editable textarea, connect button,
// delete button. Position saved to DB on drag end.
// ============================================================
function MindMapCard({
  card, myUserId, canEdit, isConnectMode, isConnectSource,
  onDragEnd, onContentChange, onDelete, onConnectClick,
}: {
  card: CanvasCard;
  myUserId: string;
  canEdit: boolean;
  isConnectMode: boolean;
  isConnectSource: boolean;
  onDragEnd: (x: number, y: number) => void;
  onContentChange: (content: string) => void;
  onDelete: () => void;
  onConnectClick: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [content, setContent] = useState(card.content);
  const [isDragging, setIsDragging] = useState(false);
  const [pos, setPos] = useState({ x: card.x, y: card.y });

  // Drag tracking refs — avoid stale closures
  const dragStart = useRef<{ mx: number; my: number; cx: number; cy: number } | null>(null);
  const saveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync position if updated externally (realtime)
  useEffect(() => {
    if (!isDragging) setPos({ x: card.x, y: card.y });
  }, [card.x, card.y, isDragging]);

  // ── DRAG HANDLERS ────────────────────────────────────────
  function onMouseDown(e: React.MouseEvent) {
    if (!canEdit) return;
    if ((e.target as HTMLElement).tagName === "TEXTAREA") return;
    if ((e.target as HTMLElement).tagName === "BUTTON") return;
    e.preventDefault();
    dragStart.current = { mx: e.clientX, my: e.clientY, cx: pos.x, cy: pos.y };
    setIsDragging(true);
  }

  useEffect(() => {
    if (!isDragging) return;

    function onMouseMove(e: MouseEvent) {
      if (!dragStart.current) return;
      const dx = e.clientX - dragStart.current.mx;
      const dy = e.clientY - dragStart.current.my;
      setPos({
        x: Math.max(0, dragStart.current.cx + dx),
        y: Math.max(0, dragStart.current.cy + dy),
      });
    }

    function onMouseUp() {
      setIsDragging(false);
      if (dragStart.current) {
        onDragEnd(pos.x, pos.y);
      }
      dragStart.current = null;
    }

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [isDragging, pos.x, pos.y]);

  // ── CONTENT CHANGE (debounced save) ──────────────────────
  function handleContentChange(val: string) {
    setContent(val);
    if (saveTimeout.current) clearTimeout(saveTimeout.current);
    saveTimeout.current = setTimeout(() => onContentChange(val), 600);
  }

  // Pick a consistent accent color based on card id
  const accentColor = CARD_COLORS[
    Math.floor(seededRandom(card.id) * CARD_COLORS.length)
  ];

  return (
    <div
      onMouseDown={onMouseDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        position: "absolute",
        left: pos.x,
        top: pos.y,
        width: card.width,
        zIndex: isDragging ? 100 : hovered ? 10 : 1,
        cursor: isDragging ? "grabbing" : (canEdit && !isConnectMode ? "grab" : "default"),
        userSelect: "none",
        // Glow when it's the connect source
        filter: isConnectSource ? `drop-shadow(0 0 12px ${accentColor})` : "none",
        transition: "filter 0.2s",
      }}
    >
      {/* Accent strip */}
      <div style={{ height: 2, background: accentColor, boxShadow: `0 0 10px ${accentColor}66` }} />

      <div style={{
        background: "#0a0a0a",
        // ── BORDER (split to avoid React shorthand/longhand conflict) ──
        //   to adjust card border appearance on hover or when selected as connect source
        borderRight: `1px solid ${hovered || isConnectSource ? "#2a2a2a" : "#141414"}`,
        borderBottom: `1px solid ${hovered || isConnectSource ? "#2a2a2a" : "#141414"}`,
        borderLeft: `1px solid ${hovered || isConnectSource ? "#2a2a2a" : "#141414"}`,
        borderTop: "none", // intentionally no top border — accent strip sits there instead
        padding: "12px 14px",
        transition: "border-color 0.15s",
      }}>
        {/* Card toolbar */}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 5, marginBottom: 8 }}>
          {/* Connect button — shows in connect mode or on hover */}
          {canEdit && (isConnectMode || hovered) && (
            <button
              onClick={(e) => { e.stopPropagation(); onConnectClick(); }}
              title={isConnectSource ? "Cancel (source selected)" : "Connect to another card"}
              style={{
                ...mono, fontSize: 8, letterSpacing: "0.15em",
                color: isConnectSource ? "#ff3c00" : "#555",
                background: "transparent",
                border: `1px solid ${isConnectSource ? "#ff3c0044" : "#222"}`,
                padding: "2px 7px", cursor: "pointer",
                textTransform: "uppercase",
              }}
            >
              {isConnectSource ? "SOURCE" : "◈"}
            </button>
          )}

          {/* Delete */}
          {canEdit && hovered && !isDragging && (
            <button
              onClick={(e) => { e.stopPropagation(); onDelete(); }}
              style={{
                background: "transparent", border: "none",
                color: "#444", cursor: "pointer",
                ...mono, fontSize: 11, padding: "0 2px",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
              onMouseLeave={(e) => (e.currentTarget.style.color = "#444")}
            >
              ✕
            </button>
          )}
        </div>

        {/* Editable content */}
        <textarea
          value={content}
          onChange={(e) => handleContentChange(e.target.value)}
          disabled={!canEdit}
          placeholder={canEdit ? "Write anything..." : "—"}
          rows={4}
          style={{
            width: "100%", background: "transparent",
            border: "none", color: "#d0d0d0",
            ...mono, fontSize: 12, lineHeight: 1.7,
            outline: "none", resize: "vertical",
            boxSizing: "border-box", cursor: "text",
            minHeight: 72,
          }}
        />

        {/* Added by */}
        <p style={{ ...mono, fontSize: 8, color: "#2a2a2a", margin: "4px 0 0", letterSpacing: "0.1em" }}>
          {card.created_by === myUserId ? "YOU" : card.created_by.toUpperCase()}
        </p>
      </div>
    </div>
  );
}
// ============================================================
// END MIND MAP CARD
// ============================================================


// ============================================================
// CONNECTION LAYER
// SVG overlay that draws lines between connected cards.
// Lines are rendered as curved paths with arrowheads.
// Labels appear at the midpoint of each line.
// Click a line to delete it.
// ============================================================
function ConnectionLayer({
  cards, connections, onDeleteConnection, canEdit,
}: {
  cards: CanvasCard[];
  connections: CanvasConnection[];
  onDeleteConnection: (id: string) => void;
  canEdit: boolean;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  // Card center point helper
  // Cards are 260px wide by default, estimate height
  function getCenter(cardId: string): { x: number; y: number } | null {
    const card = cards.find((c) => c.id === cardId);
    if (!card) return null;
    return {
      x: card.x + card.width / 2,
      y: card.y + 70, // approximate vertical center
    };
  }

  return (
    <svg
      style={{
        position: "absolute", inset: 0,
        width: "100%", height: "100%",
        pointerEvents: "none", // let cards receive events normally
        zIndex: 0,
        overflow: "visible",
      }}
    >
      {/* ── ARROWHEAD MARKER DEFINITION ── */}
      <defs>
        <marker
          id="arrowhead"
          markerWidth="8"
          markerHeight="6"
          refX="8"
          refY="3"
          orient="auto"
        >
          <polygon
            points="0 0, 8 3, 0 6"
            fill="#444"
          />
        </marker>
        <marker
          id="arrowhead-hover"
          markerWidth="8"
          markerHeight="6"
          refX="8"
          refY="3"
          orient="auto"
        >
          <polygon
            points="0 0, 8 3, 0 6"
            fill="#ff3c00"
          />
        </marker>
      </defs>

      {connections.map((conn) => {
        const from = getCenter(conn.from_card_id);
        const to = getCenter(conn.to_card_id);
        if (!from || !to) return null;

        const isHovered = hoveredId === conn.id;

        // Cubic bezier curve — control points offset vertically
        // for a natural arc feel
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const cx1 = from.x + dx * 0.4;
        const cy1 = from.y;
        const cx2 = from.x + dx * 0.6;
        const cy2 = to.y;
        const d = `M ${from.x} ${from.y} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${to.x} ${to.y}`;

        // Label midpoint
        const mx = (from.x + to.x) / 2;
        const my = (from.y + to.y) / 2;

        return (
          <g key={conn.id}>
            {/* Invisible thick hit area for easier click/hover */}
            <path
              d={d}
              stroke="transparent"
              strokeWidth={16}
              fill="none"
              style={{ pointerEvents: "stroke", cursor: canEdit ? "pointer" : "default" }}
              onMouseEnter={() => setHoveredId(conn.id)}
              onMouseLeave={() => setHoveredId(null)}
              onClick={() => canEdit && onDeleteConnection(conn.id)}
            />

            {/* Visible line */}
            <path
              d={d}
              stroke={isHovered ? "#ff3c00" : "#2a2a2a"}
              strokeWidth={isHovered ? 1.5 : 1}
              fill="none"
              markerEnd={`url(#${isHovered ? "arrowhead-hover" : "arrowhead"})`}
              style={{ transition: "stroke 0.15s", pointerEvents: "none" }}
            />

            {/* Label */}
            {conn.label && (
              <>
                {/* Label background pill */}
                <rect
                  x={mx - 32}
                  y={my - 10}
                  width={64}
                  height={18}
                  rx={2}
                  fill="#0a0a0a"
                  stroke={isHovered ? "#ff3c00" : "#222"}
                  strokeWidth={1}
                  style={{ pointerEvents: "none" }}
                />
                <text
                  x={mx}
                  y={my + 4}
                  textAnchor="middle"
                  style={{
                    fontFamily: "'Space Mono', monospace",
                    fontSize: 8,
                    fill: isHovered ? "#ff3c00" : "#666",
                    pointerEvents: "none",
                    letterSpacing: "0.1em",
                  }}
                >
                  {conn.label.length > 10 ? conn.label.slice(0, 10) + "…" : conn.label}
                </text>
              </>
            )}

            {/* Delete hint on hover */}
            {isHovered && canEdit && (
              <text
                x={mx}
                y={my - 16}
                textAnchor="middle"
                style={{
                  fontFamily: "'Space Mono', monospace",
                  fontSize: 7,
                  fill: "#ff3c00",
                  pointerEvents: "none",
                  letterSpacing: "0.1em",
                }}
              >
                CLICK TO REMOVE
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
// ============================================================
// END CONNECTION LAYER
// ============================================================


// ============================================================
// CANVAS SETTINGS BAR
// Slides down from top bar when SETTINGS is clicked.
// Controls: private toggle, editor access per user.
// Shared between ShortCanvas and LongCanvas.
// ============================================================
function CanvasSettingsBar({
  canvas, myUserId, onUpdate,
}: {
  canvas: Canvas;
  myUserId: string;
  onUpdate: (patch: Partial<Canvas>) => void;
}) {
  const isOwn = canvas.created_by === myUserId;

  function toggleEditor(user: string) {
    if (!isOwn) return;
    const has = canvas.editors.includes(user);
    if (has && user === canvas.created_by) return; // can't remove creator
    const next = has
      ? canvas.editors.filter((e) => e !== user)
      : [...canvas.editors, user];
    onUpdate({ editors: next });
  }

  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      style={{
        overflow: "hidden", flexShrink: 0,
        borderBottom: "1px solid #111",
        background: "#050505",
      }}
    >
      <div style={{ padding: "14px 28px", display: "flex", alignItems: "center", gap: 24 }}>

        {/* Private toggle */}
        {isOwn && (
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ ...mono, fontSize: 9, letterSpacing: "0.2em", color: "#555", textTransform: "uppercase" }}>
              Visibility
            </span>
            <button
              onClick={() => onUpdate({ is_private: !canvas.is_private })}
              style={{
                ...mono, fontSize: 9, letterSpacing: "0.15em",
                color: canvas.is_private ? "#ff3c00" : "#555",
                background: "transparent",
                border: `1px solid ${canvas.is_private ? "#ff3c0044" : "#222"}`,
                padding: "3px 10px", cursor: "pointer",
                textTransform: "uppercase", transition: "all 0.15s",
              }}
            >
              {canvas.is_private ? "PRIVATE" : "PUBLIC"}
            </button>
          </div>
        )}

        {/* Editor access */}
        {isOwn && (
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ ...mono, fontSize: 9, letterSpacing: "0.2em", color: "#555", textTransform: "uppercase" }}>
              Editors
            </span>
            {USERS.map((user) => {
              const isEditor = canvas.editors.includes(user);
              const isCreator = user === canvas.created_by;
              return (
                <div
                  key={user}
                  onClick={() => toggleEditor(user)}
                  style={{
                    ...mono, fontSize: 9, letterSpacing: "0.15em",
                    color: isEditor ? "#000" : "#444",
                    background: isEditor ? "#ff3c00" : "transparent",
                    border: `1px solid ${isEditor ? "#ff3c00" : "#222"}`,
                    padding: "3px 10px", cursor: isCreator ? "default" : "pointer",
                    textTransform: "uppercase", transition: "all 0.15s",
                    opacity: isCreator ? 0.6 : 1,
                  }}
                >
                  {user}
                </div>
              );
            })}
          </div>
        )}

        {/* Read-only notice for non-owners */}
        {!isOwn && (
          <span style={{ ...mono, fontSize: 9, letterSpacing: "0.2em", color: "#444", textTransform: "uppercase" }}>
            {canvas.editors.includes(myUserId) ? "You have editor access" : "You have read-only access"}
          </span>
        )}

      </div>
    </motion.div>
  );
}
// ============================================================
// END CANVAS SETTINGS BAR
// ============================================================