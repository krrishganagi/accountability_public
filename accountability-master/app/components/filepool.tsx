"use client";

// ============================================================
// FILE POOL COMPONENT
// A thin strip on the left that expands into a floating window.
// Handles file upload, realtime sync, download, delete,
// image thumbnails, and a 50MB storage cap indicator.
// Visual features: pulsing new-file dot, glowing storage bar,
// upload progress glow, friend-file flash on arrival.
// ============================================================

import { useEffect, useRef, useState, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import { motion, AnimatePresence } from "motion/react";

// ── TYPES ────────────────────────────────────────────────────

type PoolFile = {
  id: string;
  uploaded_by: string;           // user_id of uploader ("you" or "friend")
  file_name: string;
  file_size: number;             // bytes
  file_type: string;             // mime type
  storage_path: string;          // path in Supabase Storage bucket
  created_at: string;
  expires_at: string;
};

// ── CONSTANTS ────────────────────────────────────────────────

const MAX_STORAGE_BYTES = 50 * 1024 * 1024;   // 50 MB hard cap
const MAX_FILE_BYTES    = 20 * 1024 * 1024;   // 20 MB per file limit
const BUCKET            = "file-pool";

// ── HELPERS ──────────────────────────────────────────────────

// Format bytes into human-readable string (e.g. "4.2 MB")
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Return a simple icon string based on mime type
function fileIcon(mimeType: string): string {
  if (mimeType.startsWith("image/"))                          return "◻";
  if (mimeType === "application/pdf")                         return "▦";
  if (mimeType.startsWith("video/"))                          return "▶";
  if (mimeType.startsWith("audio/"))                          return "♫";
  if (mimeType.includes("zip") || mimeType.includes("rar"))  return "◈";
  if (mimeType.startsWith("text/") || mimeType.includes("json")) return "◧";
  return "◇";
}

// Returns bar color based on % full: green → orange → red
function storageBarColor(pct: number): string {
  if (pct >= 90) return "#ff3c00";
  if (pct >= 70) return "#ff8c00";
  return "#4caf50";
}

// ── MAIN EXPORT ──────────────────────────────────────────────

export default function FilePool({ myUserId }: { myUserId: string }) {

  // ── STATE ──────────────────────────────────────────────────
  const [open, setOpen]                     = useState(false);
  const [files, setFiles]                   = useState<PoolFile[]>([]);
  const [draggingOver, setDraggingOver]     = useState(false);
  const [uploading, setUploading]           = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError]       = useState("");
  const [selectedIds, setSelectedIds]       = useState<Set<string>>(new Set());
  const [thumbnails, setThumbnails]         = useState<Record<string, string>>({});
  const [hasNew, setHasNew]                 = useState(false);          // triggers pulse dot on strip
  const [newFileIds, setNewFileIds]         = useState<Set<string>>(new Set()); // flash on arrival

  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── DERIVED ───────────────────────────────────────────────
  const totalUsed      = files.reduce((sum, f) => sum + f.file_size, 0);
  const storagePercent = Math.min((totalUsed / MAX_STORAGE_BYTES) * 100, 100);
  const storageFull    = totalUsed >= MAX_STORAGE_BYTES;
  const barColor       = storageBarColor(storagePercent);

  // ── EFFECT: fetch files on mount ──────────────────────────
  useEffect(() => {
    fetchFiles();
  }, []);

  // ── EFFECT: realtime subscription ─────────────────────────
  // Listens for INSERT and DELETE on the files table.
  // Friend uploads appear instantly — flash highlight on arrival.
  useEffect(() => {
    const channel = supabase
      .channel("filepool-realtime")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "files" },
        (payload) => {
          const newFile = payload.new as PoolFile;
          setFiles((prev) => [newFile, ...prev]);

          // Mark as "new" for the flash highlight in FileRow
          setNewFileIds((prev) => new Set(prev).add(newFile.id));
          // Remove the flash after 2 seconds
          setTimeout(() => {
            setNewFileIds((prev) => {
              const next = new Set(prev);
              next.delete(newFile.id);
              return next;
            });
          }, 2000);

          // Show pulse dot on strip only for friend's uploads
          if (newFile.uploaded_by !== myUserId) {
            setHasNew(true);
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "files" },
        (payload) => {
          const deleted = payload.old as { id: string };
          setFiles((prev) => prev.filter((f) => f.id !== deleted.id));
          // Clean up thumbnail cache entry
          setThumbnails((prev) => {
            const next = { ...prev };
            delete next[deleted.id];
            return next;
          });
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [myUserId]);

  // ── EFFECT: generate signed URL thumbnails for images ─────
  useEffect(() => {
    const imageFiles = files.filter(
      (f) => f.file_type.startsWith("image/") && !thumbnails[f.id]
    );
    imageFiles.forEach(async (f) => {
      const { data } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(f.storage_path, 3600); // 1 hour signed URL
      if (data?.signedUrl) {
        setThumbnails((prev) => ({ ...prev, [f.id]: data.signedUrl }));
      }
    });
  }, [files]);

  // ── FETCH FILES ───────────────────────────────────────────
  async function fetchFiles() {
    const { data } = await supabase
      .from("files")
      .select("*")
      .order("created_at", { ascending: false });
    if (data) setFiles(data as PoolFile[]);
  }

  // ── HANDLE UPLOAD ─────────────────────────────────────────
  // Validates size limits, uploads to Storage, inserts metadata row.
  const handleUpload = useCallback(async (file: File) => {
    if (storageFull) {
      setUploadError("STORAGE FULL — DELETE FILES OR WAIT FOR EXPIRY");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setUploadError(`FILE TOO LARGE — MAX ${formatBytes(MAX_FILE_BYTES)}`);
      return;
    }
    if (totalUsed + file.size > MAX_STORAGE_BYTES) {
      setUploadError("NOT ENOUGH SPACE — DELETE FILES FIRST");
      return;
    }

    setUploadError("");
    setUploading(true);
    setUploadProgress(10);

    // Unique path prevents filename collisions
    const ext         = file.name.split(".").pop();
    const uniqueName  = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const storagePath = `${myUserId}/${uniqueName}`;

    const { error: storageError } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, file);

    if (storageError) {
      setUploadError("UPLOAD FAILED — TRY AGAIN");
      setUploading(false);
      setUploadProgress(0);
      return;
    }

    setUploadProgress(70);

    // Set expiry 24 hours from now
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const { error: dbError } = await supabase.from("files").insert({
      uploaded_by:  myUserId,
      file_name:    file.name,
      file_size:    file.size,
      file_type:    file.type || "application/octet-stream",
      storage_path: storagePath,
      expires_at:   expiresAt,
    });

    if (dbError) {
      setUploadError("METADATA SAVE FAILED");
      // Clean up orphaned storage file on db failure
      await supabase.storage.from(BUCKET).remove([storagePath]);
      setUploading(false);
      setUploadProgress(0);
      return;
    }

    setUploadProgress(100);
    setTimeout(() => {
      setUploading(false);
      setUploadProgress(0);
    }, 600);

  }, [myUserId, storageFull, totalUsed]);

  // ── HANDLE DOWNLOAD ───────────────────────────────────────
  // Gets a short-lived signed URL and triggers browser download.
  async function handleDownload(file: PoolFile) {
    const { data } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(file.storage_path, 60); // 60s download window
    if (!data?.signedUrl) return;
    const a    = document.createElement("a");
    a.href     = data.signedUrl;
    a.download = file.file_name;
    a.click();
  }

  // ── HANDLE DELETE (single) ────────────────────────────────
  async function handleDelete(file: PoolFile) {
    await supabase.storage.from(BUCKET).remove([file.storage_path]);
    await supabase.from("files").delete().eq("id", file.id);
    // Realtime DELETE event will update the list automatically
  }

  // ── HANDLE DELETE (selected batch) ───────────────────────
  async function handleDeleteSelected() {
    const toDelete = files.filter((f) => selectedIds.has(f.id));
    for (const file of toDelete) {
      await handleDelete(file);
    }
    setSelectedIds(new Set());
  }

  // ── DRAG AND DROP HANDLERS ────────────────────────────────
  function onDragOver(e: React.DragEvent) {
    e.preventDefault();
    setDraggingOver(true);
  }
  function onDragLeave() { setDraggingOver(false); }
  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDraggingOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleUpload(file);
  }

  // ── TOGGLE FILE SELECTION ─────────────────────────────────
  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  // ── RENDER ────────────────────────────────────────────────
  return (
    <>
      {/* ════════════════════════════════════════════════════
          THE STRIP
          Always visible. 44px wide column left of cards.
          Shows: FILES label (rotated), new-file pulse dot,
          mini storage bar at bottom.
          Click to toggle the floating window open/closed.
      ════════════════════════════════════════════════════ */}
      <div
        onClick={() => { setOpen((o) => !o); setHasNew(false); }}
        style={{
          width: 44,
          alignSelf: "stretch",
          background: open ? "#0d0d0d" : "#080808",
          border: `1px solid ${open ? "#ff3c00" : "#1e1e1e"}`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "20px 0 16px",
          cursor: "pointer",
          flexShrink: 0,
          position: "relative",
          transition: "border-color 0.25s ease, background 0.25s ease, box-shadow 0.25s ease",
          boxShadow: open ? "0 0 16px rgba(255,60,0,0.12)" : "none",
        }}
        onMouseEnter={(e) => {
          if (!open) e.currentTarget.style.borderColor = "#444";
        }}
        onMouseLeave={(e) => {
          if (!open) e.currentTarget.style.borderColor = "#1e1e1e";
        }}
      >

        {/* ── NEW FILE PULSE DOT ──────────────────────────────
            Appears when friend uploads a file.
            Pulses in opacity and scale with an orange glow ring.
            Disappears when the window is opened.
        ─────────────────────────────────────────────────── */}
        <AnimatePresence>
          {hasNew && (
            <motion.div
              key="pulse-dot"
              initial={{ opacity: 0, scale: 0 }}
              animate={{
                opacity: [1, 0.35, 1],
                scale:   [1, 1.7, 1],
              }}
              exit={{ opacity: 0, scale: 0, transition: { duration: 0.2 } }}
              transition={{
                duration: 1.1,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{
                position: "absolute",
                top: 9,
                right: 8,
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: "#ff3c00",
                boxShadow: "0 0 6px 2px rgba(255,60,0,0.55)",
              }}
            />
          )}
        </AnimatePresence>

        {/* ── FILES LABEL (rotated 90°) ───────────────────────
            Brighter (#ff3c00) when open, visible grey (#666) when closed.
        ─────────────────────────────────────────────────── */}
        <span
          style={{
            fontFamily: "'Space Mono', monospace",
            fontSize: 10,
            letterSpacing: "0.3em",
            color: open ? "#ff3c00" : "#666",
            textTransform: "uppercase",
            writingMode: "vertical-rl",
            transform: "rotate(180deg)",
            transition: "color 0.25s ease",
            userSelect: "none",
          }}
        >
          FILES
        </span>

        {/* ── MINI STORAGE BAR ────────────────────────────────
            Vertical fill bar showing storage usage at a glance.
            Glows when storage is filling up (>70%).
        ─────────────────────────────────────────────────── */}
        <div
          style={{
            width: 18,
            height: 56,
            background: "#111",
            position: "relative",
            overflow: "hidden",
            boxShadow: storagePercent >= 90 ? `0 0 10px ${barColor}44` : "none",
            transition: "box-shadow 0.4s ease",
          }}
        >
          <motion.div
            animate={{
              height: `${storagePercent}%`,
              // Glow pulsates when above 70%
              boxShadow: storagePercent >= 70
                ? [`0 0 4px ${barColor}`, `0 0 12px ${barColor}99`, `0 0 4px ${barColor}`]
                : "none",
            }}
            transition={{
              height:    { duration: 0.6, ease: "easeOut" },
              boxShadow: { duration: 1.5, repeat: Infinity, ease: "easeInOut" },
            }}
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              background: barColor,
              opacity: 0.9,
            }}
          />
        </div>

      </div>
      {/* ════ END STRIP ════════════════════════════════════ */}


      {/* ════════════════════════════════════════════════════
          THE FLOATING WINDOW
          Springs up from the strip position when open.
          Fixed to bottom-left, does not block the cards.
          Contains: header, drop zone, file list, storage bar.
      ════════════════════════════════════════════════════ */}
      <AnimatePresence>
        {open && (
          <motion.div
            key="filepool-window"
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            style={{
              position: "fixed",
              left: 64,
              bottom: 48,
              width: 340,
              maxHeight: 560,
              background: "#0a0a0a",
              border: "1px solid #2a2a2a",
              boxShadow: "0 0 50px rgba(0,0,0,0.9), 0 0 1px #333",
              zIndex: 300,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >

            {/* ── WINDOW HEADER ── */}
            <div style={{
              padding: "14px 18px",
              borderBottom: "1px solid #1a1a1a",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexShrink: 0,
            }}>
              <div>
                <p style={{
                  fontFamily: "'Bebas Neue', sans-serif",
                  fontSize: "1.3rem",
                  letterSpacing: "0.12em",
                  color: "#e8e8e8",
                  margin: 0,
                }}>
                  FILE POOL
                </p>
                {/* File count and used space — #888 for clear readability */}
                <p style={{
                  fontFamily: "'Space Mono', monospace",
                  fontSize: 9,
                  letterSpacing: "0.2em",
                  color: "#ddd",
                  margin: 0,
                  textTransform: "uppercase",
                }}>
                  {files.length} file{files.length !== 1 ? "s" : ""} · {formatBytes(totalUsed)} used
                </p>
              </div>
              {/* Close button */}
              <button
                onClick={() => setOpen(false)}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#aaa",
                  cursor: "pointer",
                  fontFamily: "'Space Mono', monospace",
                  fontSize: 14,
                  lineHeight: 1,
                  padding: "4px 6px",
                }}
                onMouseEnter={(e) => (e.currentTarget.style.color = "#ff3c00")}
                onMouseLeave={(e) => (e.currentTarget.style.color = "#555")}
              >
                ✕
              </button>
            </div>

            {/* ── DROP ZONE ── */}
            {/* Hidden file input for click-to-browse */}
            <input
              ref={fileInputRef}
              type="file"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleUpload(file);
                e.target.value = ""; // reset so same file can re-trigger
              }}
            />

            <div
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDrop={onDrop}
              onClick={() => !storageFull && fileInputRef.current?.click()}
              style={{
                margin: "12px 14px",
                padding: "16px 12px",
                border: `1px dashed ${
                  draggingOver ? "#ff3c00"
                  : storageFull ? "#3a1a1a"
                  : "#2a2a2a"
                }`,
                background: draggingOver ? "rgba(255,60,0,0.05)" : "transparent",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 6,
                cursor: storageFull ? "not-allowed" : "pointer",
                transition: "border-color 0.2s ease, background 0.2s ease",
                flexShrink: 0,
                boxShadow: draggingOver ? "inset 0 0 20px rgba(255,60,0,0.06)" : "none",
              }}
            >
              {uploading ? (
                // ── UPLOADING STATE: progress bar with glow ──
                <div style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
                  <p style={{
                    fontFamily: "'Space Mono', monospace",
                    fontSize: 9,
                    letterSpacing: "0.25em",
                    color: "#ff3c00",
                    textTransform: "uppercase",
                  }}>
                    UPLOADING...
                  </p>
                  {/* Progress bar track */}
                  <div style={{ width: "100%", height: 2, background: "#1a1a1a", overflow: "hidden" }}>
                    {/* Fill with pulsing orange glow */}
                    <motion.div
                      animate={{
                        width: `${uploadProgress}%`,
                        boxShadow: [
                          "0 0 4px #ff3c00",
                          "0 0 14px #ff3c0088",
                          "0 0 4px #ff3c00",
                        ],
                      }}
                      transition={{
                        width:     { duration: 0.3 },
                        boxShadow: { duration: 0.9, repeat: Infinity, ease: "easeInOut" },
                      }}
                      style={{ height: "100%", background: "#ff3c00" }}
                    />
                  </div>
                </div>

              ) : storageFull ? (
                // ── STORAGE FULL STATE ──
                <p style={{
                  fontFamily: "'Space Mono', monospace",
                  fontSize: 9,
                  letterSpacing: "0.2em",
                  color: "#ff3c00",
                  textAlign: "center",
                  lineHeight: 1.7,
                }}>
                  STORAGE FULL<br />
                  <span style={{ color: "#aaa" }}>delete files or wait for expiry</span>
                </p>

              ) : (
                // ── NORMAL DROP ZONE ──
                <>
                  <p style={{
                    fontFamily: "'Space Mono', monospace",
                    fontSize: 9,
                    letterSpacing: "0.25em",
                    color: draggingOver ? "#ff3c00" : "#ccc",
                    textTransform: "uppercase",
                    transition: "color 0.2s",
                  }}>
                    {draggingOver ? "DROP IT" : "DROP FILE / CLICK TO BROWSE"}
                  </p>
                  <p style={{
                    fontFamily: "'Space Mono', monospace",
                    fontSize: 8,
                    letterSpacing: "0.15em",
                    color: "#999",
                  }}>
                    MAX {formatBytes(MAX_FILE_BYTES)} PER FILE
                  </p>
                </>
              )}

              {/* Error message — animates in below drop zone */}
              {uploadError && !uploading && (
                <motion.p
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  style={{
                    fontFamily: "'Space Mono', monospace",
                    fontSize: 8,
                    letterSpacing: "0.2em",
                    color: "#ff3c00",
                    marginTop: 4,
                    textTransform: "uppercase",
                  }}
                >
                  ✕ {uploadError}
                </motion.p>
              )}
            </div>

            {/* ── BATCH DELETE BAR ── */}
            {/* Slides in from top when any files are selected */}
            <AnimatePresence>
              {selectedIds.size > 0 && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  style={{ overflow: "hidden", flexShrink: 0, borderBottom: "1px solid #1a1a1a" }}
                >
                  <div style={{
                    padding: "8px 16px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}>
                    <p style={{
                      fontFamily: "'Space Mono', monospace",
                      fontSize: 9,
                      letterSpacing: "0.2em",
                      color: "#ddd",
                      margin: 0,
                    }}>
                      {selectedIds.size} SELECTED
                    </p>
                    <button
                      onClick={handleDeleteSelected}
                      style={{
                        fontFamily: "'Space Mono', monospace",
                        fontSize: 9,
                        letterSpacing: "0.2em",
                        color: "#ff3c00",
                        background: "transparent",
                        border: "1px solid #3a1a1a",
                        padding: "4px 10px",
                        cursor: "pointer",
                        textTransform: "uppercase",
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.borderColor = "#ff3c00")}
                      onMouseLeave={(e) => (e.currentTarget.style.borderColor = "#3a1a1a")}
                    >
                      DELETE SELECTED
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* ── FILE LIST ── */}
            {/* Scrollable. Shows empty state when pool is empty. */}
            <div style={{ flex: 1, overflowY: "auto", padding: "4px 0 8px" }}>
              {files.length === 0 ? (
                <p style={{
                  fontFamily: "'Space Mono', monospace",
                  fontSize: 9,
                  letterSpacing: "0.2em",
                  color: "#999",
                  textAlign: "center",
                  padding: "32px 0",
                  textTransform: "uppercase",
                }}>
                  — pool is empty —
                </p>
              ) : (
                files.map((file) => (
                  <FileRow
                    key={file.id}
                    file={file}
                    myUserId={myUserId}
                    thumbnail={thumbnails[file.id]}
                    selected={selectedIds.has(file.id)}
                    isNew={newFileIds.has(file.id)}
                    onSelect={() => toggleSelect(file.id)}
                    onDownload={() => handleDownload(file)}
                    onDelete={() => handleDelete(file)}
                  />
                ))
              )}
            </div>

            {/* ── STORAGE BAR ── */}
            {/* Full usage indicator pinned to window bottom.
                Bar fill color shifts green → orange → red.
                Glows and pulses when above 70% full. */}
            <div style={{
              padding: "10px 16px 14px",
              borderTop: "1px solid #1a1a1a",
              flexShrink: 0,
            }}>
              {/* Label row: "Storage" left, "X MB / 50 MB" right */}
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 7 }}>
                <p style={{
                  fontFamily: "'Space Mono', monospace",
                  fontSize: 9,
                  letterSpacing: "0.2em",
                  color: "#ccc",
                  textTransform: "uppercase",
                  margin: 0,
                }}>
                  Storage
                </p>
                <p style={{
                  fontFamily: "'Space Mono', monospace",
                  fontSize: 9,
                  letterSpacing: "0.15em",
                  color: storagePercent >= 90 ? "#ff3c00" : "#888",
                  margin: 0,
                }}>
                  {formatBytes(totalUsed)} / {formatBytes(MAX_STORAGE_BYTES)}
                </p>
              </div>

              {/* Bar track */}
              <div style={{ height: 3, background: "#161616", width: "100%", overflow: "hidden" }}>
                {/* Animated fill — pulses with glow when above 70% */}
                <motion.div
                  animate={{
                    width: `${storagePercent}%`,
                    boxShadow: storagePercent >= 70
                      ? [
                          `0 0 4px ${barColor}`,
                          `0 0 16px ${barColor}99`,
                          `0 0 4px ${barColor}`,
                        ]
                      : "none",
                  }}
                  transition={{
                    width:     { duration: 0.5, ease: "easeOut" },
                    boxShadow: { duration: 1.6, repeat: Infinity, ease: "easeInOut" },
                  }}
                  style={{
                    height: "100%",
                    background: barColor,
                  }}
                />
              </div>

              {/* Warning text — fades in when approaching cap */}
              <AnimatePresence>
                {storagePercent >= 70 && (
                  <motion.p
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    style={{
                      fontFamily: "'Space Mono', monospace",
                      fontSize: 8,
                      letterSpacing: "0.15em",
                      color: storagePercent >= 90 ? "#ff3c00" : "#666",
                      margin: "6px 0 0",
                      textTransform: "uppercase",
                    }}
                  >
                    {storagePercent >= 90
                      ? "⚠ NEARLY FULL — DELETE OR WAIT FOR EXPIRY"
                      : "STORAGE FILLING UP"}
                  </motion.p>
                )}
              </AnimatePresence>

              {/* Auto-expiry reminder — always visible, very subtle */}
              <p style={{
                fontFamily: "'Space Mono', monospace",
                fontSize: 8,
                letterSpacing: "0.1em",
                color: "#ddd",
                margin: "5px 0 0",
              }}>
                Files auto-delete after 24h
              </p>
            </div>

          </motion.div>
        )}
      </AnimatePresence>
      {/* ════ END FLOATING WINDOW ══════════════════════════ */}

    </>
  );
}
// ============================================================
// END FILE POOL COMPONENT
// ============================================================


// ============================================================
// FILE ROW COMPONENT
// One row per file inside the window's file list.
// Features:
// - Orange flash on entry for files from friend (isNew)
// - Thumbnail for images, type icon for everything else
// - Filename (truncated), uploader tag, size, time ago
// - Select checkbox for batch delete
// - Download + delete buttons fade in on hover
//   (delete only shown for your own files)
// ============================================================
function FileRow({
  file, myUserId, thumbnail, selected, isNew, onSelect, onDownload, onDelete,
}: {
  file: PoolFile;
  myUserId: string;
  thumbnail?: string;
  selected: boolean;
  isNew: boolean;           // true for ~2s when file just arrived via realtime
  onSelect: () => void;
  onDownload: () => void;
  onDelete: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const isOwn = file.uploaded_by === myUserId;

  // Returns a human-readable relative time string
  function timeAgo(dateStr: string): string {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1)  return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24)  return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  return (
    <motion.div
      // Slide in from left when file appears
      initial={{ opacity: 0, x: -10 }}
      animate={{
        opacity: 1,
        x: 0,
        // Flash orange if this just arrived from friend
        background: isNew && !isOwn
          ? ["rgba(255,60,0,0.14)", "rgba(255,60,0,0.06)", "rgba(255,60,0,0)"]
          : selected
            ? "rgba(255,60,0,0.04)"
            : hovered
              ? "rgba(14,14,14,1)"
              : "rgba(0,0,0,0)",
      }}
      transition={{ duration: 0.25 }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 16px",
        // Left border accent: solid orange if selected, dim orange if new
        borderLeft: `2px solid ${
          selected ? "#ff3c00"
          : isNew && !isOwn ? "#ff3c0055"
          : "transparent"
        }`,
        transition: "border-color 0.3s ease",
        cursor: "pointer",
      }}
    >

      {/* ── SELECT CHECKBOX ── */}
      <div
        onClick={onSelect}
        style={{
          width: 11,
          height: 11,
          border: `1px solid ${selected ? "#ff3c00" : "#2a2a2a"}`,
          background: selected ? "#ff3c00" : "transparent",
          flexShrink: 0,
          transition: "background 0.15s, border-color 0.15s",
        }}
      />

      {/* ── THUMBNAIL (images) or TYPE ICON ── */}
      {thumbnail ? (
        <div style={{
          width: 32,
          height: 32,
          flexShrink: 0,
          overflow: "hidden",
          background: "#111",
          border: "1px solid #1a1a1a",
        }}>
          <img
            src={thumbnail}
            alt={file.file_name}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </div>
      ) : (
        <span style={{
          fontSize: 15,
          color: hovered ? "#ccc" : "#999",
          flexShrink: 0,
          width: 32,
          textAlign: "center",
          transition: "color 0.15s",
        }}>
          {fileIcon(file.file_type)}
        </span>
      )}

      {/* ── FILE INFO ── */}
      <div style={{ flex: 1, minWidth: 0 }}>
        {/* Filename — truncated with ellipsis */}
        <p style={{
          fontFamily: "'Space Mono', monospace",
          fontSize: 10,
          color: hovered ? "#e8e8e8" : "#ccc",  // #ccc at rest = clearly visible
          margin: 0,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          transition: "color 0.15s",
        }}>
          {file.file_name}
        </p>
        {/* Uploader · size · time — secondary but readable at #666 */}
        <p style={{
          fontFamily: "'Space Mono', monospace",
          fontSize: 8,
          letterSpacing: "0.15em",
          color: "#bbb",
          margin: "2px 0 0",
        }}>
          {isOwn ? "YOU" : "FRIEND"} · {formatBytes(file.file_size)} · {timeAgo(file.created_at)}
        </p>
      </div>

      {/* ── ACTION BUTTONS (fade in on hover) ── */}
      <AnimatePresence>
        {hovered && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            style={{ display: "flex", gap: 5, flexShrink: 0 }}
          >
            {/* Download button — always available */}
            <button
              onClick={(e) => { e.stopPropagation(); onDownload(); }}
              title="Download"
              style={{
                background: "transparent",
                border: "1px solid #2a2a2a",
                color: "#ccc",
                fontFamily: "'Space Mono', monospace",
                fontSize: 10,
                padding: "3px 7px",
                cursor: "pointer",
                lineHeight: 1,
              }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#e8e8e8"; e.currentTarget.style.color = "#e8e8e8"; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = "#2a2a2a"; e.currentTarget.style.color = "#777"; }}
            >
              ↓
            </button>

            {/* Delete button — only for files you uploaded */}
            {isOwn && (
              <button
                onClick={(e) => { e.stopPropagation(); onDelete(); }}
                title="Delete"
                style={{
                  background: "transparent",
                  border: "1px solid #2a2a2a",
                  color: "#ccc",
                  fontFamily: "'Space Mono', monospace",
                  fontSize: 10,
                  padding: "3px 7px",
                  cursor: "pointer",
                  lineHeight: 1,
                }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#ff3c00"; e.currentTarget.style.color = "#ff3c00"; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = "#2a2a2a"; e.currentTarget.style.color = "#777"; }}
              >
                ✕
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

    </motion.div>
  );
}
// ============================================================
// END FILE ROW COMPONENT
// ============================================================