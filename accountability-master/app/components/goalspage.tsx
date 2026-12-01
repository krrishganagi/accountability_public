"use client";

// ============================================================
// GOALS PAGE
// Two-panel Trello-style board — one per user.
// Each user has their own columns, and inside each column
// they can add Cards, Checklists, and Scratchpads.
// The other user's board is visible but read-only.
//
// FILE STRUCTURE:
//   TYPES
//   CONSTANTS
//   HELPERS
//   GoalsPage          — main export, data fetching, realtime, layout
//   BoardPanel         — one user's full board
//   Column             — single column with items
//   ItemCard           — wrapper that picks the right item renderer
//   CardItem           — title + body text
//   ChecklistItem      — title + subtask checkboxes
//   ScratchpadItem     — freeform textarea
//   AddItemMenu        — dropdown to pick item type
//   ColorPicker        — 6-dot color selector
// ============================================================

import {
  useEffect, useRef, useState, useCallback,
} from "react";
import { supabase } from "@/lib/supabase";
import { motion, AnimatePresence, Reorder } from "motion/react";

// ============================================================
// TYPES
// ============================================================

type GoalColumn = {
  id: string;
  user_id: string;
  title: string;
  order: number;
  created_at: string;
};

type ItemType = "card" | "checklist" | "scratchpad";

type GoalItem = {
  id: string;
  column_id: string;
  user_id: string;
  type: ItemType;
  title: string;
  content: string;   // body text for card/scratchpad; unused for checklist
  color: string;     // hex color tag, empty string = no tag
  order: number;
  created_at: string;
};

type ChecklistEntry = {
  id: string;
  goal_item_id: string;
  text: string;
  done: boolean;
  order: number;
};

// ============================================================
// CONSTANTS
// ============================================================

// The 6 available color tags for items
const COLORS = [
  { hex: "#ff3c00", label: "Orange" },
  { hex: "#3b82f6", label: "Blue"   },
  { hex: "#22c55e", label: "Green"  },
  { hex: "#a855f7", label: "Purple" },
  { hex: "#eab308", label: "Yellow" },
  { hex: "#ec4899", label: "Pink"   },
];

const USERS = ["krrish", "benaka"] as const;

// ============================================================
// HELPERS
// ============================================================

// Shared input style for inline edits
function inlineInputStyle(focused: boolean): React.CSSProperties {
  return {
    background: "transparent",
    border: "none",
    borderBottom: `1px solid ${focused ? "#ff3c00" : "transparent"}`,
    color: "#e8e8e8",
    fontFamily: "'Space Mono', monospace",
    fontSize: 11,
    outline: "none",
    width: "100%",
    padding: "2px 0",
    transition: "border-color 0.2s",
  };
}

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
// MAIN EXPORT — GOALS PAGE
// ============================================================

export default function GoalsPage({
  myUserId,
  onClose,
}: {
  myUserId: string;
  onClose: () => void;
}) {

  // ── STATE ──────────────────────────────────────────────────
  // columns and items are keyed by user_id for easy lookup
  const [columns, setColumns]         = useState<Record<string, GoalColumn[]>>({ krrish: [], benaka: [] });
  const [items, setItems]             = useState<Record<string, GoalItem[]>>({ krrish: [], benaka: [] });
  const [checklistEntries, setChecklistEntries] = useState<Record<string, ChecklistEntry[]>>({});
  // id of goal → id of goal_item being dragged between columns
  const [draggingItem, setDraggingItem] = useState<GoalItem | null>(null);

  // Refs to column DOM elements for cross-column drop detection
  const localColumnInserts  = useRef<Set<string>>(new Set());
  const localItemInserts    = useRef<Set<string>>(new Set());
  const localEntryInserts   = useRef<Set<string>>(new Set());
  const columnRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // ── EFFECT: fetch all data on mount ───────────────────────
  useEffect(() => {
    fetchAll();
  }, []);

  // ── EFFECT: realtime subscriptions ────────────────────────
  // Listens to all three tables and updates state accordingly.
  useEffect(() => {
    const channel = supabase
      .channel("goals-realtime")

      // ── goal_columns ──
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "goal_columns" }, (p) => {
        const col = p.new as GoalColumn;
        if (localColumnInserts.current.has(col.id)) { localColumnInserts.current.delete(col.id); return; }
        setColumns((prev) => ({
          ...prev,
          [col.user_id]: [...(prev[col.user_id] || []), col].sort((a, b) => a.order - b.order),
        }));
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "goal_columns" }, (p) => {
        const col = p.new as GoalColumn;
        setColumns((prev) => ({
          ...prev,
          [col.user_id]: prev[col.user_id].map((c) => c.id === col.id ? col : c),
        }));
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "goal_columns" }, (p) => {
        const deleted = p.old as { id: string; user_id: string };
        setColumns((prev) => ({
          ...prev,
          [deleted.user_id]: (prev[deleted.user_id] || []).filter((c) => c.id !== deleted.id),
        }));
      })

      // ── goal_items ──
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "goal_items" }, (p) => {
        const item = p.new as GoalItem;
        if (localItemInserts.current.has(item.id)) { localItemInserts.current.delete(item.id); return; }
        setItems((prev) => ({
          ...prev,
          [item.user_id]: [...(prev[item.user_id] || []), item].sort((a, b) => a.order - b.order),
        }));
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "goal_items" }, (p) => {
        const item = p.new as GoalItem;
        setItems((prev) => ({
          ...prev,
          [item.user_id]: prev[item.user_id].map((x) => x.id === item.id ? item : x),
        }));
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "goal_items" }, (p) => {
        const deleted = p.old as { id: string; user_id: string };
        setItems((prev) => ({
          ...prev,
          [deleted.user_id]: (prev[deleted.user_id] || []).filter((x) => x.id !== deleted.id),
        }));
      })

      // ── goal_checklist_items ──
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "goal_checklist_items" }, (p) => {
        const entry = p.new as ChecklistEntry;
        if (localEntryInserts.current.has(entry.id)) { localEntryInserts.current.delete(entry.id); return; }
        setChecklistEntries((prev) => ({
          ...prev,
          [entry.goal_item_id]: [...(prev[entry.goal_item_id] || []), entry].sort((a, b) => a.order - b.order),
        }));
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "goal_checklist_items" }, (p) => {
        const entry = p.new as ChecklistEntry;
        setChecklistEntries((prev) => ({
          ...prev,
          [entry.goal_item_id]: (prev[entry.goal_item_id] || []).map((e) => e.id === entry.id ? entry : e),
        }));
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "goal_checklist_items" }, (p) => {
        const deleted = p.old as { id: string; goal_item_id: string };
        setChecklistEntries((prev) => ({
          ...prev,
          [deleted.goal_item_id]: (prev[deleted.goal_item_id] || []).filter((e) => e.id !== deleted.id),
        }));
      })

      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, []);

  // ── FETCH ALL DATA ─────────────────────────────────────────
  async function fetchAll() {
    // Fetch columns
    const { data: cols } = await supabase
      .from("goal_columns")
      .select("*")
      .order("order", { ascending: true });

    if (cols) {
      const grouped: Record<string, GoalColumn[]> = { krrish: [], benaka: [] };
      cols.forEach((c: GoalColumn) => {
        if (grouped[c.user_id]) grouped[c.user_id].push(c);
      });
      setColumns(grouped);
    }

    // Fetch items
    const { data: its } = await supabase
      .from("goal_items")
      .select("*")
      .order("order", { ascending: true });

    if (its) {
      const grouped: Record<string, GoalItem[]> = { krrish: [], benaka: [] };
      its.forEach((i: GoalItem) => {
        if (grouped[i.user_id]) grouped[i.user_id].push(i);
      });
      setItems(grouped);
    }

    // Fetch checklist entries
    const { data: entries } = await supabase
      .from("goal_checklist_items")
      .select("*")
      .order("order", { ascending: true });

    if (entries) {
      const grouped: Record<string, ChecklistEntry[]> = {};
      entries.forEach((e: ChecklistEntry) => {
        if (!grouped[e.goal_item_id]) grouped[e.goal_item_id] = [];
        grouped[e.goal_item_id].push(e);
      });
      setChecklistEntries(grouped);
    }
  }

  // ── ADD COLUMN ─────────────────────────────────────────────
  async function addColumn(userId: string) {
    const userCols = columns[userId] || [];
    const newOrder = userCols.length > 0
      ? Math.max(...userCols.map((c) => c.order)) + 1
      : 0;

    const { data } = await supabase
      .from("goal_columns")
      .insert({ user_id: userId, title: "New Column", order: newOrder })
      .select()
      .single();

    if (data) {
      localColumnInserts.current.add((data as GoalColumn).id);
      setColumns((prev) => ({
        ...prev,
        [userId]: [...(prev[userId] || []), data as GoalColumn],
      }));
    }
  }

  // ── DELETE COLUMN ──────────────────────────────────────────
  // Also deletes all items inside the column.
  async function deleteColumn(col: GoalColumn) {
    // Delete all items in this column first
    await supabase.from("goal_items").delete().eq("column_id", col.id);
    // Then delete the column
    await supabase.from("goal_columns").delete().eq("id", col.id);
    setColumns((prev) => ({
      ...prev,
      [col.user_id]: prev[col.user_id].filter((c) => c.id !== col.id),
    }));
    setItems((prev) => ({
      ...prev,
      [col.user_id]: prev[col.user_id].filter((i) => i.column_id !== col.id),
    }));
  }

  // ── RENAME COLUMN ──────────────────────────────────────────
  async function renameColumn(id: string, title: string) {
    await supabase.from("goal_columns").update({ title }).eq("id", id);
    setColumns((prev) => {
      const updated = { ...prev };
      for (const uid of USERS) {
        updated[uid] = updated[uid].map((c) => c.id === id ? { ...c, title } : c);
      }
      return updated;
    });
  }

  // ── REORDER COLUMNS ────────────────────────────────────────
  async function reorderColumns(userId: string, newOrder: GoalColumn[]) {
    setColumns((prev) => ({ ...prev, [userId]: newOrder }));
    for (let i = 0; i < newOrder.length; i++) {
      await supabase.from("goal_columns").update({ order: i }).eq("id", newOrder[i].id);
    }
  }

  // ── ADD ITEM ───────────────────────────────────────────────
  async function addItem(columnId: string, userId: string, type: ItemType) {
    const userItems = (items[userId] || []).filter((i) => i.column_id === columnId);
    const newOrder  = userItems.length > 0
      ? Math.max(...userItems.map((i) => i.order)) + 1
      : 0;

    const defaults: Record<ItemType, string> = {
      card:       "New Card",
      checklist:  "New Checklist",
      scratchpad: "New Scratchpad",
    };

    const { data } = await supabase
      .from("goal_items")
      .insert({
        column_id: columnId,
        user_id:   userId,
        type,
        title:     defaults[type],
        content:   "",
        color:     "",
        order:     newOrder,
      })
      .select()
      .single();

    if (data) {
      localItemInserts.current.add((data as GoalItem).id);
      setItems((prev) => ({
        ...prev,
        [userId]: [...(prev[userId] || []), data as GoalItem],
      }));
    }
  }

  // ── DELETE ITEM ────────────────────────────────────────────
  async function deleteItem(item: GoalItem) {
    // Delete checklist entries first if applicable
    if (item.type === "checklist") {
      await supabase.from("goal_checklist_items").delete().eq("goal_item_id", item.id);
      setChecklistEntries((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
    await supabase.from("goal_items").delete().eq("id", item.id);
    setItems((prev) => ({
      ...prev,
      [item.user_id]: prev[item.user_id].filter((x) => x.id !== item.id),
    }));
  }

  // ── UPDATE ITEM ────────────────────────────────────────────
  // Generic updater for title, content, color.
  async function updateItem(id: string, userId: string, patch: Partial<GoalItem>) {
    await supabase.from("goal_items").update(patch).eq("id", id);
    setItems((prev) => ({
      ...prev,
      [userId]: prev[userId].map((x) => x.id === id ? { ...x, ...patch } : x),
    }));
  }

  // ── REORDER ITEMS WITHIN COLUMN ────────────────────────────
  async function reorderItems(userId: string, columnId: string, newOrder: GoalItem[]) {
    setItems((prev) => {
      const others = prev[userId].filter((i) => i.column_id !== columnId);
      return { ...prev, [userId]: [...others, ...newOrder] };
    });
    for (let i = 0; i < newOrder.length; i++) {
      await supabase.from("goal_items").update({ order: i }).eq("id", newOrder[i].id);
    }
  }

  // ── MOVE ITEM TO DIFFERENT COLUMN ─────────────────────────
  async function moveItemToColumn(item: GoalItem, targetColumnId: string) {
    const targetItems = (items[item.user_id] || []).filter((i) => i.column_id === targetColumnId);
    const newOrder    = targetItems.length > 0
      ? Math.max(...targetItems.map((i) => i.order)) + 1
      : 0;

    await supabase
      .from("goal_items")
      .update({ column_id: targetColumnId, order: newOrder })
      .eq("id", item.id);

    setItems((prev) => ({
      ...prev,
      [item.user_id]: prev[item.user_id].map((x) =>
        x.id === item.id ? { ...x, column_id: targetColumnId, order: newOrder } : x
      ),
    }));
  }

  // ── CHECKLIST ENTRY: ADD ───────────────────────────────────
  async function addChecklistEntry(goalItemId: string) {
    const existing = checklistEntries[goalItemId] || [];
    const newOrder = existing.length > 0
      ? Math.max(...existing.map((e) => e.order)) + 1
      : 0;

    const { data } = await supabase
      .from("goal_checklist_items")
      .insert({ goal_item_id: goalItemId, text: "New item", done: false, order: newOrder })
      .select()
      .single();

    if (data) {
      localEntryInserts.current.add((data as ChecklistEntry).id);
      setChecklistEntries((prev) => ({
        ...prev,
        [goalItemId]: [...(prev[goalItemId] || []), data as ChecklistEntry],
      }));
    }
  }

  // ── CHECKLIST ENTRY: TOGGLE DONE ──────────────────────────
  async function toggleChecklistEntry(entry: ChecklistEntry) {
    const done = !entry.done;
    await supabase.from("goal_checklist_items").update({ done }).eq("id", entry.id);
    setChecklistEntries((prev) => ({
      ...prev,
      [entry.goal_item_id]: prev[entry.goal_item_id].map((e) =>
        e.id === entry.id ? { ...e, done } : e
      ),
    }));
  }

  // ── CHECKLIST ENTRY: UPDATE TEXT ──────────────────────────
  async function updateChecklistEntry(entry: ChecklistEntry, text: string) {
    await supabase.from("goal_checklist_items").update({ text }).eq("id", entry.id);
    setChecklistEntries((prev) => ({
      ...prev,
      [entry.goal_item_id]: prev[entry.goal_item_id].map((e) =>
        e.id === entry.id ? { ...e, text } : e
      ),
    }));
  }

  // ── CHECKLIST ENTRY: DELETE ───────────────────────────────
  async function deleteChecklistEntry(entry: ChecklistEntry) {
    await supabase.from("goal_checklist_items").delete().eq("id", entry.id);
    setChecklistEntries((prev) => ({
      ...prev,
      [entry.goal_item_id]: prev[entry.goal_item_id].filter((e) => e.id !== entry.id),
    }));
  }

  // ── RENDER ────────────────────────────────────────────────
  const isMobile = useIsMobile();
  return (
    <motion.div
      initial={{ opacity: 0, y: 32 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 32 }}
      transition={{ type: "spring", stiffness: 260, damping: 28 }}
      style={{
        position: "relative",
        zIndex: 10,
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* ── PAGE HEADER ── */}
      <div style={{
        padding: isMobile ? "32px 20px 24px" : "48px 48px 24px",
        display: "flex",
        alignItems: isMobile ? "flex-start" : "flex-end",
        flexDirection: isMobile ? "column" : "row",
        justifyContent: "space-between",
        flexShrink: 0,
        gap: isMobile ? 12 : 0,
      }}>
        <div>
          {/* Back button */}
          <button
            onClick={onClose}
            style={{
              fontFamily: "'Space Mono', monospace",
              fontSize: 10,
              letterSpacing: "0.3em",
              color: "#aaa",
              background: "transparent",
              border: "1px solid #2a2a2a",
              cursor: "pointer",
              padding: "6px 14px",
              marginBottom: 20,
              textTransform: "uppercase",
              display: "block",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "#ff3c00"; e.currentTarget.style.borderColor = "#ff3c00"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "#aaa"; e.currentTarget.style.borderColor = "#2a2a2a"; }}
          >
            ← BACK
          </button>
          <h1 style={{
            fontFamily: "'Bebas Neue', sans-serif",
            fontSize: "clamp(3rem, 7vw, 5.5rem)",
            letterSpacing: "0.04em",
            lineHeight: 0.95,
            color: "#e8e8e8",
            margin: 0,
          }}>
            GOALS
          </h1>
          <p style={{
            fontFamily: "'Space Mono', monospace",
            fontSize: 9,
            letterSpacing: "0.3em",
            color: "#444",
            marginTop: 8,
            textTransform: "uppercase",
          }}>
            Personal workspaces · drag to reorder
          </p>
        </div>

        {/* Legend */}
        <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
          {[
            { icon: "◧", label: "Card" },
            { icon: "☑", label: "Checklist" },
            { icon: "◫", label: "Scratchpad" },
          ].map(({ icon, label }) => (
            <div key={label} style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <span style={{ color: "#444", fontSize: 11 }}>{icon}</span>
              <span style={{ fontFamily: "'Space Mono', monospace", fontSize: 8, letterSpacing: "0.2em", color: "#444", textTransform: "uppercase" }}>{label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ── DIVIDER LINE ── */}
      <div style={{ height: 1, background: "#111", margin: isMobile ? "0 20px 0" : "0 48px 0" }} />

      {/* ── TWO BOARD PANELS SIDE BY SIDE ── */}
      <div style={{
        display: "grid",
        gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
        flex: 1,
        overflow: "hidden",
      }}>
        {USERS.map((userId, idx) => (
          <div
            key={userId}
            style={{
              borderRight: idx === 0 ? "1px solid #111" : "none",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <BoardPanel
              userId={userId}
              myUserId={myUserId}
              columns={columns[userId] || []}
              items={items[userId] || []}
              checklistEntries={checklistEntries}
              columnRefs={columnRefs}
              onAddColumn={() => addColumn(userId)}
              onDeleteColumn={deleteColumn}
              onRenameColumn={renameColumn}
              onReorderColumns={(newOrder) => reorderColumns(userId, newOrder)}
              onAddItem={addItem}
              onDeleteItem={deleteItem}
              onUpdateItem={updateItem}
              onReorderItems={(columnId, newOrder) => reorderItems(userId, columnId, newOrder)}
              onMoveItemToColumn={moveItemToColumn}
              onAddChecklistEntry={addChecklistEntry}
              onToggleChecklistEntry={toggleChecklistEntry}
              onUpdateChecklistEntry={updateChecklistEntry}
              onDeleteChecklistEntry={deleteChecklistEntry}
            />
          </div>
        ))}
      </div>

    </motion.div>
  );
}
// ============================================================
// END GOALS PAGE
// ============================================================


// ============================================================
// BOARD PANEL
// Renders one user's full board. Shows owner label,
// scrollable horizontal column strip, add column button.
// Read-only mode for the other user's board.
// ============================================================
function BoardPanel({
  userId, myUserId, columns, items, checklistEntries, columnRefs,
  onAddColumn, onDeleteColumn, onRenameColumn, onReorderColumns,
  onAddItem, onDeleteItem, onUpdateItem, onReorderItems,
  onMoveItemToColumn, onAddChecklistEntry, onToggleChecklistEntry,
  onUpdateChecklistEntry, onDeleteChecklistEntry,
}: {
  userId: string;
  myUserId: string;
  columns: GoalColumn[];
  items: GoalItem[];
  checklistEntries: Record<string, ChecklistEntry[]>;
  columnRefs: React.MutableRefObject<Record<string, HTMLDivElement | null>>;
  onAddColumn: () => void;
  onDeleteColumn: (col: GoalColumn) => void;
  onRenameColumn: (id: string, title: string) => void;
  onReorderColumns: (newOrder: GoalColumn[]) => void;
  onAddItem: (columnId: string, userId: string, type: ItemType) => void;
  onDeleteItem: (item: GoalItem) => void;
  onUpdateItem: (id: string, userId: string, patch: Partial<GoalItem>) => void;
  onReorderItems: (columnId: string, newOrder: GoalItem[]) => void;
  onMoveItemToColumn: (item: GoalItem, targetColumnId: string) => void;
  onAddChecklistEntry: (goalItemId: string) => void;
  onToggleChecklistEntry: (entry: ChecklistEntry) => void;
  onUpdateChecklistEntry: (entry: ChecklistEntry, text: string) => void;
  onDeleteChecklistEntry: (entry: ChecklistEntry) => void;
}) {
  const isOwn     = userId === myUserId;
  const firstName = userId.charAt(0).toUpperCase() + userId.slice(1);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>

      {/* ── PANEL HEADER ── */}
      <div style={{
        padding: "20px 24px 16px",
        borderBottom: "1px solid #111",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexShrink: 0,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <p style={{
            fontFamily: "'Bebas Neue', sans-serif",
            fontSize: "1.8rem",
            letterSpacing: "0.08em",
            color: isOwn ? "#e8e8e8" : "#888",
            margin: 0,
            lineHeight: 1,
          }}>
            {firstName}
          </p>
          {/* Read-only badge for friend's board */}
          {!isOwn && (
            <span style={{
              fontFamily: "'Space Mono', monospace",
              fontSize: 8,
              letterSpacing: "0.25em",
              color: "#ccc",
              border: "1px solid #2a2a2a",
              padding: "2px 7px",
              textTransform: "uppercase",
            }}>
              READ ONLY
            </span>
          )}
          {/* Own board indicator */}
          {isOwn && (
            <span style={{
              fontFamily: "'Space Mono', monospace",
              fontSize: 8,
              letterSpacing: "0.25em",
              color: "#ff3c008e",
              textTransform: "uppercase",
            }}>
              — your board
            </span>
          )}
        </div>

        {/* Add column — own board only */}
        {isOwn && (
          <button
            onClick={onAddColumn}
            style={{
              fontFamily: "'Space Mono', monospace",
              fontSize: 9,
              letterSpacing: "0.2em",
              color: "#555",
              background: "transparent",
              border: "1px solid #1e1e1e",
              padding: "5px 12px",
              cursor: "pointer",
              textTransform: "uppercase",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "#ff3c00"; e.currentTarget.style.borderColor = "#ff3c00"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "#555"; e.currentTarget.style.borderColor = "#1e1e1e"; }}
          >
            + COLUMN
          </button>
        )}
      </div>

      {/* ── COLUMNS STRIP ── */}
      {/* Horizontally scrollable row of columns */}
      <div style={{
        flex: 1,
        overflowX: "auto",
        overflowY: "hidden",
        padding: "20px 24px",
        display: "flex",
        gap: 16,
        alignItems: "flex-start",
      }}>
        {columns.length === 0 ? (
          // Empty state
          <motion.p
            animate={{ opacity: [0.3, 0.12, 0.3] }}
            transition={{ duration: 3, repeat: Infinity }}
            style={{
              fontFamily: "'Space Mono', monospace",
              fontSize: 9,
              letterSpacing: "0.25em",
              color: "#ccc",
              textTransform: "uppercase",
              padding: "40px 0",
              whiteSpace: "nowrap",
            }}
          >
            {isOwn ? "— no columns yet, click + COLUMN to start —" : "— no columns yet —"}
          </motion.p>
        ) : (
          // Reorderable columns — own board only
          isOwn ? (
            <Reorder.Group
              axis="x"
              values={columns}
              onReorder={onReorderColumns}
              style={{ display: "flex", gap: 16, listStyle: "none", padding: 0, margin: 0 }}
            >
              {columns.map((col) => (
                <Reorder.Item key={col.id} value={col} style={{ listStyle: "none" }}>
                  <Column
                    column={col}
                    items={items.filter((i) => i.column_id === col.id)}
                    allColumns={columns}
                    checklistEntries={checklistEntries}
                    columnRefs={columnRefs}
                    isOwn={isOwn}
                    onDelete={() => onDeleteColumn(col)}
                    onRename={(title) => onRenameColumn(col.id, title)}
                    onAddItem={(type) => onAddItem(col.id, userId, type)}
                    onDeleteItem={onDeleteItem}
                    onUpdateItem={(id, patch) => onUpdateItem(id, userId, patch)}
                    onReorderItems={(newOrder) => onReorderItems(col.id, newOrder)}
                    onMoveItemToColumn={onMoveItemToColumn}
                    onAddChecklistEntry={onAddChecklistEntry}
                    onToggleChecklistEntry={onToggleChecklistEntry}
                    onUpdateChecklistEntry={onUpdateChecklistEntry}
                    onDeleteChecklistEntry={onDeleteChecklistEntry}
                  />
                </Reorder.Item>
              ))}
            </Reorder.Group>
          ) : (
            // Read-only: plain div, no drag
            <div style={{ display: "flex", gap: 16 }}>
              {columns.map((col) => (
                <Column
                  key={col.id}
                  column={col}
                  items={items.filter((i) => i.column_id === col.id)}
                  allColumns={columns}
                  checklistEntries={checklistEntries}
                  columnRefs={columnRefs}
                  isOwn={false}
                  onDelete={() => {}}
                  onRename={() => {}}
                  onAddItem={() => {}}
                  onDeleteItem={() => {}}
                  onUpdateItem={() => {}}
                  onReorderItems={() => {}}
                  onMoveItemToColumn={() => {}}
                  onAddChecklistEntry={() => {}}
                  onToggleChecklistEntry={() => {}}
                  onUpdateChecklistEntry={() => {}}
                  onDeleteChecklistEntry={() => {}}
                />
              ))}
            </div>
          )
        )}
      </div>

    </div>
  );
}
// ============================================================
// END BOARD PANEL
// ============================================================


// ============================================================
// COLUMN
// A single kanban column. Has a draggable header with rename
// and delete, a scrollable list of items, and an add button.
// ============================================================
function Column({
  column, items, allColumns, checklistEntries, columnRefs,
  isOwn, onDelete, onRename, onAddItem, onDeleteItem,
  onUpdateItem, onReorderItems, onMoveItemToColumn,
  onAddChecklistEntry, onToggleChecklistEntry,
  onUpdateChecklistEntry, onDeleteChecklistEntry,
}: {
  column: GoalColumn;
  items: GoalItem[];
  allColumns: GoalColumn[];
  checklistEntries: Record<string, ChecklistEntry[]>;
  columnRefs: React.MutableRefObject<Record<string, HTMLDivElement | null>>;
  isOwn: boolean;
  onDelete: () => void;
  onRename: (title: string) => void;
  onAddItem: (type: ItemType) => void;
  onDeleteItem: (item: GoalItem) => void;
  onUpdateItem: (id: string, patch: Partial<GoalItem>) => void;
  onReorderItems: (newOrder: GoalItem[]) => void;
  onMoveItemToColumn: (item: GoalItem, targetColumnId: string) => void;
  onAddChecklistEntry: (goalItemId: string) => void;
  onToggleChecklistEntry: (entry: ChecklistEntry) => void;
  onUpdateChecklistEntry: (entry: ChecklistEntry, text: string) => void;
  onDeleteChecklistEntry: (entry: ChecklistEntry) => void;
}) {
  const [hovered, setHovered]         = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft]   = useState(column.title);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const sortedItems = [...items].sort((a, b) => a.order - b.order);

  function saveTitle() {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== column.title) onRename(trimmed);
    setEditingTitle(false);
  }

  return (
    <div
      ref={(el) => { columnRefs.current[column.id] = el; }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        width: 240,
        flexShrink: 0,
        background: "#080808",
        border: `1px solid ${hovered && isOwn ? "#2a2a2a" : "#141414"}`,
        display: "flex",
        flexDirection: "column",
        maxHeight: "calc(100vh - 220px)",
        transition: "border-color 0.2s",
        // Subtle dashed border for read-only columns
        ...((!isOwn) && { borderStyle: "dashed", borderColor: "#1a1a1a" }),
      }}
    >
      {/* ── COLUMN HEADER ── */}
      <div style={{
        padding: "12px 14px 10px",
        borderBottom: "1px solid #111",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexShrink: 0,
        cursor: isOwn ? "grab" : "default",
      }}>
        {/* Column title — click to rename on own board */}
        {editingTitle && isOwn ? (
          <input
            autoFocus
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={saveTitle}
            onKeyDown={(e) => { if (e.key === "Enter") saveTitle(); if (e.key === "Escape") setEditingTitle(false); }}
            style={{
              ...inlineInputStyle(true),
              fontFamily: "'Space Mono', monospace",
              fontSize: 10,
              letterSpacing: "0.2em",
              textTransform: "uppercase",
            }}
          />
        ) : (
          <p
            onClick={() => isOwn && setEditingTitle(true)}
            style={{
              fontFamily: "'Space Mono', monospace",
              fontSize: 10,
              letterSpacing: "0.2em",
              color: isOwn ? "#ccc" : "#666",
              margin: 0,
              textTransform: "uppercase",
              cursor: isOwn ? "text" : "default",
              flex: 1,
            }}
          >
            {column.title}
          </p>
        )}

        {/* Delete column button — own board only, shows on hover */}
        <AnimatePresence>
          {hovered && isOwn && !editingTitle && (
            <motion.button
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onDelete}
              style={{
                background: "transparent",
                border: "none",
                color: "#333",
                cursor: "pointer",
                fontFamily: "'Space Mono', monospace",
                fontSize: 10,
                padding: "0 0 0 8px",
                flexShrink: 0,
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
              onMouseLeave={(e) => (e.currentTarget.style.color = "#333")}
            >
              ✕
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* ── ITEMS LIST ── */}
      <div style={{ flex: 1, overflowY: "auto", padding: "8px 10px" }}>
        {isOwn ? (
          // Own board: reorderable
          <Reorder.Group
            axis="y"
            values={sortedItems}
            onReorder={onReorderItems}
            style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}
          >
            <AnimatePresence>
              {sortedItems.map((item) => (
                <Reorder.Item key={item.id} value={item} style={{ listStyle: "none" }}>
                  <ItemCard
                    item={item}
                    allColumns={allColumns}
                    checklistEntries={checklistEntries[item.id] || []}
                    isOwn={isOwn}
                    onDelete={() => onDeleteItem(item)}
                    onUpdate={(patch) => onUpdateItem(item.id, patch)}
                    onMoveToColumn={(colId) => onMoveItemToColumn(item, colId)}
                    onAddChecklistEntry={() => onAddChecklistEntry(item.id)}
                    onToggleChecklistEntry={onToggleChecklistEntry}
                    onUpdateChecklistEntry={onUpdateChecklistEntry}
                    onDeleteChecklistEntry={onDeleteChecklistEntry}
                  />
                </Reorder.Item>
              ))}
            </AnimatePresence>
          </Reorder.Group>
        ) : (
          // Friend's board: read-only, no drag
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {sortedItems.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                allColumns={allColumns}
                checklistEntries={checklistEntries[item.id] || []}
                isOwn={false}
                onDelete={() => {}}
                onUpdate={() => {}}
                onMoveToColumn={() => {}}
                onAddChecklistEntry={() => {}}
                onToggleChecklistEntry={() => {}}
                onUpdateChecklistEntry={() => {}}
                onDeleteChecklistEntry={() => {}}
              />
            ))}
          </div>
        )}

        {/* Empty column state */}
        {sortedItems.length === 0 && (
          <p style={{
            fontFamily: "'Space Mono', monospace",
            fontSize: 8,
            letterSpacing: "0.2em",
            color: "#1e1e1e",
            textAlign: "center",
            padding: "20px 0",
            textTransform: "uppercase",
          }}>
            {isOwn ? "— empty —" : "— nothing here —"}
          </p>
        )}
      </div>

      {/* ── ADD ITEM BUTTON — own board only ── */}
      {isOwn && (
        <div style={{ padding: "8px 10px", borderTop: "1px solid #0d0d0d", flexShrink: 0, position: "relative" }}>
          <button
            onClick={() => setShowAddMenu((v) => !v)}
            style={{
              width: "100%",
              padding: "7px 0",
              background: "transparent",
              border: "1px dashed #1e1e1e",
              color: "#333",
              fontFamily: "'Space Mono', monospace",
              fontSize: 8,
              letterSpacing: "0.2em",
              cursor: "pointer",
              textTransform: "uppercase",
              transition: "border-color 0.2s, color 0.2s",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#ff3c00"; e.currentTarget.style.color = "#ff3c00"; }}
            onMouseLeave={(e) => { e.currentTarget.style.borderColor = "#1e1e1e"; e.currentTarget.style.color = "#333"; }}
          >
            + ADD ITEM
          </button>

          {/* Add item type menu */}
          <AnimatePresence>
            {showAddMenu && (
              <AddItemMenu
                onSelect={(type) => { onAddItem(type); setShowAddMenu(false); }}
                onClose={() => setShowAddMenu(false)}
              />
            )}
          </AnimatePresence>
        </div>
      )}

    </div>
  );
}
// ============================================================
// END COLUMN
// ============================================================


// ============================================================
// ITEM CARD
// Wrapper that renders the correct item type.
// Shared chrome: color strip on left, drag handle, type icon,
// delete button, color picker, move-to-column dropdown.
// ============================================================
function ItemCard({
  item, allColumns, checklistEntries, isOwn,
  onDelete, onUpdate, onMoveToColumn,
  onAddChecklistEntry, onToggleChecklistEntry,
  onUpdateChecklistEntry, onDeleteChecklistEntry,
}: {
  item: GoalItem;
  allColumns: GoalColumn[];
  checklistEntries: ChecklistEntry[];
  isOwn: boolean;
  onDelete: () => void;
  onUpdate: (patch: Partial<GoalItem>) => void;
  onMoveToColumn: (columnId: string) => void;
  onAddChecklistEntry: () => void;
  onToggleChecklistEntry: (entry: ChecklistEntry) => void;
  onUpdateChecklistEntry: (entry: ChecklistEntry, text: string) => void;
  onDeleteChecklistEntry: (entry: ChecklistEntry) => void;
}) {
  const [hovered, setHovered]         = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showMoveMenu, setShowMoveMenu] = useState(false);

  // Type icons
  const typeIcon: Record<ItemType, string> = {
    card:       "◧",
    checklist:  "☑",
    scratchpad: "◫",
  };

  // Other columns to move to (excludes current)
  const otherColumns = allColumns.filter((c) => c.id !== item.column_id);

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.18 }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => { setHovered(false); setShowColorPicker(false); setShowMoveMenu(false); }}
      style={{
        background: "#0d0d0d",
        border: `1px solid ${hovered && isOwn ? "#2a2a2a" : "#141414"}`,
        position: "relative",
        transition: "border-color 0.15s",
        // Read-only: slightly different background
        ...((!isOwn) && { background: "#0a0a0a" }),
      }}
    >
      {/* ── COLOR STRIP — left border accent ── */}
      {item.color && (
        <div style={{
          position: "absolute",
          left: 0, top: 0, bottom: 0,
          width: 3,
          background: item.color,
          boxShadow: `0 0 8px ${item.color}44`,
        }} />
      )}

      {/* ── CARD CHROME: type icon + controls row ── */}
      <div style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "8px 10px 4px",
        paddingLeft: item.color ? 14 : 10,
      }}>
        {/* Type icon */}
        <span style={{ fontSize: 10, color: "#333", userSelect: "none" }}>
          {typeIcon[item.type]}
        </span>

        {/* Controls — own board only, visible on hover */}
        <AnimatePresence>
          {hovered && isOwn && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              style={{ display: "flex", alignItems: "center", gap: 4, position: "relative" }}
            >
              {/* Color picker toggle */}
              <button
                onClick={() => { setShowColorPicker((v) => !v); setShowMoveMenu(false); }}
                title="Color tag"
                style={{
                  background: item.color || "transparent",
                  border: `1px solid ${item.color || "#222"}`,
                  width: 12,
                  height: 12,
                  borderRadius: "50%",
                  cursor: "pointer",
                  padding: 0,
                }}
              />

              {/* Move to column toggle */}
              {otherColumns.length > 0 && (
                <button
                  onClick={() => { setShowMoveMenu((v) => !v); setShowColorPicker(false); }}
                  title="Move to column"
                  style={{
                    background: "transparent",
                    border: "1px solid #222",
                    color: "#555",
                    fontFamily: "'Space Mono', monospace",
                    fontSize: 8,
                    padding: "1px 5px",
                    cursor: "pointer",
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#555"; e.currentTarget.style.color = "#aaa"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = "#222"; e.currentTarget.style.color = "#555"; }}
                >
                  →
                </button>
              )}

              {/* Delete */}
              <button
                onClick={onDelete}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#333",
                  cursor: "pointer",
                  fontFamily: "'Space Mono', monospace",
                  fontSize: 9,
                  padding: "0 2px",
                }}
                onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
                onMouseLeave={(e) => (e.currentTarget.style.color = "#333")}
              >
                ✕
              </button>

              {/* Color picker dropdown */}
              <AnimatePresence>
                {showColorPicker && (
                  <ColorPicker
                    currentColor={item.color}
                    onSelect={(color) => { onUpdate({ color }); setShowColorPicker(false); }}
                    onClear={() => { onUpdate({ color: "" }); setShowColorPicker(false); }}
                  />
                )}
              </AnimatePresence>

              {/* Move to column dropdown */}
              <AnimatePresence>
                {showMoveMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    style={{
                      position: "absolute",
                      top: "100%",
                      right: 0,
                      marginTop: 4,
                      background: "#0d0d0d",
                      border: "1px solid #222",
                      zIndex: 50,
                      minWidth: 140,
                    }}
                  >
                    <p style={{ fontFamily: "'Space Mono', monospace", fontSize: 7, letterSpacing: "0.2em", color: "#444", padding: "6px 10px 4px", textTransform: "uppercase", margin: 0 }}>
                      Move to
                    </p>
                    {otherColumns.map((col) => (
                      <div
                        key={col.id}
                        onClick={() => { onMoveToColumn(col.id); setShowMoveMenu(false); }}
                        style={{
                          padding: "6px 10px",
                          fontFamily: "'Space Mono', monospace",
                          fontSize: 9,
                          color: "#aaa",
                          cursor: "pointer",
                          letterSpacing: "0.1em",
                          borderTop: "1px solid #141414",
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = "#141414"; e.currentTarget.style.color = "#ff3c00"; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#aaa"; }}
                      >
                        {col.title}
                      </div>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ── ITEM CONTENT — rendered by type ── */}
      <div style={{ padding: "4px 10px 10px", paddingLeft: item.color ? 14 : 10 }}>
        {item.type === "card" && (
          <CardItem
            item={item}
            isOwn={isOwn}
            onUpdate={onUpdate}
          />
        )}
        {item.type === "checklist" && (
          <ChecklistItem
            item={item}
            entries={checklistEntries}
            isOwn={isOwn}
            onUpdate={onUpdate}
            onAddEntry={onAddChecklistEntry}
            onToggleEntry={onToggleChecklistEntry}
            onUpdateEntry={onUpdateChecklistEntry}
            onDeleteEntry={onDeleteChecklistEntry}
          />
        )}
        {item.type === "scratchpad" && (
          <ScratchpadItem
            item={item}
            isOwn={isOwn}
            onUpdate={onUpdate}
          />
        )}
      </div>

    </motion.div>
  );
}
// ============================================================
// END ITEM CARD
// ============================================================


// ============================================================
// CARD ITEM
// Title + body text. Both editable inline on own board.
// ============================================================
function CardItem({
  item, isOwn, onUpdate,
}: {
  item: GoalItem;
  isOwn: boolean;
  onUpdate: (patch: Partial<GoalItem>) => void;
}) {
  const [editTitle, setEditTitle]     = useState(false);
  const [editContent, setEditContent] = useState(false);
  const [titleDraft, setTitleDraft]   = useState(item.title);
  const [contentDraft, setContentDraft] = useState(item.content);

  function saveTitle() {
    const t = titleDraft.trim();
    if (t && t !== item.title) onUpdate({ title: t });
    setEditTitle(false);
  }

  function saveContent() {
    if (contentDraft !== item.content) onUpdate({ content: contentDraft });
    setEditContent(false);
  }

  return (
    <div>
      {/* Title */}
      {editTitle && isOwn ? (
        <input
          autoFocus
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={saveTitle}
          onKeyDown={(e) => { if (e.key === "Enter") saveTitle(); }}
          style={{ ...inlineInputStyle(true), fontSize: 11, marginBottom: 6 }}
        />
      ) : (
        <p
          onClick={() => isOwn && setEditTitle(true)}
          style={{
            fontFamily: "'Space Mono', monospace",
            fontSize: 11,
            color: isOwn ? "#ddd" : "#999",
            margin: "0 0 6px",
            cursor: isOwn ? "text" : "default",
            lineHeight: 1.4,
          }}
        >
          {item.title}
        </p>
      )}

      {/* Body content */}
      {editContent && isOwn ? (
        <textarea
          autoFocus
          value={contentDraft}
          onChange={(e) => setContentDraft(e.target.value)}
          onBlur={saveContent}
          rows={3}
          style={{
            ...inlineInputStyle(true),
            resize: "vertical",
            fontSize: 10,
            lineHeight: 1.6,
            color: "#999",
            minHeight: 48,
          }}
        />
      ) : (
        <p
          onClick={() => isOwn && setEditContent(true)}
          style={{
            fontFamily: "'Space Mono', monospace",
            fontSize: 10,
            color: item.content ? (isOwn ? "#777" : "#555") : "#2a2a2a",
            margin: 0,
            lineHeight: 1.6,
            cursor: isOwn ? "text" : "default",
            whiteSpace: "pre-wrap",
          }}
        >
          {item.content || (isOwn ? "click to add notes..." : "—")}
        </p>
      )}
    </div>
  );
}
// ============================================================
// END CARD ITEM
// ============================================================


// ============================================================
// CHECKLIST ITEM
// Title + list of checkboxes. Entries can be added,
// toggled, renamed, and deleted on own board.
// ============================================================
function ChecklistItem({
  item, entries, isOwn, onUpdate,
  onAddEntry, onToggleEntry, onUpdateEntry, onDeleteEntry,
}: {
  item: GoalItem;
  entries: ChecklistEntry[];
  isOwn: boolean;
  onUpdate: (patch: Partial<GoalItem>) => void;
  onAddEntry: () => void;
  onToggleEntry: (entry: ChecklistEntry) => void;
  onUpdateEntry: (entry: ChecklistEntry, text: string) => void;
  onDeleteEntry: (entry: ChecklistEntry) => void;
}) {
  const [editTitle, setEditTitle]   = useState(false);
  const [titleDraft, setTitleDraft] = useState(item.title);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [entryDraft, setEntryDraft] = useState("");

  function saveTitle() {
    const t = titleDraft.trim();
    if (t && t !== item.title) onUpdate({ title: t });
    setEditTitle(false);
  }

  const doneCount  = entries.filter((e) => e.done).length;
  const totalCount = entries.length;

  return (
    <div>
      {/* Title */}
      {editTitle && isOwn ? (
        <input
          autoFocus
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={saveTitle}
          onKeyDown={(e) => { if (e.key === "Enter") saveTitle(); }}
          style={{ ...inlineInputStyle(true), fontSize: 11, marginBottom: 6 }}
        />
      ) : (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <p
            onClick={() => isOwn && setEditTitle(true)}
            style={{
              fontFamily: "'Space Mono', monospace",
              fontSize: 11,
              color: isOwn ? "#ddd" : "#999",
              margin: 0,
              cursor: isOwn ? "text" : "default",
            }}
          >
            {item.title}
          </p>
          {/* Progress fraction */}
          {totalCount > 0 && (
            <span style={{ fontFamily: "'Space Mono', monospace", fontSize: 8, color: doneCount === totalCount ? "#ff3c00" : "#444", letterSpacing: "0.1em" }}>
              {doneCount}/{totalCount}
            </span>
          )}
        </div>
      )}

      {/* Progress bar */}
      {totalCount > 0 && (
        <div style={{ height: 1, background: "#161616", marginBottom: 8, overflow: "hidden" }}>
          <motion.div
            animate={{ width: `${(doneCount / totalCount) * 100}%` }}
            transition={{ duration: 0.4 }}
            style={{ height: "100%", background: doneCount === totalCount ? "#ff3c00" : "#333" }}
          />
        </div>
      )}

      {/* Entries */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {entries.map((entry) => (
          <div
            key={entry.id}
            style={{ display: "flex", alignItems: "center", gap: 7 }}
          >
            {/* Checkbox */}
            <div
              onClick={() => isOwn && onToggleEntry(entry)}
              style={{
                width: 10,
                height: 10,
                border: `1px solid ${entry.done ? "#ff3c00" : "#333"}`,
                background: entry.done ? "#ff3c00" : "transparent",
                flexShrink: 0,
                cursor: isOwn ? "pointer" : "default",
                transition: "background 0.15s, border-color 0.15s",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {entry.done && <span style={{ fontSize: 6, color: "#000", lineHeight: 1 }}>✓</span>}
            </div>

            {/* Entry text */}
            {editingEntryId === entry.id && isOwn ? (
              <input
                autoFocus
                value={entryDraft}
                onChange={(e) => setEntryDraft(e.target.value)}
                onBlur={() => { onUpdateEntry(entry, entryDraft); setEditingEntryId(null); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { onUpdateEntry(entry, entryDraft); setEditingEntryId(null); }
                  if (e.key === "Escape") setEditingEntryId(null);
                }}
                style={{ ...inlineInputStyle(true), fontSize: 10, flex: 1 }}
              />
            ) : (
              <p
                onDoubleClick={() => { if (isOwn) { setEditingEntryId(entry.id); setEntryDraft(entry.text); } }}
                style={{
                  fontFamily: "'Space Mono', monospace",
                  fontSize: 10,
                  color: entry.done ? "#444" : (isOwn ? "#aaa" : "#666"),
                  margin: 0,
                  flex: 1,
                  textDecoration: entry.done ? "line-through" : "none",
                  cursor: isOwn ? "pointer" : "default",
                  lineHeight: 1.4,
                }}
              >
                {entry.text}
              </p>
            )}

            {/* Delete entry */}
            {isOwn && (
              <button
                onClick={() => onDeleteEntry(entry)}
                style={{ background: "transparent", border: "none", color: "#222", cursor: "pointer", fontSize: 8, padding: 0, flexShrink: 0 }}
                onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
                onMouseLeave={(e) => (e.currentTarget.style.color = "#222")}
              >
                ✕
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Add entry button */}
      {isOwn && (
        <button
          onClick={onAddEntry}
          style={{
            marginTop: 8,
            background: "transparent",
            border: "none",
            color: "#2a2a2a",
            fontFamily: "'Space Mono', monospace",
            fontSize: 8,
            letterSpacing: "0.2em",
            cursor: "pointer",
            padding: 0,
            textTransform: "uppercase",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "#2a2a2a")}
        >
          + ADD ITEM
        </button>
      )}
    </div>
  );
}
// ============================================================
// END CHECKLIST ITEM
// ============================================================


// ============================================================
// SCRATCHPAD ITEM
// Title + large freeform textarea. Auto-saves on blur.
// ============================================================
function ScratchpadItem({
  item, isOwn, onUpdate,
}: {
  item: GoalItem;
  isOwn: boolean;
  onUpdate: (patch: Partial<GoalItem>) => void;
}) {
  const [editTitle, setEditTitle]     = useState(false);
  const [titleDraft, setTitleDraft]   = useState(item.title);
  const [contentDraft, setContentDraft] = useState(item.content);
  const [focused, setFocused]         = useState(false);

  function saveTitle() {
    const t = titleDraft.trim();
    if (t && t !== item.title) onUpdate({ title: t });
    setEditTitle(false);
  }

  function saveContent() {
    if (contentDraft !== item.content) onUpdate({ content: contentDraft });
    setFocused(false);
  }

  return (
    <div>
      {/* Title */}
      {editTitle && isOwn ? (
        <input
          autoFocus
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={saveTitle}
          onKeyDown={(e) => { if (e.key === "Enter") saveTitle(); }}
          style={{ ...inlineInputStyle(true), fontSize: 11, marginBottom: 6 }}
        />
      ) : (
        <p
          onClick={() => isOwn && setEditTitle(true)}
          style={{
            fontFamily: "'Space Mono', monospace",
            fontSize: 11,
            color: isOwn ? "#ddd" : "#999",
            margin: "0 0 8px",
            cursor: isOwn ? "text" : "default",
          }}
        >
          {item.title}
        </p>
      )}

      {/* Scratchpad textarea / read-only text */}
      {isOwn ? (
        <textarea
          value={contentDraft}
          onChange={(e) => setContentDraft(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={saveContent}
          placeholder="Write anything..."
          rows={4}
          style={{
            width: "100%",
            background: focused ? "#111" : "transparent",
            border: `1px solid ${focused ? "#2a2a2a" : "#111"}`,
            color: "#999",
            fontFamily: "'Space Mono', monospace",
            fontSize: 10,
            lineHeight: 1.7,
            outline: "none",
            resize: "vertical",
            boxSizing: "border-box",
            padding: "6px 8px",
            transition: "background 0.2s, border-color 0.2s",
            minHeight: 72,
          }}
        />
      ) : (
        <p style={{
          fontFamily: "'Space Mono', monospace",
          fontSize: 10,
          color: item.content ? "#666" : "#222",
          margin: 0,
          lineHeight: 1.7,
          whiteSpace: "pre-wrap",
          minHeight: 48,
        }}>
          {item.content || "— empty —"}
        </p>
      )}
    </div>
  );
}
// ============================================================
// END SCRATCHPAD ITEM
// ============================================================


// ============================================================
// ADD ITEM MENU
// Small dropdown with three options: Card, Checklist, Scratchpad.
// ============================================================
function AddItemMenu({
  onSelect, onClose,
}: {
  onSelect: (type: ItemType) => void;
  onClose: () => void;
}) {
  const options: { type: ItemType; icon: string; label: string; desc: string }[] = [
    { type: "card",       icon: "◧", label: "Card",       desc: "Title + notes" },
    { type: "checklist",  icon: "☑", label: "Checklist",  desc: "Subtasks + progress" },
    { type: "scratchpad", icon: "◫", label: "Scratchpad", desc: "Freeform text" },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.15 }}
      style={{
        position: "absolute",
        bottom: "100%",
        left: 0,
        right: 0,
        marginBottom: 4,
        background: "#0d0d0d",
        border: "1px solid #222",
        zIndex: 100,
      }}
    >
      {options.map(({ type, icon, label, desc }) => (
        <div
          key={type}
          onClick={() => onSelect(type)}
          style={{
            padding: "9px 12px",
            cursor: "pointer",
            borderBottom: "1px solid #141414",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = "#141414")}
          onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
        >
          <span style={{ fontSize: 12, color: "#555" }}>{icon}</span>
          <div>
            <p style={{ fontFamily: "'Space Mono', monospace", fontSize: 9, letterSpacing: "0.2em", color: "#ccc", margin: 0, textTransform: "uppercase" }}>
              {label}
            </p>
            <p style={{ fontFamily: "'Space Mono', monospace", fontSize: 7, letterSpacing: "0.15em", color: "#444", margin: 0 }}>
              {desc}
            </p>
          </div>
        </div>
      ))}
    </motion.div>
  );
}
// ============================================================
// END ADD ITEM MENU
// ============================================================


// ============================================================
// COLOR PICKER
// 6 colored dots + a clear option.
// ============================================================
function ColorPicker({
  currentColor, onSelect, onClear,
}: {
  currentColor: string;
  onSelect: (color: string) => void;
  onClear: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      style={{
        position: "absolute",
        top: "100%",
        right: 0,
        marginTop: 4,
        background: "#0d0d0d",
        border: "1px solid #222",
        padding: "8px 10px",
        display: "flex",
        alignItems: "center",
        gap: 6,
        zIndex: 50,
      }}
    >
      {COLORS.map(({ hex, label }) => (
        <button
          key={hex}
          title={label}
          onClick={() => onSelect(hex)}
          style={{
            width: 14,
            height: 14,
            borderRadius: "50%",
            background: hex,
            border: `2px solid ${currentColor === hex ? "#fff" : "transparent"}`,
            cursor: "pointer",
            padding: 0,
            transition: "border-color 0.15s, transform 0.15s",
            transform: currentColor === hex ? "scale(1.2)" : "scale(1)",
          }}
        />
      ))}
      {/* Clear color */}
      <button
        title="No color"
        onClick={onClear}
        style={{
          width: 14,
          height: 14,
          borderRadius: "50%",
          background: "transparent",
          border: "1px solid #333",
          cursor: "pointer",
          padding: 0,
          fontSize: 8,
          color: "#444",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
        onMouseEnter={(e) => (e.currentTarget.style.borderColor = "#ff3c00")}
        onMouseLeave={(e) => (e.currentTarget.style.borderColor = "#333")}
      >
        ✕
      </button>
    </motion.div>
  );
}
// ============================================================
// END COLOR PICKER
// ============================================================