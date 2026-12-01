// ============================================================
// EDGE FUNCTION: streak-increment
// Runs once daily via Supabase cron schedule.
//
// Logic per user:
//   - If hours_clocked > 0 today → streak +1, reset hours to 0
//   - If hours_clocked === 0 today → streak resets to 0
//
// This function reads all profiles, applies the logic,
// and writes the results back in one upsert per profile.
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async () => {

  // ── SUPABASE CLIENT ────────────────────────────────────────
  // Uses the service role key so it can read/write all rows
  // regardless of RLS (even though RLS is off, good practice).
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // ── FETCH ALL PROFILES ─────────────────────────────────────
  const { data: profiles, error: fetchError } = await supabase
    .from("profiles")
    .select("user_id, hours_clocked, streak");

  if (fetchError) {
    console.error("Failed to fetch profiles:", fetchError.message);
    return new Response(
      JSON.stringify({ error: fetchError.message }),
      { status: 500 }
    );
  }

  if (!profiles || profiles.length === 0) {
    return new Response(
      JSON.stringify({ message: "No profiles found" }),
      { status: 200 }
    );
  }

  // ── PROCESS EACH PROFILE ───────────────────────────────────
  const results = [];

  for (const profile of profiles) {
    const didWork = profile.hours_clocked > 0;

    const newStreak = didWork
      ? (profile.streak ?? 0) + 1   // worked today → increment
      : 0;                           // missed today → reset

    // ── UPSERT UPDATED VALUES ──────────────────────────────
    // Reset hours_clocked to 0 for the new day.
    const { error: updateError } = await supabase
      .from("profiles")
      .update({
        streak:        newStreak,
        hours_clocked: 0,            // reset daily hours for the new day
      })
      .eq("user_id", profile.user_id);

    if (updateError) {
      console.error(`Failed to update ${profile.user_id}:`, updateError.message);
      results.push({ user_id: profile.user_id, success: false });
    } else {
      console.log(
        `${profile.user_id}: hours=${profile.hours_clocked} → streak ${profile.streak} → ${newStreak}`
      );
      results.push({ user_id: profile.user_id, success: true, newStreak });
    }
  }

  // ── RESPOND ────────────────────────────────────────────────
  return new Response(
    JSON.stringify({ processed: results }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
});