import { createClient } from '@/lib/supabase/client'

type SupabaseClient = ReturnType<typeof createClient>

// Recomputes a shoe's total mileage from its run history (rather than
// incrementing/decrementing a counter) so it can't drift out of sync when
// a run is added, edited, or deleted.
export async function recomputeShoeMileage(
  supabase: SupabaseClient,
  shoeId: string
): Promise<{ mileage: number | null; error: string | null }> {
  const { data: runs, error: runsErr } = await supabase
    .from('runs')
    .select('distance')
    .eq('shoe_id', shoeId)

  if (runsErr) return { mileage: null, error: runsErr.message }

  const total = ((runs as { distance: number }[]) || []).reduce(
    (sum, r) => sum + Number(r.distance || 0),
    0
  )

  const { error: updateErr } = await supabase
    .from('shoes')
    .update({ current_mileage: total })
    .eq('id', shoeId)

  if (updateErr) return { mileage: null, error: updateErr.message }

  return { mileage: total, error: null }
}
