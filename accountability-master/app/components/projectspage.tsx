"use client";

// ============================================================
// PROJECTS PAGE
// Navigable from the side panel.
// Two views:
//   1. PROJECT LIST — grid of cards, tag manager, add button
//   2. PROJECT DETAIL — full page view of a single project
//
// SECTIONS IN DETAIL VIEW:
//   - Overview (title, description, status, deadline, assignees, tags)
//   - Tasks (checklist, reorderable)
//   - Scratchpad (per-user, auto-saves)
//   - Links (URL references, no file upload)
// ============================================================

import { useEffect, useRef, useState, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import { motion, AnimatePresence, Reorder } from "motion/react";
import { pre } from "motion/react-client";

// ============================================================
// TYPES
// ============================================================

type Project = {
  id: string;
  created_by: string;
  title: string;
  description: string;
  status: "not started" | "in progress" | "done";
  deadline: string | null;
  color: string;
  assignees: string[];
  order_index: number;
  created_at: string;
};

type Tag = {
  id: string;
  name: string;
  color: string;
  created_at: string;
};

type ProjectTask = {
  id: string;
  project_id: string;
  text: string;
  done: boolean;
  order_index: number;
  created_by: string;
  created_at: string;
};

type Scratchpad = {
  id: string;
  project_id: string;
  user_id: string;
  content: string;
  updated_at: string;
};

type ProjectLink = {
  id: string;
  project_id: string;
  added_by: string;
  title: string;
  url: string;
  note: string;
  created_at: string;
};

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
// CONSTANTS
// ← CHANGE these if you add more users later
// ============================================================

const USERS = ["krrish", "benaka"] as const;

const STATUS_OPTIONS: Project["status"][] = [
  "not started",
  "in progress",
  "done",
];

// Color options for tags and projects
// ← CHANGE or ADD colors here
const COLORS = [
  "#ff3c00", // orange (accent)
  "#3b82f6", // blue
  "#22c55e", // green
  "#a855f7", // purple
  "#eab308", // yellow
  "#ec4899", // pink
  "#14b8a6", // teal
  "#f97316", // warm orange
];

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

// Status → display color
// ← CHANGE colors per status here
function statusColor(status: Project["status"]): string {
  if (status === "done") return "#22c55e";
  if (status === "in progress") return "#eab308";
  return "#444";
}

// Shared mono text style used throughout
const mono: React.CSSProperties = {
  fontFamily: "'Space Mono', monospace",
};

// Global text size scale — ← CHANGE multipliers here if you want bigger/smaller
const t = {
  xs: 12,   // was 7-8  — meta info, timestamps
  sm: 12,  // was 9-10 — labels, badges, buttons
  md: 14,  // was 11-12 — body text, task text
  lg: 16,  // was 13-14 — card titles
};


// ============================================================
// MAIN EXPORT — PROJECTS PAGE
// Manages which view is showing: list or detail
// ============================================================

export default function ProjectsPage({
  myUserId,
  onClose,
}: {
  myUserId: string;
  onClose: () => void;
}) {
  // ── STATE ────────────────────────────────────────────────
  const [projects, setProjects] = useState<Project[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [tagLinks, setTagLinks] = useState<Record<string, string[]>>({}); // project_id → tag_id[]
  const [activeProject, setActiveProject] = useState<Project | null>(null); // null = list view
  const [showTagManager, setShowTagManager] = useState(false);

  // ── FETCH ON MOUNT ───────────────────────────────────────
  useEffect(() => {
    fetchProjects();
    fetchTags();
    fetchTagLinks();
  }, []);

  // ── REALTIME ─────────────────────────────────────────────
  useEffect(() => {
    const channel = supabase
      .channel("projects-realtime")

      // Projects
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "projects" }, (p) => {
        const newProject = p.new as Project;
        setProjects((prev) => {
          if (prev.find((x) => x.id === newProject.id)) return prev;
          return [...prev, newProject].sort((a, b) => a.order_index - b.order_index);
        });
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "projects" }, (p) => {
        const updated = p.new as Project;
        setProjects((prev) => prev.map((x) => x.id === updated.id ? updated : x));
        // Keep detail view in sync if open
        setActiveProject((prev) => prev?.id === updated.id ? updated : prev);
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "projects" }, (p) => {
        const deleted = p.old as { id: string };
        setProjects((prev) => prev.filter((x) => x.id !== deleted.id));
        setActiveProject((prev) => prev?.id === deleted.id ? null : prev);
      })

      // Tags
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "project_tags" }, (p) => {
        const newTag = p.new as Tag;
        setTags((prev) => prev.find((t) => t.id === newTag.id) ? prev : [...prev, newTag]);
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "project_tags" }, (p) => {
        const deleted = p.old as { id: string };
        setTags((prev) => prev.filter((t) => t.id !== deleted.id));
      })

      // Tag links
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "project_tag_links" }, (p) => {
        const link = p.new as { project_id: string; tag_id: string };
        setTagLinks((prev) => {
          const current = prev[link.project_id] || [];
          if (current.includes(link.tag_id)) return prev;
          return { ...prev, [link.project_id]: [...current, link.tag_id] };
        });
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "project_tag_links" }, (p) => {
        const link = p.old as { project_id: string; tag_id: string };
        setTagLinks((prev) => ({
          ...prev,
          [link.project_id]: (prev[link.project_id] || []).filter((id) => id !== link.tag_id),
        }));
      })

      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, []);

  // ── FETCH FUNCTIONS ──────────────────────────────────────

  async function fetchProjects() {
    const { data } = await supabase
      .from("projects")
      .select("*")
      .order("order_index", { ascending: true });
    if (data) setProjects(data as Project[]);
  }

  async function fetchTags() {
    const { data } = await supabase
      .from("project_tags")
      .select("*")
      .order("created_at", { ascending: true });
    if (data) setTags(data as Tag[]);
  }

  async function fetchTagLinks() {
    const { data } = await supabase
      .from("project_tag_links")
      .select("*");
    if (!data) return;
    // Group tag_ids by project_id
    const grouped: Record<string, string[]> = {};
    data.forEach((row: { project_id: string; tag_id: string }) => {
      if (!grouped[row.project_id]) grouped[row.project_id] = [];
      grouped[row.project_id].push(row.tag_id);
    });
    setTagLinks(grouped);
  }

  // ── PROJECT ACTIONS ──────────────────────────────────────

  async function addProject() {
    const newIndex = projects.length > 0
      ? Math.max(...projects.map((p) => p.order_index)) + 1
      : 0;

    const { data } = await supabase
      .from("projects")
      .insert({
        created_by: myUserId,
        title: "New Project",
        description: "",
        status: "not started",
        color: "",
        assignees: [],
        order_index: newIndex,
      })
      .select()
      .single();

    if (data) {
      setProjects((prev) => [...prev, data as Project]);
    }
  }

  async function deleteProject(id: string) {
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (activeProject?.id === id) setActiveProject(null);
    await supabase.from("projects").delete().eq("id", id);
  }

  async function updateProject(id: string, patch: Partial<Project>) {
    setProjects((prev) => prev.map((p) => p.id === id ? { ...p, ...patch } : p));
    setActiveProject((prev) => prev?.id === id ? { ...prev, ...patch } : prev);
    await supabase.from("projects").update(patch).eq("id", id);
  }

  // ── TAG ACTIONS ──────────────────────────────────────────

  async function addTag(name: string, color: string) {
    const { data } = await supabase
      .from("project_tags")
      .insert({ name, color })
      .select()
      .single();
    if (data) setTags((prev) => [...prev, data as Tag]);
  }

  async function deleteTag(id: string) {
    setTags((prev) => prev.filter((t) => t.id !== id));
    await supabase.from("project_tags").delete().eq("id", id);
  }

  async function toggleTagOnProject(projectId: string, tagId: string) {
    const current = tagLinks[projectId] || [];
    const hasTag = current.includes(tagId);

    if (hasTag) {
      // Remove
      setTagLinks((prev) => ({
        ...prev,
        [projectId]: prev[projectId].filter((id) => id !== tagId),
      }));
      await supabase
        .from("project_tag_links")
        .delete()
        .eq("project_id", projectId)
        .eq("tag_id", tagId);
    } else {
      // Add
      setTagLinks((prev) => ({
        ...prev,
        [projectId]: [...(prev[projectId] || []), tagId],
      }));
      await supabase
        .from("project_tag_links")
        .insert({ project_id: projectId, tag_id: tagId });
    }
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

        {/* ── DETAIL VIEW ── */}
        {activeProject ? (
          <ProjectDetail
            key={activeProject.id}
            project={activeProject}
            myUserId={myUserId}
            tags={tags}
            tagIds={tagLinks[activeProject.id] || []}
            onClose={() => setActiveProject(null)}
            onUpdate={(patch) => updateProject(activeProject.id, patch)}
            onToggleTag={(tagId) => toggleTagOnProject(activeProject.id, tagId)}
          />
        ) : (

          /* ── LIST VIEW ── */
          <motion.div
            key="list"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            style={{ maxWidth: 1100, margin: "0 auto", padding: isMobile ? "32px 20px" : "56px 48px" }}
          >

            {/* ── PAGE HEADER ── */}
            <div style={{ marginBottom: 48 }}>

              {/* Back button */}
              <button
                onClick={onClose}
                style={{
                  ...mono,
                  fontSize: t.sm, letterSpacing: "0.3em", color: "#aaa",
                  background: "transparent", border: "1px solid #2a2a2a",
                  cursor: "pointer", padding: "6px 14px", marginBottom: 24,
                  textTransform: "uppercase", display: "block",
                }}
                onMouseEnter={(e) => { e.currentTarget.style.color = "#ff3c00"; e.currentTarget.style.borderColor = "#ff3c00"; }}
                onMouseLeave={(e) => { e.currentTarget.style.color = "#aaa"; e.currentTarget.style.borderColor = "#2a2a2a"; }}
              >
                ← BACK
              </button>

              {/* Title row */}
              <div style={{ display: "flex", alignItems: isMobile ? "flex-start" : "flex-end", flexDirection: isMobile ? "column" : "row", justifyContent: "space-between", gap: isMobile ? 16 : 0 }}>
                <div>
                  <h1 style={{
                    fontFamily: "'Bebas Neue', sans-serif",
                    fontSize: "clamp(3rem, 7vw, 5.5rem)",
                    letterSpacing: "0.04em", lineHeight: 0.95,
                    color: "#e8e8e8", margin: 0,
                  }}>
                    PROJECTS
                  </h1>
                  <p style={{ ...mono, fontSize: t.sm, letterSpacing: "0.3em", color: "#888", marginTop: 8, textTransform: "uppercase" }}>
                    {projects.length} project{projects.length !== 1 ? "s" : ""}
                  </p>
                </div>

                {/* Action buttons */}
                <div style={{ display: "flex", gap: 10 }}>

                  {/* Tag manager button */}
                  <button
                    onClick={() => setShowTagManager(true)}
                    style={{
                      ...mono, fontSize: t.sm, letterSpacing: "0.2em",
                      color: "#777", background: "transparent",
                      border: "1px solid #1e1e1e", padding: "8px 16px",
                      cursor: "pointer", textTransform: "uppercase",
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.color = "#e8e8e8"; e.currentTarget.style.borderColor = "#444"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.color = "#555"; e.currentTarget.style.borderColor = "#1e1e1e"; }}
                  >
                    ◈ MANAGE TAGS
                  </button>

                  {/* New project button */}
                  <button
                    onClick={addProject}
                    style={{
                      ...mono, fontSize: t.sm, letterSpacing: "0.2em",
                      color: "#000", background: "#ff3c00",
                      border: "none", padding: "8px 16px",
                      cursor: "pointer", textTransform: "uppercase",
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.opacity = "0.85"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.opacity = "1"; }}
                  >
                    + NEW PROJECT
                  </button>

                </div>
              </div>
            </div>

            {/* ── DIVIDER ── */}
            <div style={{ height: 1, background: "#111", marginBottom: 40 }} />

            {/* ── PROJECT GRID ── */}
            {projects.length === 0 ? (
              // Empty state
              <motion.p
                animate={{ opacity: [0.3, 0.1, 0.3] }}
                transition={{ duration: 3, repeat: Infinity }}
                style={{ ...mono, fontSize: t.sm, letterSpacing: "0.25em", color: "#ccc", textAlign: "center", padding: "80px 0", textTransform: "uppercase" }}
              >
                — no projects yet, press + NEW PROJECT to start —
              </motion.p>
            ) : (
              <div style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
                gap: 16,
              }}>
                <AnimatePresence>
                  {projects.map((project) => (
                    <ProjectCard
                      key={project.id}
                      project={project}
                      tags={tags}
                      tagIds={tagLinks[project.id] || []}
                      myUserId={myUserId}
                      onClick={() => setActiveProject(project)}
                      onDelete={() => deleteProject(project.id)}
                      onUpdate={(patch) => updateProject(project.id, patch)}
                      onToggleTag={(tagId) => toggleTagOnProject(project.id, tagId)}
                    />
                  ))}
                </AnimatePresence>
              </div>
            )}

          </motion.div>
        )}
      </AnimatePresence>

      {/* ── TAG MANAGER MODAL ── */}
      <AnimatePresence>
        {showTagManager && (
          <TagManager
            tags={tags}
            onAdd={addTag}
            onDelete={deleteTag}
            onClose={() => setShowTagManager(false)}
          />
        )}
      </AnimatePresence>

    </motion.div>
  );
}
// ============================================================
// END PROJECTS PAGE
// ============================================================


// ============================================================
// PROJECT CARD
// Shows in the list view. Click to open detail.
// Has: color strip, title (inline rename), status badge,
// assignee dots, tags, deadline, delete button on hover.
// ============================================================
function ProjectCard({
  project, tags, tagIds, myUserId,
  onClick, onDelete, onUpdate, onToggleTag,
}: {
  project: Project;
  tags: Tag[];
  tagIds: string[];
  myUserId: string;
  onClick: () => void;
  onDelete: () => void;
  onUpdate: (patch: Partial<Project>) => void;
  onToggleTag: (tagId: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const isMobile = useIsMobile();
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(project.title);
  const [showTagMenu, setShowTagMenu] = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);

  // The tags attached to this project
  const activeTags = tags.filter((t) => tagIds.includes(t.id));

  function saveTitle() {
    const t = titleDraft.trim();
    if (t && t !== project.title) onUpdate({ title: t });
    setEditingTitle(false);
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.2 }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => { setHovered(false); setShowTagMenu(false); setShowColorPicker(false); }}
      style={{
        background: "#080808",
        border: `1px solid ${hovered ? "#2a2a2a" : "#141414"}`,
        position: "relative",
        overflow: "visible",
        transition: "border-color 0.2s",
        cursor: "pointer",
      }}
    >
      {/* ── COLOR STRIP — top border accent ── */}
      {project.color && (
        <div style={{
          height: 3,
          background: project.color,
          boxShadow: `0 0 12px ${project.color}66`,
        }} />
      )}

      {/* ── CARD BODY ── */}
      <div style={{ padding: 24 }}>

        {/* ── TOP ROW: title + controls ── */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 16 }}>

          {/* Title — click to rename, card click to open detail */}
          {editingTitle ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={saveTitle}
              onKeyDown={(e) => { if (e.key === "Enter") saveTitle(); if (e.key === "Escape") setEditingTitle(false); }}
              onClick={(e) => e.stopPropagation()}
              style={{
                background: "transparent", border: "none",
                borderBottom: "1px solid #ff3c00",
                color: "#e8e8e8", ...mono, fontSize: 14,
                outline: "none", flex: 1, padding: "2px 0",
              }}
            />
          ) : (
            <p
              onDoubleClick={(e) => { e.stopPropagation(); setEditingTitle(true); }}
              onClick={onClick}
              style={{
                ...mono, fontSize: t.lg, color: "#e8e8e8",
                margin: 0, flex: 1, lineHeight: 1.4,
                letterSpacing: "0.02em",
              }}
            >
              {project.title}
            </p>
          )}

          {/* Hover controls — color + tag + delete */}
          <AnimatePresence>
            {(hovered || isMobile) && !editingTitle && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                style={{ display: "flex", gap: 5, alignItems: "center", marginLeft: 8, position: "relative" }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Color picker dot */}
                <div
                  onClick={() => { setShowColorPicker((v) => !v); setShowTagMenu(false); }}
                  style={{
                    width: 12, height: 12, borderRadius: "50%",
                    background: project.color || "transparent",
                    border: `1px solid ${project.color || "#444"}`,
                    cursor: "pointer", flexShrink: 0,
                  }}
                />

                {/* Tag toggle button */}
                <button
                  onClick={() => { setShowTagMenu((v) => !v); setShowColorPicker(false); }}
                  style={{
                    ...mono, fontSize: t.xs, letterSpacing: "0.15em",
                    color: "#777", background: "transparent",
                    border: "1px solid #222", padding: "2px 6px",
                    cursor: "pointer", textTransform: "uppercase",
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = "#e8e8e8"; e.currentTarget.style.borderColor = "#555"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = "#555"; e.currentTarget.style.borderColor = "#222"; }}
                >
                  TAG
                </button>

                {/* Delete button - only shows if you created this project*/}
                {project.created_by === myUserId && (
                <button
                  onClick={onDelete}
                  style={{
                    background: "transparent", border: "none",
                    color: "#777", cursor: "pointer", ...mono,
                    fontSize: t.sm, padding: "0 2px",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
                  onMouseLeave={(e) => (e.currentTarget.style.color = "#333")}
                >
                  ✕
                </button>
                )}

                {/* ── COLOR PICKER DROPDOWN ── */}
                <AnimatePresence>
                  {showColorPicker && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      style={{
                        position: "absolute", top: "100%", right: 0,
                        marginTop: 6, background: "#0d0d0d",
                        border: "1px solid #222", padding: "10px 12px",
                        display: "flex", gap: 8, flexWrap: "wrap",
                        zIndex: 50, width: 120,
                      }}
                    >
                      {COLORS.map((hex) => (
                        <div
                          key={hex}
                          onClick={() => { onUpdate({ color: hex }); setShowColorPicker(false); }}
                          style={{
                            width: 14, height: 14, borderRadius: "50%",
                            background: hex, cursor: "pointer",
                            border: `2px solid ${project.color === hex ? "#fff" : "transparent"}`,
                            transform: project.color === hex ? "scale(1.2)" : "scale(1)",
                            transition: "transform 0.15s",
                          }}
                        />
                      ))}
                      {/* Clear color */}
                      <div
                        onClick={() => { onUpdate({ color: "" }); setShowColorPicker(false); }}
                        style={{
                          width: 14, height: 14, borderRadius: "50%",
                          border: "1px solid #444", cursor: "pointer",
                          display: "flex", alignItems: "center", justifyContent: "center",
                        }}
                      >
                        <span style={{ fontSize: t.xs, color: "#888" }}>✕</span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* ── TAG DROPDOWN ── */}
                <AnimatePresence>
                  {showTagMenu && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      style={{
                        position: "absolute", top: "100%", right: 0,
                        marginTop: 6, background: "#0d0d0d",
                        border: "1px solid #222", zIndex: 50,
                        minWidth: 160,
                      }}
                    >
                      {tags.length === 0 ? (
                        <p style={{ ...mono, fontSize: t.xs, letterSpacing: "0.15em", color: "#888", padding: "10px 12px", margin: 0 }}>
                          No tags yet. Use MANAGE TAGS.
                        </p>
                      ) : (
                        tags.map((tag) => {
                          const active = tagIds.includes(tag.id);
                          return (
                            <div
                              key={tag.id}
                              onClick={() => onToggleTag(tag.id)}
                              style={{
                                display: "flex", alignItems: "center", gap: 8,
                                padding: "8px 12px", cursor: "pointer",
                                borderBottom: "1px solid #141414",
                                background: active ? "#141414" : "transparent",
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.background = "#1a1a1a")}
                              onMouseLeave={(e) => (e.currentTarget.style.background = active ? "#141414" : "transparent")}
                            >
                              <div style={{ width: 8, height: 8, borderRadius: "50%", background: tag.color, flexShrink: 0 }} />
                              <span style={{ ...mono, fontSize: t.sm, letterSpacing: "0.15em", color: active ? "#e8e8e8" : "#888", textTransform: "uppercase" }}>
                                {tag.name}
                              </span>
                              {active && <span style={{ marginLeft: "auto", fontSize: t.xs, color: "#ff3c00" }}>✓</span>}
                            </div>
                          );
                        })
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>

              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* ── STATUS BADGE ── */}
        <div style={{ marginBottom: 16 }}>
          <select
            value={project.status}
            onChange={(e) => { e.stopPropagation(); onUpdate({ status: e.target.value as Project["status"] }); }}
            onClick={(e) => e.stopPropagation()}
            style={{
              ...mono, fontSize: t.xs, letterSpacing: "0.2em",
              color: statusColor(project.status),
              background: "transparent", border: `1px solid ${statusColor(project.status)}33`,
              padding: "3px 8px", cursor: "pointer",
              textTransform: "uppercase", outline: "none",
              appearance: "none",
            }}
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s} style={{ background: "#0d0d0d", color: "#e8e8e8" }}>
                {s.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        {/* ── ACTIVE TAGS ── */}
        {activeTags.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 16 }}>
            {activeTags.map((tag) => (
              <span
                key={tag.id}
                style={{
                  ...mono, fontSize: t.xs, letterSpacing: "0.15em",
                  color: tag.color, border: `1px solid ${tag.color}44`,
                  padding: "2px 7px", textTransform: "uppercase",
                }}
              >
                {tag.name}
              </span>
            ))}
          </div>
        )}

        {/* ── ASSIGNEES ── */}
        <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
          {USERS.map((user) => {
            const assigned = project.assignees.includes(user);
            return (
              <div
                key={user}
                onClick={(e) => {
                  e.stopPropagation();
                  const next = assigned
                    ? project.assignees.filter((a) => a !== user)
                    : [...project.assignees, user];
                  onUpdate({ assignees: next });
                }}
                style={{
                  ...mono, fontSize: t.xs, letterSpacing: "0.15em",
                  color: assigned ? "#000" : "#333",
                  background: assigned ? "#ff3c00" : "transparent",
                  border: `1px solid ${assigned ? "#ff3c00" : "#222"}`,
                  padding: "2px 8px", cursor: "pointer",
                  textTransform: "uppercase", userSelect: "none",
                  transition: "all 0.15s",
                }}
              >
                {user}
              </div>
            );
          })}
        </div>

        {/* ── DEADLINE ── */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ ...mono, fontSize: t.xs, letterSpacing: "0.2em", color: "#777", textTransform: "uppercase" }}>
            Due
          </span>
          <input
            type="date"
            value={project.deadline || ""}
            onChange={(e) => { e.stopPropagation(); onUpdate({ deadline: e.target.value || null }); }}
            onClick={(e) => e.stopPropagation()}
            style={{
              ...mono, fontSize: t.xs, color: project.deadline ? "#888" : "#2a2a2a",
              background: "transparent", border: "none",
              outline: "none", cursor: "pointer",
              colorScheme: "dark",
            }}
          />
        </div>

        {/* ── OPEN HINT ── */}
        <div style={{ marginTop: 20, borderTop: "1px solid #0d0d0d", paddingTop: 12 }}>
          <p style={{ ...mono, fontSize: t.xs, letterSpacing: "0.2em", color: "#888", margin: 0, textTransform: "uppercase" }}>
            Click title to open →
          </p>
        </div>

      </div>
    </motion.div>
  );
}
// ============================================================
// END PROJECT CARD
// ============================================================


// ============================================================
// PROJECT DETAIL
// Full page view of one project.
// Sections: Overview · Tasks · Scratchpad · Links
// ============================================================
function ProjectDetail({
  project, myUserId, tags, tagIds,
  onClose, onUpdate, onToggleTag,
}: {
  project: Project;
  myUserId: string;
  tags: Tag[];
  tagIds: string[];
  onClose: () => void;
  onUpdate: (patch: Partial<Project>) => void;
  onToggleTag: (tagId: string) => void;
}) {
  // ── STATE ────────────────────────────────────────────────
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  const [scratchpads, setScratchpads] = useState<Scratchpad[]>([]);
  const [links, setLinks] = useState<ProjectLink[]>([]);
  const [newTaskText, setNewTaskText] = useState("");
  const [newLinkTitle, setNewLinkTitle] = useState("");
  const [newLinkUrl, setNewLinkUrl] = useState("");
  const [newLinkNote, setNewLinkNote] = useState("");
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(project.title);

  const saveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMobile = useIsMobile();
  const friendId = myUserId === "krrish" ? "benaka" : "krrish";
  const isAssigned = project.assignees.includes(myUserId); // Can only edit if assigned. (Fixed for now, but can expand later)
  const myPad = scratchpads.find((s) => s.user_id === myUserId);
  const friendPad = scratchpads.find((s) => s.user_id === friendId);
  const activeTags = tags.filter((t) => tagIds.includes(t.id));
  const pendingTasks = tasks.filter((t) => !t.done);
  const doneTasks = tasks.filter((t) => t.done);

  // ── FETCH ON MOUNT ───────────────────────────────────────
  useEffect(() => {
    fetchTasks();
    fetchScratchpads();
    fetchLinks();
  }, [project.id]);

  // ── REALTIME ─────────────────────────────────────────────
  useEffect(() => {
    const channel = supabase
      .channel(`project-detail-${project.id}`)

      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "project_tasks",
        filter: `project_id=eq.${project.id}`
      }, (p) => {
        const newTask = p.new as ProjectTask;
        setTasks((prev) => {
          if (prev.find((t) => t.id === newTask.id)) return prev;
          return [...prev, newTask].sort((a, b) => a.order_index - b.order_index);
        });
      })
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "project_tasks",
        filter: `project_id=eq.${project.id}`
      }, (p) => {
        setTasks((prev) => prev.map((t) => t.id === (p.new as ProjectTask).id ? p.new as ProjectTask : t));
      })
      .on("postgres_changes", {
        event: "DELETE", schema: "public", table: "project_tasks",
        filter: `project_id=eq.${project.id}`
      }, (p) => {
        setTasks((prev) => prev.filter((t) => t.id !== (p.old as { id: string }).id));
      })

      .on("postgres_changes", {
        event: "*", schema: "public", table: "project_scratchpads",
        filter: `project_id=eq.${project.id}`
      }, (p) => {
        const pad = p.new as Scratchpad;
        setScratchpads((prev) => {
          const exists = prev.find((s) => s.id === pad.id);
          return exists ? prev.map((s) => s.id === pad.id ? pad : s) : [...prev, pad];
        });
      })

      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "project_links",
        filter: `project_id=eq.${project.id}`
      }, (p) => {
        const newLink = p.new as ProjectLink;
        setLinks((prev) => prev.find((l) => l.id === newLink.id) ? prev : [newLink, ...prev]);
      })
      .on("postgres_changes", {
        event: "DELETE", schema: "public", table: "project_links",
        filter: `project_id=eq.${project.id}`
      }, (p) => {
        const oldLink = p.old as { id: string };
        setLinks((prev) => prev.filter((l) => l.id !== oldLink.id));
      })

      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [project.id]);

  // ── FETCH FUNCTIONS ──────────────────────────────────────

  async function fetchTasks() {
    const { data } = await supabase
      .from("project_tasks")
      .select("*")
      .eq("project_id", project.id)
      .order("order_index", { ascending: true });
    if (data) setTasks(data as ProjectTask[]);
  }

  async function fetchScratchpads() {
    const { data } = await supabase
      .from("project_scratchpads")
      .select("*")
      .eq("project_id", project.id);
    if (data) setScratchpads(data as Scratchpad[]);
  }

  async function fetchLinks() {
    const { data } = await supabase
      .from("project_links")
      .select("*")
      .eq("project_id", project.id)
      .order("created_at", { ascending: false });
    if (data) setLinks(data as ProjectLink[]);
  }

  // ── TASK ACTIONS ─────────────────────────────────────────

  async function addTask() {
    const text = newTaskText.trim();
    if (!text) return;
    const newIndex = tasks.length > 0
      ? Math.max(...tasks.map((t) => t.order_index)) + 1 : 0;

    const { data } = await supabase
      .from("project_tasks")
      .insert({ project_id: project.id, text, done: false, order_index: newIndex, created_by: myUserId })
      .select().single();

    if (data) setTasks((prev) => prev.find((t) => t.id === (data as ProjectTask).id) ? prev : [...prev, data as ProjectTask]);
    setNewTaskText("");
  }

  async function toggleTask(task: ProjectTask) {
    const done = !task.done;
    setTasks((prev) => prev.map((t) => t.id === task.id ? { ...t, done } : t));
    await supabase.from("project_tasks").update({ done }).eq("id", task.id);
  }

  async function deleteTask(id: string) {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    await supabase.from("project_tasks").delete().eq("id", id);
  }

  async function reorderTasks(newOrder: ProjectTask[]) {
    setTasks(newOrder);
    for (let i = 0; i < newOrder.length; i++) {
      await supabase.from("project_tasks").update({ order_index: i }).eq("id", newOrder[i].id);
    }
  }

  // ── SAVE SCRATCHPAD ──────────────────────────────────────
  // Uses upsert instead of insert/update so it doesn't matter
  // whether a row already exists — it just always saves correctly.
  // bug fix: text disappears on revisit
  const saveScratchpad = useCallback(async (content: string) => {
    setSavingNote(true);
    await supabase.from("project_scratchpads")
      .upsert(
        { project_id: project.id, user_id: myUserId, content, updated_at: new Date().toISOString() },
        { onConflict: "project_id,user_id" }  // ← match on these two columns
      );
    setSavingNote(false);
    setNoteSaved(true);
    setTimeout(() => setNoteSaved(false), 1800);
  }, [myUserId, project.id]);  // ← myPad removed from deps, no longer needed

  function handleScratchpadChange(content: string) {
    setScratchpads((prev) => {
      const exists = prev.find((s) => s.user_id === myUserId);
      if (exists) return prev.map((s) => s.user_id === myUserId ? { ...s, content } : s);
      return [...prev, { id: "temp", project_id: project.id, user_id: myUserId, content, updated_at: new Date().toISOString() }];
    });
    if (saveTimeout.current) clearTimeout(saveTimeout.current);
    saveTimeout.current = setTimeout(() => saveScratchpad(content), 800);
  }

  // ── LINK ACTIONS ─────────────────────────────────────────

  async function addLink() {
    const title = newLinkTitle.trim();
    const url = newLinkUrl.trim();
    if (!title || !url) return;

    const { data } = await supabase
      .from("project_links")
      .insert({ project_id: project.id, added_by: myUserId, title, url, note: newLinkNote.trim() })
      .select().single();

    if (data) setLinks((prev) => prev.find((l) => l.id === (data as ProjectLink).id) ? prev : [data as ProjectLink, ...prev]);
    setNewLinkTitle(""); setNewLinkUrl(""); setNewLinkNote("");
    setShowLinkForm(false);
  }

  async function deleteLink(id: string) {
    setLinks((prev) => prev.filter((l) => l.id !== id));
    await supabase.from("project_links").delete().eq("id", id);
  }

  // ── TITLE SAVE ───────────────────────────────────────────

  function saveTitle() {
    const t = titleDraft.trim();
    if (t && t !== project.title) onUpdate({ title: t });
    setEditingTitle(false);
  }

  // ── RENDER ───────────────────────────────────────────────
  return (
    <motion.div
      key="detail"
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ type: "spring", stiffness: 280, damping: 30 }}
      style={{ maxWidth: 1100, margin: "0 auto", padding: isMobile ? "32px 20px" : "56px 48px", minHeight: "100vh" }}
    >

      {/* ── BACK BUTTON ── */}
      <button
        onClick={onClose}
        style={{
          ...mono, fontSize: t.sm, letterSpacing: "0.3em", color: "#aaa",
          background: "transparent", border: "1px solid #2a2a2a",
          cursor: "pointer", padding: "6px 14px", marginBottom: 32,
          textTransform: "uppercase", display: "block",
        }}
        onMouseEnter={(e) => { e.currentTarget.style.color = "#ff3c00"; e.currentTarget.style.borderColor = "#ff3c00"; }}
        onMouseLeave={(e) => { e.currentTarget.style.color = "#aaa"; e.currentTarget.style.borderColor = "#2a2a2a"; }}
      >
        ← PROJECTS
      </button>

      {/* ── PROJECT TITLE (editable) ── */}
      {editingTitle ? (
        <input
          autoFocus
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={saveTitle}
          onKeyDown={(e) => { if (e.key === "Enter") saveTitle(); }}
          style={{
            fontFamily: "'Bebas Neue', sans-serif",
            fontSize: "clamp(3rem, 7vw, 5.5rem)",
            letterSpacing: "0.04em", lineHeight: 0.95,
            color: "#e8e8e8", background: "transparent",
            border: "none", borderBottom: "2px solid #ff3c00",
            outline: "none", width: "100%", marginBottom: 8,
          }}
        />
      ) : (
        <h1
          onDoubleClick={() => isAssigned && setEditingTitle(true)} // only allow editing if assigned. (fixed for now, can expand later)
          style={{
            fontFamily: "'Bebas Neue', sans-serif",
            fontSize: "clamp(3rem, 7vw, 5.5rem)",
            letterSpacing: "0.04em", lineHeight: 0.95,
            color: project.color || "#e8e8e8", margin: "0 0 8px",
            cursor: "text",
            // Glow if project has a color
            textShadow: project.color ? `0 0 40px ${project.color}33` : "none",
          }}
        >
          {project.title}
        </h1>
      )}

      {/* ── META ROW: status · assignees · tags · deadline ── */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", marginBottom: 8 }}>

        {/* Status */}
        <select
          value={project.status}
          onChange={(e) => isAssigned && onUpdate({ status: e.target.value as Project["status"] })} // includes below
          disabled={!isAssigned} // only allow status change if assigned. (fixed for now, can expand later)
          style={{
            ...mono, fontSize: t.xs, letterSpacing: "0.2em",
            color: statusColor(project.status),
            background: "transparent", border: `1px solid ${statusColor(project.status)}44`,
            padding: "4px 10px", cursor: "pointer",
            textTransform: "uppercase", outline: "none", appearance: "none",
          }}
        >
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s} style={{ background: "#0d0d0d", color: "#e8e8e8" }}>
              {s.toUpperCase()}
            </option>
          ))}
        </select>

        {/* Assignees */}
        {USERS.map((user) => {
          const assigned = project.assignees.includes(user);
          return (
            <div
              key={user}
              onClick={() => {
                if (!isAssigned) return; // only allow assignee changes if assigned. (fixed for now, can expand later)
                const next = assigned
                  ? project.assignees.filter((a) => a !== user)
                  : [...project.assignees, user];
                onUpdate({ assignees: next });
              }}
              style={{
                ...mono, fontSize: t.xs, letterSpacing: "0.15em",
                color: assigned ? "#000" : "#444",
                background: assigned ? "#ff3c00" : "transparent",
                border: `1px solid ${assigned ? "#ff3c00" : "#333"}`,
                padding: "3px 10px", cursor: "pointer",
                textTransform: "uppercase", transition: "all 0.15s",
              }}
            >
              {user}
            </div>
          );
        })}

        {/* Tags */}
        {activeTags.map((tag) => (
          <span
            key={tag.id}
            style={{
              ...mono, fontSize: t.xs, letterSpacing: "0.15em",
              color: tag.color, border: `1px solid ${tag.color}44`,
              padding: "3px 8px", textTransform: "uppercase",
            }}
          >
            {tag.name}
          </span>
        ))}

        {/* Deadline */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ ...mono, fontSize: t.xs, letterSpacing: "0.2em", color: "#777", textTransform: "uppercase" }}>Due</span>
          <input
            type="date"
            value={project.deadline || ""}
            onChange={(e) => isAssigned && onUpdate({ deadline: e.target.value || null })} // includes below
            disabled={!isAssigned} // only allow deadline change if assigned. (fixed for now, can expand later)
            style={{
              ...mono, fontSize: t.xs, color: project.deadline ? "#888" : "#333",
              background: "transparent", border: "none", outline: "none",
              cursor: "pointer", colorScheme: "dark",
            }}
          />
        </div>
      </div>

      {/* ── DOUBLE CLICK HINT ── */}
      <p style={{ ...mono, fontSize: t.xs, letterSpacing: "0.2em", color: "#888", marginBottom: 48, textTransform: "uppercase" }}>
        Double-click title to rename
      </p>

      {/* ── DIVIDER ── */}
      <div style={{ height: 1, background: "#111", marginBottom: 48 }} />

      {/* ════════════════════════════════════════════════════
          DETAIL SECTIONS — two column layout
          Left: Tasks (wider) | Right: Scratchpad + Links
      ════════════════════════════════════════════════════ */}
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 380px", gap: 40, alignItems: "start" }}>

        {/* ── LEFT: TASKS ── */}
        <div>
          <SectionHeader label="TASKS" icon="◎" count={`${doneTasks.length}/${tasks.length} done`} />

          {/* Add task input */}
          <div style={{
            display: "flex", gap: 0, border: "1px solid #1e1e1e",
            background: "#080808", marginBottom: 20,
          }}
            onFocusCapture={(e) => (e.currentTarget.style.borderColor = "#ff3c00")}
            onBlurCapture={(e) => (e.currentTarget.style.borderColor = "#1e1e1e")}
          >
            <input
              value={newTaskText}
              onChange={(e) => setNewTaskText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addTask()}
              disabled={!isAssigned} // only allow adding tasks if assigned. (fixed for now, can expand later)
              placeholder={isAssigned ? "Add a task..." : "Read Only"} // User hint when disabled
              style={{
                flex: 1, padding: "10px 14px", background: "transparent",
                border: "none", color: "#e8e8e8", ...mono,
                fontSize: t.md, outline: "none",
              }}
            />
            <button
              onClick={addTask}
              disabled={!newTaskText.trim() || !isAssigned} // only allow adding if there's text and user is assigned. (fixed for now)
              style={{
                padding: "10px 16px",
                background: newTaskText.trim() ? "#ff3c00" : "transparent",
                border: "none", color: newTaskText.trim() ? "#000" : "#333",
                ...mono, fontSize: t.sm, letterSpacing: "0.2em",
                cursor: newTaskText.trim() ? "pointer" : "default",
                transition: "all 0.2s", textTransform: "uppercase",
              }}
            >
              ADD
            </button>
          </div>

          {/* Task list — reorderable */}
          {tasks.length === 0 ? (
            <p style={{ ...mono, fontSize: t.sm, letterSpacing: "0.2em", color: "#888", textTransform: "uppercase", padding: "24px 0" }}>
              — no tasks yet —
            </p>
          ) : (
            <>
              {/* Pending tasks — draggable */}
              <Reorder.Group
                axis="y"
                values={pendingTasks}
                onReorder={reorderTasks}
                style={{ listStyle: "none", padding: 0, margin: "0 0 8px" }}
              >
                <AnimatePresence>
                  {pendingTasks.map((task) => (
                    <Reorder.Item key={task.id} value={task} style={{ listStyle: "none" }}>
                      <TaskRow
                        task={task}
                        myUserId={myUserId}
                        isAssigned={isAssigned} // only allow toggling/deleting if assigned. (fixed for now, can expand later)
                        onToggle={() => isAssigned ? toggleTask(task) : undefined}
                        onDelete={() => isAssigned ?deleteTask(task.id) : undefined}
                      />
                    </Reorder.Item>
                  ))}
                </AnimatePresence>
              </Reorder.Group>

              {/* Completed tasks — static, collapsed style */}
              {doneTasks.length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <p style={{ ...mono, fontSize: t.xs, letterSpacing: "0.25em", color: "#777", textTransform: "uppercase", marginBottom: 8 }}>
                    Completed ({doneTasks.length})
                  </p>
                  {doneTasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      myUserId={myUserId}
                      isAssigned={isAssigned} // only allow toggling/deleting if assigned. (fixed for now, can expand later)
                      onToggle={() => isAssigned ? toggleTask(task) : undefined}
                      onDelete={() => isAssigned ? deleteTask(task.id) : undefined}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* ── RIGHT COLUMN: SCRATCHPAD + LINKS ── */}
        <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>

          {/* ── SCRATCHPAD SECTION ── */}
          <div>
            <SectionHeader label="SCRATCHPAD" icon="◧" />

            {/* Your scratchpad */}
            <ScratchpadBox
              label={`${myUserId.toUpperCase()} (YOU)`}
              content={myPad?.content ?? ""}
              updatedAt={myPad?.updated_at}
              isEditable={true}
              savingNote={savingNote}
              noteSaved={noteSaved}
              onChange={handleScratchpadChange}
            />

            {/* Friend's scratchpad — read only */}
            <div style={{ marginTop: 10 }}>
              <ScratchpadBox
                label={`${friendId.toUpperCase()}`}
                content={friendPad?.content ?? ""}
                updatedAt={friendPad?.updated_at}
                isEditable={false}
              />
            </div>
          </div>

          {/* ── LINKS SECTION ── */}
          <div>
            <SectionHeader label="LINKS" icon="◈" />

            {/* Add link button */}
            {!showLinkForm ? (
              isAssigned && <button // only show add link button if assigned. (fixed for now, can expand later)
                onClick={() => setShowLinkForm(true)}
                style={{
                  ...mono, fontSize: t.xs, letterSpacing: "0.2em",
                  color: "#888", background: "transparent",
                  border: "1px dashed #222", padding: "8px 0",
                  cursor: "pointer", textTransform: "uppercase",
                  width: "100%", marginBottom: 12,
                  transition: "border-color 0.2s, color 0.2s",
                }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#ff3c00"; e.currentTarget.style.color = "#ff3c00"; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = "#222"; e.currentTarget.style.color = "#444"; }}
              >
                + ADD LINK
              </button>
            ) : (
              // Link form
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                style={{ background: "#080808", border: "1px solid #1e1e1e", padding: 16, marginBottom: 12 }}
              >
                {[
                  { placeholder: "Title", value: newLinkTitle, setter: setNewLinkTitle },
                  { placeholder: "URL (https://...)", value: newLinkUrl, setter: setNewLinkUrl },
                  { placeholder: "Note (optional)", value: newLinkNote, setter: setNewLinkNote },
                ].map(({ placeholder, value, setter }) => (
                  <input
                    key={placeholder}
                    placeholder={placeholder}
                    value={value}
                    onChange={(e) => setter(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addLink()}
                    style={{
                      display: "block", width: "100%", background: "transparent",
                      border: "none", borderBottom: "1px solid #1e1e1e",
                      color: "#e8e8e8", ...mono, fontSize: t.sm,
                      outline: "none", padding: "8px 0", marginBottom: 8,
                      boxSizing: "border-box",
                    }}
                    onFocus={(e) => (e.target.style.borderBottomColor = "#ff3c00")}
                    onBlur={(e) => (e.target.style.borderBottomColor = "#1e1e1e")}
                  />
                ))}
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <button
                    onClick={addLink}
                    style={{
                      ...mono, fontSize: t.xs, letterSpacing: "0.2em",
                      color: "#000", background: "#ff3c00", border: "none",
                      padding: "6px 14px", cursor: "pointer", textTransform: "uppercase",
                    }}
                  >
                    SAVE
                  </button>
                  <button
                    onClick={() => setShowLinkForm(false)}
                    style={{
                      ...mono, fontSize: t.xs, letterSpacing: "0.2em",
                      color: "#888", background: "transparent",
                      border: "1px solid #222", padding: "6px 14px",
                      cursor: "pointer", textTransform: "uppercase",
                    }}
                  >
                    CANCEL
                  </button>
                </div>
              </motion.div>
            )}

            {/* Link list */}
            {links.length === 0 ? (
              <p style={{ ...mono, fontSize: t.xs, letterSpacing: "0.2em", color: "#888", textTransform: "uppercase" }}>
                — no links yet —
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <AnimatePresence>
                  {links.map((link) => (
                    <LinkRow
                      key={link.id}
                      link={link}
                      myUserId={myUserId}
                      onDelete={() => deleteLink(link.id)}
                    />
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>

        </div>
        {/* ── END RIGHT COLUMN ── */}

      </div>
    </motion.div>
  );
}
// ============================================================
// END PROJECT DETAIL
// ============================================================


// ============================================================
// SECTION HEADER
// Consistent label used above each section in the detail view.
// ← CHANGE icon or label to rename a section visually
// ============================================================
function SectionHeader({ label, icon, count }: { label: string; icon: string; count?: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: t.md, color: "#ff3c00" }}>{icon}</span>
        <span style={{ fontFamily: "'Space Mono', monospace", fontSize: t.sm, letterSpacing: "0.3em", color: "#888", textTransform: "uppercase" }}>
          {label}
        </span>
      </div>
      {count && (
        <span style={{ fontFamily: "'Space Mono', monospace", fontSize: t.xs, letterSpacing: "0.15em", color: "#777" }}>
          {count}
        </span>
      )}
    </div>
  );
}


// ============================================================
// TASK ROW
// Single task inside a project. Checkbox, text, delete.
// ============================================================
function TaskRow({
  task, myUserId, isAssigned, onToggle, onDelete,
}: {
  task: ProjectTask;
  myUserId: string;
  isAssigned: boolean; //checks if user is assigned to project (fixed for now)
  onToggle: () => void;
  onDelete: () => void;
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <motion.div
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, height: 0 }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: "flex", alignItems: "center", gap: 10,
        padding: "9px 12px", marginBottom: 4,
        border: `1px solid ${hovered ? "#2a2a2a" : "#141414"}`,
        background: hovered ? "#080808" : "transparent",
        transition: "border-color 0.15s, background 0.15s",
      }}
    >
      {/* Checkbox */}
      <div
        onClick={onToggle}
        style={{
          width: 12, height: 12, flexShrink: 0,
          border: `1px solid ${task.done ? "#ff3c00" : "#333"}`,
          background: task.done ? "#ff3c00" : "transparent",
          cursor: "pointer", display: "flex",
          alignItems: "center", justifyContent: "center",
          transition: "all 0.15s",
        }}
      >
        {task.done && <span style={{ fontSize: t.xs, color: "#000" }}>✓</span>}
      </div>

      {/* Text */}
      <p style={{
        fontFamily: "'Space Mono', monospace", fontSize: t.md,
        color: task.done ? "#333" : "#ccc", margin: 0, flex: 1,
        textDecoration: task.done ? "line-through" : "none",
        transition: "color 0.2s",
      }}>
        {task.text}
      </p>

      {/* Added by */}
      <span style={{ fontFamily: "'Space Mono', monospace", fontSize: t.xs, letterSpacing: "0.15em", color: "#888", flexShrink: 0 }}>
        {task.created_by === myUserId ? "YOU" : task.created_by.toUpperCase()}
      </span>

      {/* Delete — hover only */}
      <AnimatePresence>
        {/* Only show delete button if user is assigned to project (fixed for now)*/}
        {hovered && task.created_by === myUserId && (
          <motion.button
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onDelete}
            style={{
              background: "transparent", border: "none",
              color: "#777", cursor: "pointer",
              fontFamily: "'Space Mono', monospace", fontSize: t.sm,
              padding: "0 2px", flexShrink: 0,
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
            onMouseLeave={(e) => (e.currentTarget.style.color = "#333")}
          >
            ✕
          </motion.button>
        )}
      </AnimatePresence>
    </motion.div>
  );
}


// ============================================================
// SCRATCHPAD BOX
// Editable textarea for own note, read-only for friend.
// Auto-saves with debounce. Shows SAVING / SAVED flash.
// ============================================================
function ScratchpadBox({
  label, content, updatedAt, isEditable,
  savingNote, noteSaved, onChange,
}: {
  label: string;
  content: string;
  updatedAt?: string;
  isEditable: boolean;
  savingNote?: boolean;
  noteSaved?: boolean;
  onChange?: (v: string) => void;
}) {
  const [focused, setFocused] = useState(false);

  return (
    <div style={{
      background: "#080808",
      border: `1px solid ${focused ? "#ff3c00" : "#141414"}`,
      padding: 14, transition: "border-color 0.2s",
    }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <span style={{ fontFamily: "'Space Mono', monospace", fontSize: t.xs, letterSpacing: "0.2em", color: focused ? "#ff3c00" : "#444", textTransform: "uppercase", transition: "color 0.2s" }}>
          {label}
        </span>
        <AnimatePresence>
          {savingNote && <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} style={{ fontFamily: "'Space Mono', monospace", fontSize: t.xs, color: "#888" }}>SAVING...</motion.span>}
          {noteSaved && !savingNote && <motion.span key="saved" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} style={{ fontFamily: "'Space Mono', monospace", fontSize: t.xs, color: "#ff3c00" }}>SAVED ✓</motion.span>}
        </AnimatePresence>
      </div>

      {/* Content */}
      {isEditable ? (
        <textarea
          value={content}
          onChange={(e) => onChange?.(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Write anything..."
          rows={4}
          style={{
            width: "100%", background: "transparent", border: "none",
            color: "#ccc", fontFamily: "'Space Mono', monospace",
            fontSize: t.sm, lineHeight: 1.7, outline: "none",
            resize: "vertical", boxSizing: "border-box", minHeight: 80,
          }}
        />
      ) : (
        <p style={{
          fontFamily: "'Space Mono', monospace", fontSize: t.sm,
          color: content ? "#666" : "#222", margin: 0,
          lineHeight: 1.7, whiteSpace: "pre-wrap", minHeight: 48,
        }}>
          {content || "— nothing written yet —"}
        </p>
      )}

      {/* Last updated */}
      {updatedAt && (
        <p style={{ fontFamily: "'Space Mono', monospace", fontSize: t.xs, color: "#222", marginTop: 6, marginBottom: 0 }}>
          Updated {timeAgo(updatedAt)}
        </p>
      )}
    </div>
  );
}


// ============================================================
// LINK ROW
// One reference link inside the project.
// Shows title, URL (truncated), note, added-by, delete.
// ============================================================
function LinkRow({
  link, myUserId, onDelete,
}: {
  link: ProjectLink;
  myUserId: string;
  onDelete: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const isOwn = link.added_by === myUserId;

  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        background: "#080808",
        border: `1px solid ${hovered ? "#2a2a2a" : "#141414"}`,
        padding: "10px 12px",
        transition: "border-color 0.15s",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        {/* Title — clickable link */}
        <a
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            fontFamily: "'Space Mono', monospace", fontSize: t.sm,
            color: hovered ? "#ff3c00" : "#ccc",
            textDecoration: "none", flex: 1,
            transition: "color 0.15s",
          }}
        >
          {link.title} ↗
        </a>

        {/* Delete — own links only */}
        <AnimatePresence>
          {hovered && isOwn && (
            <motion.button
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onDelete}
              style={{
                background: "transparent", border: "none",
                color: "#777", cursor: "pointer",
                fontFamily: "'Space Mono', monospace",
                fontSize: t.sm, padding: "0 0 0 8px",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
              onMouseLeave={(e) => (e.currentTarget.style.color = "#333")}
            >
              ✕
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* URL preview */}
      <p style={{
        fontFamily: "'Space Mono', monospace", fontSize: t.xs,
        color: "#777", margin: "3px 0 0",
        whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
      }}>
        {link.url}
      </p>

      {/* Note */}
      {link.note && (
        <p style={{ fontFamily: "'Space Mono', monospace", fontSize: t.xs, color: "#777", margin: "5px 0 0", lineHeight: 1.5 }}>
          {link.note}
        </p>
      )}

      {/* Meta */}
      <p style={{ fontFamily: "'Space Mono', monospace", fontSize: t.xs, letterSpacing: "0.15em", color: "#888", margin: "5px 0 0" }}>
        {isOwn ? "YOU" : link.added_by.toUpperCase()} · {timeAgo(link.created_at)}
      </p>
    </motion.div>
  );
}


// ============================================================
// TAG MANAGER MODAL
// Create new tags with a name and color.
// Delete existing tags.
// ← Open this from the MANAGE TAGS button on the list view
// ============================================================
function TagManager({
  tags, onAdd, onDelete, onClose,
}: {
  tags: Tag[];
  onAdd: (name: string, color: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(COLORS[0]);

  function handleAdd() {
    const n = name.trim();
    if (!n) return;
    onAdd(n, color);
    setName("");
    setColor(COLORS[0]);
  }

  return (
    // ── BACKDROP ──
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, zIndex: 400,
        background: "rgba(0,0,0,0.85)",
        display: "flex", alignItems: "center", justifyContent: "center",
      }}
    >
      {/* ── MODAL ── */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 16 }}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%", maxWidth: 400,
          background: "#0d0d0d", border: "1px solid #222",
          padding: 36,
        }}
      >
        <h2 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: "2rem", letterSpacing: "0.1em", color: "#ff3c00", margin: "0 0 24px" }}>
          MANAGE TAGS
        </h2>

        {/* ── CREATE NEW TAG ── */}
        <div style={{ marginBottom: 24 }}>
          <p style={{ fontFamily: "'Space Mono', monospace", fontSize: t.xs, letterSpacing: "0.3em", color: "#888", marginBottom: 10, textTransform: "uppercase" }}>
            New Tag
          </p>

          {/* Name input */}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAdd()}
            placeholder="Tag name..."
            style={{
              display: "block", width: "100%",
              background: "#000", border: "1px solid #222",
              color: "#e8e8e8", fontFamily: "'Space Mono', monospace",
              fontSize: t.md, outline: "none", padding: "9px 12px",
              marginBottom: 12, boxSizing: "border-box",
            }}
            onFocus={(e) => (e.target.style.borderColor = "#ff3c00")}
            onBlur={(e) => (e.target.style.borderColor = "#222")}
          />

          {/* Color picker */}
          <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
            {COLORS.map((hex) => (
              <div
                key={hex}
                onClick={() => setColor(hex)}
                style={{
                  width: 16, height: 16, borderRadius: "50%",
                  background: hex, cursor: "pointer",
                  border: `2px solid ${color === hex ? "#fff" : "transparent"}`,
                  transform: color === hex ? "scale(1.25)" : "scale(1)",
                  transition: "transform 0.15s",
                }}
              />
            ))}
          </div>

          {/* Add button */}
          <button
            onClick={handleAdd}
            style={{
              fontFamily: "'Space Mono', monospace", fontSize: t.sm,
              letterSpacing: "0.25em", color: "#000", background: "#ff3c00",
              border: "none", padding: "9px 20px", cursor: "pointer",
              textTransform: "uppercase",
            }}
          >
            CREATE TAG
          </button>
        </div>

        {/* ── EXISTING TAGS ── */}
        <div style={{ borderTop: "1px solid #1a1a1a", paddingTop: 20 }}>
          <p style={{ fontFamily: "'Space Mono', monospace", fontSize: t.xs, letterSpacing: "0.3em", color: "#888", marginBottom: 12, textTransform: "uppercase" }}>
            Existing Tags
          </p>
          {tags.length === 0 ? (
            <p style={{ fontFamily: "'Space Mono', monospace", fontSize: t.sm, color: "#888" }}>— none yet —</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {tags.map((tag) => (
                <div key={tag.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderBottom: "1px solid #141414" }}>
                  <div style={{ width: 10, height: 10, borderRadius: "50%", background: tag.color, flexShrink: 0 }} />
                  <span style={{ fontFamily: "'Space Mono', monospace", fontSize: t.sm, letterSpacing: "0.1em", color: "#aaa", flex: 1 }}>
                    {tag.name}
                  </span>
                  <button
                    onClick={() => onDelete(tag.id)}
                    style={{
                      background: "transparent", border: "none",
                      color: "#777", cursor: "pointer",
                      fontFamily: "'Space Mono', monospace", fontSize: t.sm,
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
                    onMouseLeave={(e) => (e.currentTarget.style.color = "#333")}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Close */}
        <button
          onClick={onClose}
          style={{
            marginTop: 24, width: "100%", padding: "10px 0",
            background: "transparent", color: "#888",
            border: "1px solid #222", fontFamily: "'Space Mono', monospace",
            fontSize: t.sm, letterSpacing: "0.25em", textTransform: "uppercase",
            cursor: "pointer",
          }}
          onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#444"; e.currentTarget.style.color = "#888"; }}
          onMouseLeave={(e) => { e.currentTarget.style.borderColor = "#222"; e.currentTarget.style.color = "#444"; }}
        >
          CLOSE
        </button>
      </motion.div>
    </motion.div>
  );
}
// ============================================================
// END TAG MANAGER
// ============================================================