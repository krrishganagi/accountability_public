// ============================================================
// EDGE FUNCTION: file-cleanup
// Runs every hour via Supabase cron schedule.
//
// Logic:
//   - Fetch all rows from `files` where expires_at <= now()
//   - Delete each file from Supabase Storage (file-pool bucket)
//   - Delete the metadata row from the `files` table
//
// Runs hourly so expired files are cleaned up promptly
// rather than waiting until the next daily run.
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const BUCKET = "file-pool";

Deno.serve(async () => {

  // ── SUPABASE CLIENT ────────────────────────────────────────
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // ── FETCH EXPIRED FILES ────────────────────────────────────
  // Find all files whose expiry timestamp has passed.
  const { data: expiredFiles, error: fetchError } = await supabase
    .from("files")
    .select("id, storage_path, file_name")
    .lte("expires_at", new Date().toISOString()); // lte = less than or equal to now

  if (fetchError) {
    console.error("Failed to fetch expired files:", fetchError.message);
    return new Response(
      JSON.stringify({ error: fetchError.message }),
      { status: 500 }
    );
  }

  if (!expiredFiles || expiredFiles.length === 0) {
    console.log("No expired files found.");
    return new Response(
      JSON.stringify({ message: "Nothing to clean up", deleted: 0 }),
      { status: 200 }
    );
  }

  console.log(`Found ${expiredFiles.length} expired file(s). Cleaning up...`);

  // ── DELETE EACH EXPIRED FILE ───────────────────────────────
  const deleted = [];
  const failed  = [];

  for (const file of expiredFiles) {

    // Step 1: Remove from Storage bucket
    const { error: storageError } = await supabase.storage
      .from(BUCKET)
      .remove([file.storage_path]);

    if (storageError) {
      // Log but continue — don't let one failed storage delete
      // block the rest of the cleanup run.
      console.error(`Storage delete failed for ${file.file_name}:`, storageError.message);
      failed.push({ id: file.id, reason: "storage", error: storageError.message });
      continue;
    }

    // Step 2: Remove metadata row from files table
    const { error: dbError } = await supabase
      .from("files")
      .delete()
      .eq("id", file.id);

    if (dbError) {
      console.error(`DB delete failed for ${file.file_name}:`, dbError.message);
      failed.push({ id: file.id, reason: "database", error: dbError.message });
      continue;
    }

    console.log(`Deleted: ${file.file_name} (${file.id})`);
    deleted.push(file.id);
  }

  // ── RESPOND ────────────────────────────────────────────────
  return new Response(
    JSON.stringify({
      deleted: deleted.length,
      failed:  failed.length,
      details: { deleted, failed },
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
});