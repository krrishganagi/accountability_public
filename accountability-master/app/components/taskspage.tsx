"use client";

// ============================================================
// TASKS PAGE COMPONENT
// Full-page view that replaces the main content when opened
// from the side panel. Features:
// - Shared todo list (both users see + add + complete)
// - Per-user notes (each writes their own, both can read)
// - Realtime sync via Supabase
// - Heavy Motion animations throughout
// ============================================================

import { useEffect, useRef, useState, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import { motion, AnimatePresence, Reorder } from "motion/react";

// ── TYPES ─────────────────────────────────────────────────────

type Todo = {
  id: string;
  user_id: string;      // who added it
  text: string;
  done: boolean;
  created_at: string;
  order: number;
};

type Note = {
  id: string;
  user_id: string;
  content: string;
  updated_at: string;
};

// ── HELPERS ───────────────────────────────────────────────────

// Returns "3m ago", "2h ago" etc.
function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1)  return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)  return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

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

// ── MAIN EXPORT ───────────────────────────────────────────────

export default function TasksPage({
  myUserId,
  onClose,
}: {
  myUserId: string;
  onClose: () => void;
}) {
  // ── STATE ──────────────────────────────────────────────────
  const [todos, setTodos]           = useState<Todo[]>([]);
  const [myNote, setMyNote]         = useState<Note | null>(null);
  const [friendNote, setFriendNote] = useState<Note | null>(null);
  const [newText, setNewText]       = useState("");
  const [adding, setAdding]         = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [noteSaved, setNoteSaved]   = useState(false);   // triggers "SAVED" flash
  const [editingId, setEditingId]   = useState<string | null>(null); // id of todo being renamed
  const [editText, setEditText]     = useState("");
  const [completingIds, setCompletingIds] = useState<Set<string>>(new Set());
  // Stable progress counters — not derived from live array
  // so completing/deleting tasks doesn't cause jumps
  const [progressTotal, setProgressTotal] = useState(0);
  const [progressDone, setProgressDone]   = useState(0);

  const inputRef    = useRef<HTMLInputElement>(null);
  const noteRef     = useRef<HTMLTextAreaElement>(null);
  const saveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completingIdsRef = useRef<Set<string>>(new Set());
  const localInsertIds = useRef<Set<string>>(new Set());
  const isMobile = useIsMobile();

  // ── DERIVED ───────────────────────────────────────────────
  const pendingTodos = todos.filter((t) => !completingIds.has(t.id));
  const friendId     = myUserId === "krrish" ? "benaka" : "krrish";
  const progressPct  = progressTotal === 0 ? 0 : Math.round((progressDone / progressTotal) * 100);
  const allDone      = progressTotal > 0 && progressDone >= progressTotal;

  // ── EFFECT: fetch on mount ─────────────────────────────────
  useEffect(() => {
    fetchTodos();
    fetchNotes();
  }, []);

  // ── EFFECT: realtime todos ─────────────────────────────────
  useEffect(() => {
    const channel = supabase
      .channel("tasks-realtime")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "todos" },
        (payload) => {
          const t = payload.new as Todo;
          // Skip if we inserted this ourselves — already in state from addTodo
          if (localInsertIds.current.has(t.id)) {
            localInsertIds.current.delete(t.id);
            return;
          }
          setTodos((prev) => [...prev, t].sort((a, b) => a.order - b.order));
          setProgressTotal((n) => n + 1); // friend added a task
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "todos" },
        (payload) => {
          const t = payload.new as Todo;
          setTodos((prev) =>
            prev.map((x) => (x.id === t.id ? t : x))
          );
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "todos" },
        (payload) => {
          const deleted = payload.old as { id: string };
          // If we triggered this delete (animation in progress), ignore —
          // completeTodo's setTimeout will clean up state itself
          if (completingIdsRef.current.has(deleted.id)) return;
          // Otherwise it's a friend's delete or manual delete — remove immediately
          setTodos((prev) => prev.filter((x) => x.id !== deleted.id));
        }
      )
      // Realtime notes updates
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notes" },
        (payload) => {
          const note = payload.new as Note;
          if (note.user_id === myUserId) setMyNote(note);
          else setFriendNote(note);
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [myUserId]);

  // ── FETCH TODOS ────────────────────────────────────────────
  async function fetchTodos() {
    const { data } = await supabase
      .from("todos")
      .select("*")
      .order("order", { ascending: true });
    if (data) {
      setTodos(data as Todo[]);
      // Reset progress counters to match current DB state
      setProgressTotal(data.length);
      setProgressDone(0);
    }
  }

  // ── FETCH NOTES ────────────────────────────────────────────
  async function fetchNotes() {
    const { data } = await supabase.from("notes").select("*");
    if (!data) return;
    const mine   = data.find((n) => n.user_id === myUserId);
    const theirs = data.find((n) => n.user_id !== myUserId);
    if (mine)   setMyNote(mine);
    if (theirs) setFriendNote(theirs);
  }

  // ── ADD TODO ──────────────────────────────────────────────
  // Inserts into Supabase. Adds optimistically to local state
  // immediately so the user sees it without waiting for realtime.
  // Registers the returned id so the realtime INSERT event is skipped.
  async function addTodo() {
    const text = newText.trim();
    if (!text) return;
    setAdding(true);

    const newOrder = todos.length > 0
      ? Math.max(...todos.map((t) => t.order)) + 1
      : 0;

    const { data, error } = await supabase.from("todos").insert({
      user_id: myUserId,
      text,
      done: false,
      order: newOrder,
    }).select().single();

    if (!error && data) {
      localInsertIds.current.add(data.id);
      setTodos((prev) => [...prev, data as Todo]);
      setProgressTotal((n) => n + 1);  // new task added to total
    }

    setNewText("");
    setAdding(false);
    inputRef.current?.focus();
  }

  // ── COMPLETE TODO ─────────────────────────────────────────
  // Adds to completingIds to trigger animation, then deletes from
  // DB after animation finishes. No UPDATE needed — we delete directly.
  // completingIds also blocks the realtime DELETE from removing the
  // todo from state before the animation finishes.
  async function completeTodo(id: string) {
    completingIdsRef.current.add(id);
    setCompletingIds((prev) => new Set(prev).add(id));
    setProgressDone((n) => n + 1); // mark as done in progress counter

    setTimeout(async () => {
      await supabase.from("todos").delete().eq("id", id);
      completingIdsRef.current.delete(id);
      setTodos((prev) => prev.filter((t) => t.id !== id));
      setCompletingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, 1400);
  }

  // ── DELETE TODO ────────────────────────────────────────────
  // Removes from local state immediately for instant feedback,
  // then deletes from DB. Also adjusts progress total.
  async function deleteTodo(id: string) {
    setTodos((prev) => prev.filter((t) => t.id !== id));
    setProgressTotal((n) => Math.max(0, n - 1));
    await supabase.from("todos").delete().eq("id", id);
  }

  // ── RENAME TODO ────────────────────────────────────────────
  async function saveRename(id: string) {
    const text = editText.trim();
    if (!text) return;
    await supabase.from("todos").update({ text }).eq("id", id);
    setEditingId(null);
    setEditText("");
  }

  // ── REORDER TODOS ─────────────────────────────────────────
  // Called by Reorder.Group on drag-end. Updates order in DB.
  async function handleReorder(newOrder: Todo[]) {
    setTodos(newOrder);
    // Persist new order values
    for (let i = 0; i < newOrder.length; i++) {
      await supabase
        .from("todos")
        .update({ order: i })
        .eq("id", newOrder[i].id);
    }
  }

  // ── CLEAR NOTE ────────────────────────────────────────────
  // Wipes note content in DB and local state.
  async function clearNote() {
    if (!myNote) return;
    await supabase
      .from("notes")
      .update({ content: "", updated_at: new Date().toISOString() })
      .eq("id", myNote.id);
    setMyNote({ ...myNote, content: "" });
  }
  // Debounced — saves 800ms after user stops typing.
  const saveNote = useCallback(async (content: string) => {
    setSavingNote(true);
    if (myNote) {
      await supabase
        .from("notes")
        .update({ content, updated_at: new Date().toISOString() })
        .eq("id", myNote.id);
    } else {
      await supabase.from("notes").insert({
        user_id: myUserId,
        content,
      });
    }
    setSavingNote(false);
    setNoteSaved(true);
    setTimeout(() => setNoteSaved(false), 1800);
  }, [myNote, myUserId]);

  function handleNoteChange(content: string) {
    setMyNote((prev) => prev ? { ...prev, content } : null);
    // Debounce: clear previous timer and set new one
    if (saveTimeout.current) clearTimeout(saveTimeout.current);
    saveTimeout.current = setTimeout(() => saveNote(content), 800);
  }

  // ── RESET ALL ─────────────────────────────────────────────
  // Deletes all todos from DB and resets progress counters.
  async function resetAll() {
    await supabase.from("todos").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    setTodos([]);
    setCompletingIds(new Set());
    completingIdsRef.current.clear();
    setProgressTotal(0);
    setProgressDone(0);
  }

  // ── RENDER ────────────────────────────────────────────────
  return (
    <motion.div
      // Page entrance: fade + slide up from below
      initial={{ opacity: 0, y: 32 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 32 }}
      transition={{ type: "spring", stiffness: 260, damping: 28 }}
      style={{
        position: "relative",
        zIndex: 10,
        maxWidth: 1100,
        margin: "0 auto",
        padding: isMobile ? "32px 20px" : "56px 48px",
        minHeight: "100vh",
      }}
    >

      {/* ── PAGE HEADER ── */}
      <div style={{ display: "flex", alignItems: isMobile ? "flex-start" : "flex-start", flexDirection: isMobile ? "column" : "row", justifyContent: "space-between", marginBottom: 48, gap: isMobile ? 16 : 0 }}>
        <div>
          {/* Back button */}
          <button
            onClick={onClose}
            style={{
              fontFamily: "'Space Mono', monospace",
              fontSize: 12,
              letterSpacing: "0.3em",
              color: "#ccc",
              background: "transparent",
              border: "1px solid #2a2a2a",
              cursor: "pointer",
              padding: "6px 14px",
              marginBottom: 24,
              textTransform: "uppercase",
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = "#ff3c00";
              e.currentTarget.style.borderColor = "#ff3c00";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = "#ccc";
              e.currentTarget.style.borderColor = "#2a2a2a";
            }}
          >
            ← BACK TO HOME
          </button>
          <h1 style={{
            fontFamily: "'Bebas Neue', sans-serif",
            fontSize: "clamp(3rem, 7vw, 5.5rem)",
            letterSpacing: "0.04em",
            lineHeight: 0.95,
            color: "#ffffff",
            margin: 0,
          }}>
            TASKS
          </h1>
          <p style={{
            fontFamily: "'Space Mono', monospace",
            fontSize: 12,
            letterSpacing: "0.3em",
            color: "#888",
            marginTop: 8,
            textTransform: "uppercase",
          }}>
            Shared list · {pendingTodos.length} pending
          </p>
        </div>

        {/* Progress counter + reset */}
        <div style={{ textAlign: "right" }}>
          <p style={{
            fontFamily: "'Bebas Neue', sans-serif",
            fontSize: "3rem",
            color: allDone ? "#ff3c00" : "#e8e8e8",
            margin: 0,
            lineHeight: 1,
            transition: "color 0.4s ease",
          }}>
            {progressDone}<span style={{ fontSize: "1.4rem", color: "#666", marginLeft: 4 }}>/ {progressTotal}</span>
          </p>
          <p style={{
            fontFamily: "'Space Mono', monospace",
            fontSize: 11,
            letterSpacing: "0.25em",
            color: allDone ? "#ff3c00" : "#666",
            marginTop: 4,
            textTransform: "uppercase",
            transition: "color 0.4s ease",
          }}>
            {allDone ? "ALL DONE 🔥" : "DONE"}
          </p>
          {/* Reset button — only show when there are tasks */}
          {progressTotal > 0 && (
            <button
              onClick={resetAll}
              style={{
                marginTop: 10,
                fontFamily: "'Space Mono', monospace",
                fontSize: 10,
                letterSpacing: "0.25em",
                color: "#666",
                background: "transparent",
                border: "1px solid #1e1e1e",
                padding: "4px 10px",
                cursor: "pointer",
                textTransform: "uppercase",
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = "#ff3c00"; e.currentTarget.style.borderColor = "#ff3c00"; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = "#666"; e.currentTarget.style.borderColor = "#1e1e1e"; }}
            >
              RESET ALL
            </button>
          )}
        </div>
      </div>

      {/* ── PROGRESS BAR ── */}
      {/* Glows orange at 100% */}
      <div style={{ marginBottom: 48 }}>
        <div style={{
          height: 2,
          background: "#111",
          width: "100%",
          overflow: "hidden",
        }}>
          <motion.div
            animate={{
              width: `${progressPct}%`,
              // Pulse glow at 100%
              boxShadow: allDone
                ? ["0 0 6px #ff3c00", "0 0 20px #ff3c0088", "0 0 6px #ff3c00"]
                : "none",
            }}
            transition={{
              width:    { duration: 0.6, ease: "easeOut" },
              boxShadow: { duration: 1.2, repeat: Infinity, ease: "easeInOut" },
            }}
            style={{ height: "100%", background: "#ff3c00" }}
          />
        </div>
        {/* Percentage label */}
        <motion.p
          animate={{ color: allDone ? "#ff3c00" : "#555" }}
          transition={{ duration: 0.4 }}
          style={{
            fontFamily: "'Space Mono', monospace",
            fontSize: 10,
            letterSpacing: "0.2em",
            marginTop: 6,
            textAlign: "right",
          }}
        >
          {progressPct}% COMPLETE
        </motion.p>
      </div>

      {/* ── TWO COLUMN LAYOUT: todos left, notes right ── */}
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 380px", gap: 32, alignItems: "start" }}>

        {/* ════════════════════════════════════════════════
            LEFT COLUMN — TODO LIST
        ════════════════════════════════════════════════ */}
        <div>

          {/* ── ADD TASK INPUT ── */}
          <div style={{ marginBottom: 28 }}>
            <div style={{
              display: "flex",
              gap: 0,
              border: "1px solid #1e1e1e",
              background: "#080808",
              transition: "border-color 0.2s ease",
            }}
              onFocusCapture={(e) => (e.currentTarget.style.borderColor = "#ff3c00")}
              onBlurCapture={(e) => (e.currentTarget.style.borderColor = "#1e1e1e")}
            >
              <input
                ref={inputRef}
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addTodo()}
                placeholder="Add a task..."
                style={{
                  flex: 1,
                  padding: "12px 16px",
                  background: "transparent",
                  border: "none",
                  color: "#ffffff",
                  fontFamily: "'Space Mono', monospace",
                  fontSize: 15,
                  outline: "none",
                }}
              />
              <button
                onClick={addTodo}
                disabled={adding || !newText.trim()}
                style={{
                  padding: "12px 20px",
                  background: newText.trim() ? "#ff3c00" : "transparent",
                  border: "none",
                  color: newText.trim() ? "#000" : "#555",
                  fontFamily: "'Space Mono', monospace",
                  fontSize: 12,
                  letterSpacing: "0.2em",
                  cursor: newText.trim() ? "pointer" : "default",
                  transition: "background 0.2s ease, color 0.2s ease",
                  textTransform: "uppercase",
                }}
              >
                {adding ? "..." : "ADD"}
              </button>
            </div>
          </div>

          {/* ── TASK LIST ── */}
          {pendingTodos.length === 0 && !completingIds.size ? (
            // Empty state
            <motion.p
              animate={{ opacity: [0.3, 0.12, 0.3] }}
              transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
              style={{
                fontFamily: "'Space Mono', monospace",
                fontSize: 12,
                letterSpacing: "0.25em",
                color: "#aaa",
                textAlign: "center",
                padding: "48px 0",
                textTransform: "uppercase",
              }}
            >
              — nothing pending —
            </motion.p>
          ) : (
            // Reorderable list — drag handle on each card
            <Reorder.Group
              axis="y"
              values={pendingTodos}
              onReorder={handleReorder}
              style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}
            >
              <AnimatePresence>
                {pendingTodos.map((todo) => (
                  <TodoCard
                    key={todo.id}
                    todo={todo}
                    myUserId={myUserId}
                    isCompleting={completingIds.has(todo.id)}
                    isEditing={editingId === todo.id}
                    editText={editText}
                    onComplete={() => completeTodo(todo.id)}
                    onDelete={() => deleteTodo(todo.id)}
                    onStartEdit={() => { setEditingId(todo.id); setEditText(todo.text); }}
                    onEditChange={setEditText}
                    onSaveEdit={() => saveRename(todo.id)}
                    onCancelEdit={() => { setEditingId(null); setEditText(""); }}
                  />
                ))}
              </AnimatePresence>
            </Reorder.Group>
          )}
        </div>
        {/* ════ END LEFT COLUMN ════════════════════════════ */}


        {/* ════════════════════════════════════════════════
            RIGHT COLUMN — NOTES
        ════════════════════════════════════════════════ */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

          {/* Section label */}
          <p style={{
            fontFamily: "'Space Mono', monospace",
            fontSize: 11,
            letterSpacing: "0.35em",
            color: "#666",
            textTransform: "uppercase",
            margin: 0,
          }}>
            Notes
          </p>

          {/* ── YOUR NOTE ── */}
          <NoteCard
            label="YOUR NOTE"
            content={myNote?.content ?? ""}
            updatedAt={myNote?.updated_at}
            isEditable={true}
            savingNote={savingNote}
            noteSaved={noteSaved}
            noteRef={noteRef}
            onChange={handleNoteChange}
            onClear={clearNote}
          />

          {/* ── FRIEND'S NOTE ── */}
          <NoteCard
            label={`${friendId.toUpperCase()}'S NOTE`}
            content={friendNote?.content ?? ""}
            updatedAt={friendNote?.updated_at}
            isEditable={false}
          />

        </div>
        {/* ════ END RIGHT COLUMN ══════════════════════════ */}

      </div>
    </motion.div>
  );
}
// ============================================================
// END TASKS PAGE
// ============================================================


// ============================================================
// TODO CARD COMPONENT
// A single draggable task row. Features:
// - Drag handle (reorder)
// - Complete button with strikethrough + flash animation
// - Inline rename on double-click
// - Delete button on hover
// - Added-by tag + timestamp
// ============================================================
function TodoCard({
  todo, myUserId, isCompleting, isEditing, editText,
  onComplete, onDelete, onStartEdit, onEditChange, onSaveEdit, onCancelEdit,
}: {
  todo: Todo;
  myUserId: string;
  isCompleting: boolean;
  isEditing: boolean;
  editText: string;
  onComplete: () => void;
  onDelete: () => void;
  onStartEdit: () => void;
  onEditChange: (v: string) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const isMobile = useIsMobile();
  const isOwn = todo.user_id === myUserId;

  return (
    <Reorder.Item
      value={todo}
      // Slide in from left on mount, collapse on exit
      initial={{ opacity: 0, x: -16 }}
      animate={{
        opacity: isCompleting ? 0 : 1,
        x: 0,
        // Flash the whole card orange when completing
        background: isCompleting
          ? ["rgba(255,60,0,0.18)", "rgba(255,60,0,0.06)", "rgba(0,0,0,0)"]
          : hovered ? "rgba(255,255,255,0.02)" : "rgba(0,0,0,0)",
        scale: isCompleting ? 0.97 : 1,
      }}
      exit={{ opacity: 0, height: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0 }}
      transition={{ duration: isCompleting ? 1.2 : 0.2 }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        listStyle: "none",
        border: `1px solid ${isCompleting ? "#ff3c0044" : hovered ? "#2a2a2a" : "#1a1a1a"}`,
        padding: "14px 16px",
        display: "flex",
        alignItems: "center",
        gap: 12,
        cursor: "grab",
        transition: "border-color 0.2s ease",
        overflow: "hidden",
      }}
    >
      {/* ── DRAG HANDLE ── */}
      <span style={{
        color: hovered ? "#666" : "#444",
        fontSize: 15,
        flexShrink: 0,
        cursor: "grab",
        transition: "color 0.2s",
        userSelect: "none",
      }}>
        ⠿
      </span>

      {/* ── COMPLETE BUTTON ── */}
      <motion.div
        onClick={onComplete}
        whileTap={{ scale: 0.85 }}
        style={{
          width: 16,
          height: 16,
          border: `1px solid ${isCompleting ? "#ff3c00" : hovered ? "#555" : "#333"}`,
          borderRadius: "50%",
          flexShrink: 0,
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transition: "border-color 0.2s, background 0.2s",
          background: isCompleting ? "#ff3c00" : "transparent",
        }}
      >
        <AnimatePresence>
          {isCompleting && (
            <motion.span
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              style={{ fontSize: 10, color: "#000", lineHeight: 1 }}
            >
              ✓
            </motion.span>
          )}
        </AnimatePresence>
      </motion.div>

      {/* ── TASK TEXT or RENAME INPUT ── */}
      <div style={{ flex: 1, minWidth: 0 }}>
        {isEditing ? (
          // Inline rename input
          <input
            autoFocus
            value={editText}
            onChange={(e) => onEditChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onSaveEdit();
              if (e.key === "Escape") onCancelEdit();
            }}
            onBlur={onSaveEdit}
            style={{
              width: "100%",
              background: "transparent",
              border: "none",
              borderBottom: "1px solid #ff3c00",
              color: "#e8e8e8",
              fontFamily: "'Space Mono', monospace",
              fontSize: 15,
              outline: "none",
              padding: "2px 0",
            }}
          />
        ) : (
          // Task text — strikethrough animates when completing
          <div style={{ position: "relative", display: "inline-block", maxWidth: "100%" }}>
            <p
              onDoubleClick={onStartEdit}
              style={{
                fontFamily: "'Space Mono', monospace",
                fontSize: 15,
                color: isCompleting ? "#666" : "#eee",
                margin: 0,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                transition: "color 0.4s ease",
                userSelect: "none",
              }}
            >
              {todo.text}
            </p>
            {/* Strikethrough line — draws itself left to right */}
            <AnimatePresence>
              {isCompleting && (
                <motion.div
                  initial={{ width: "0%" }}
                  animate={{ width: "100%" }}
                  transition={{ duration: 0.5, ease: "easeOut" }}
                  style={{
                    position: "absolute",
                    top: "50%",
                    left: 0,
                    height: 1,
                    background: "#ff3c00",
                    pointerEvents: "none",
                  }}
                />
              )}
            </AnimatePresence>
          </div>
        )}
        {/* Added-by tag + time */}
        <p style={{
          fontFamily: "'Space Mono', monospace",
          fontSize: 10,
          letterSpacing: "0.15em",
          color: "#555",
          margin: "4px 0 0",
        }}>
          {isOwn ? "YOU" : todo.user_id.toUpperCase()} · {timeAgo(todo.created_at)}
          {!isEditing && (
            <span
              onClick={onStartEdit}
              style={{ marginLeft: 10, color: "#555", cursor: "pointer" }}
              onMouseEnter={(e) => (e.currentTarget.style.color = "#888")}
              onMouseLeave={(e) => (e.currentTarget.style.color = "#555")}
            >
              rename
            </span>
          )}
        </p>
      </div>

      {/* ── DELETE BUTTON — visible on hover (desktop) or always (mobile), only own tasks ── */}
      <AnimatePresence>
        {(hovered || isMobile) && isOwn && !isCompleting && (
          <motion.button
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={(e) => { e.stopPropagation(); onDelete(); }}
            style={{
              background: "transparent",
              border: "1px solid #222",
              color: "#666",
              fontFamily: "'Space Mono', monospace",
              fontSize: 11,
              padding: "3px 7px",
              cursor: "pointer",
              flexShrink: 0,
            }}
            onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#ff3c00"; e.currentTarget.style.color = "#ff3c00"; }}
            onMouseLeave={(e) => { e.currentTarget.style.borderColor = "#222"; e.currentTarget.style.color = "#666"; }}
          >
            ✕
          </motion.button>
        )}
      </AnimatePresence>

    </Reorder.Item>
  );
}
// ============================================================
// END TODO CARD COMPONENT
// ============================================================


// ============================================================
// NOTE CARD COMPONENT
// Displays a single user's note. Editable for own note,
// read-only for friend's. Auto-saves with debounce.
// Shows "SAVED" flash and saving indicator.
// ============================================================
function NoteCard({
  label, content, updatedAt, isEditable,
  savingNote, noteSaved, noteRef, onChange, onClear,
}: {
  label: string;
  content: string;
  updatedAt?: string;
  isEditable: boolean;
  savingNote?: boolean;
  noteSaved?: boolean;
  noteRef?: React.RefObject<HTMLTextAreaElement | null>;
  onChange?: (v: string) => void;
  onClear?: () => void;           // clears note content + DB row
}) {
  const [focused, setFocused] = useState(false);

  return (
    <motion.div
      animate={{
        borderColor: focused ? "#ff3c00" : "#1e1e1e",
      }}
      transition={{ duration: 0.2 }}
      style={{
        background: "#080808",
        border: "1px solid #1e1e1e",
        padding: 20,
      }}
    >
      {/* Header row */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <p style={{
          fontFamily: "'Space Mono', monospace",
          fontSize: 11,
          letterSpacing: "0.3em",
          color: focused ? "#ff3c00" : "#666",
          textTransform: "uppercase",
          margin: 0,
          transition: "color 0.2s",
        }}>
          {label}
        </p>
        {/* Right side: save status + clear button */}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <AnimatePresence>
          {savingNote && (
            <motion.p
              key="saving"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              style={{ fontFamily: "'Space Mono', monospace", fontSize: 10, letterSpacing: "0.2em", color: "#666", margin: 0 }}
            >
              SAVING...
            </motion.p>
          )}
          {noteSaved && !savingNote && (
            <motion.p
              key="saved"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              style={{ fontFamily: "'Space Mono', monospace", fontSize: 10, letterSpacing: "0.2em", color: "#ff3c00", margin: 0 }}
            >
              SAVED ✓
            </motion.p>
          )}
        </AnimatePresence>
        {/* Clear button — only on own editable note, only when there's content */}
        {isEditable && content && (
          <button
            onClick={onClear}
            style={{
              background: "transparent",
              border: "none",
              color: "#555",
              fontFamily: "'Space Mono', monospace",
              fontSize: 10,
              letterSpacing: "0.2em",
              cursor: "pointer",
              textTransform: "uppercase",
              padding: 0,
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
            onMouseLeave={(e) => (e.currentTarget.style.color = "#555")}
          >
            CLEAR
          </button>
        )}
        </div>
      </div>

      {/* Note content */}
      {isEditable ? (
        <textarea
          ref={noteRef}
          value={content}
          onChange={(e) => onChange?.(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Write a reminder for yourself..."
          rows={5}
          style={{
            width: "100%",
            background: "transparent",
            border: "none",
            color: "#ccc",
            fontFamily: "'Space Mono', monospace",
            fontSize: 13,
            lineHeight: 1.7,
            outline: "none",
            resize: "vertical",
            boxSizing: "border-box",
            minHeight: 100,
          }}
        />
      ) : (
        <p style={{
          fontFamily: "'Space Mono', monospace",
          fontSize: 13,
          lineHeight: 1.7,
          color: content ? "#ccc" : "#2a2a2a",
          margin: 0,
          whiteSpace: "pre-wrap",
          minHeight: 60,
        }}>
          {content || "— nothing written yet —"}
        </p>
      )}

      {/* Last updated timestamp */}
      {updatedAt && (
        <p style={{
          fontFamily: "'Space Mono', monospace",
          fontSize: 10,
          letterSpacing: "0.15em",
          color: "#444",
          marginTop: 10,
          marginBottom: 0,
        }}>
          Updated {timeAgo(updatedAt)}
        </p>
      )}
    </motion.div>
  );
}
// ============================================================
// END NOTE CARD COMPONENT
// ============================================================