'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, LogOut, PieChart, GripVertical, Check, Search, ShieldCheck } from 'lucide-react'
import Link from 'next/link'
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
} from '@dnd-kit/sortable'
import { createClient } from '@/lib/supabase/client'
import { Shoe } from '@/lib/types'
import { pickBestColorwayImage } from '@/lib/colorway'
import ShoeCard from '@/components/ShoeCard'
import SortableShoeCard from '@/components/SortableShoeCard'
import AddShoeModal from '@/components/AddShoeModal'
import SummaryModal from '@/components/SummaryModal'
import ExploreModal from '@/components/ExploreModal'

export default function HomePage() {
  const router = useRouter()
  const supabase = createClient()

  const [shoes, setShoes] = useState<Shoe[]>([])
  const [loading, setLoading] = useState(true)
  const [showAdd, setShowAdd] = useState(false)
  const [showSummary, setShowSummary] = useState(false)
  const [showExplore, setShowExplore] = useState(false)
  const [ratingMap, setRatingMap] = useState<Record<string, { avg: number; count: number }>>({})
  const [userEmail, setUserEmail] = useState('')
  const [pendingChanges, setPendingChanges] = useState<ShoeChange[]>([])
  const ADMIN_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? 'escapebaek@gmail.com,gptbaboya@gmail.com')
    .split(',').map(e => e.trim())
  const isAdmin = ADMIN_EMAILS.includes(userEmail)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [isLocked, setIsLocked] = useState(true)

  // Require 8px movement before drag starts — prevents accidental drags on tap
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  )

  useEffect(() => {
    async function init() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }
      setUserEmail(user.email ?? '')
      await loadShoes()
    }
    init()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function loadShoes() {
    setLoading(true)
    const { data } = await supabase
      .from('shoes')
      .select('*')
      .order('sort_order', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false })
    let loaded = (data as Shoe[]) || []

    // For shoes missing an image, fall back to the community colorways pool
    const noImg = loaded.filter(s => !s.image_url)
    if (noImg.length > 0) {
      const pairs = [
        ...new Map(
          noImg.map(s => [`${s.brand.toLowerCase()}|${s.model.toLowerCase()}`, { brand: s.brand, model: s.model }])
        ).values(),
      ]
      const fallbacks: Record<string, string> = {}
      await Promise.all(
        pairs.map(async ({ brand, model }) => {
          const { data: cws } = await supabase
            .from('shoe_colorways')
            .select('image_url, created_by')
            .ilike('brand', brand)
            .ilike('model', model)
            .not('image_url', 'is', null)
            .order('created_at', { ascending: true })
          const img = pickBestColorwayImage(cws || [])
          if (img)
            fallbacks[`${brand.toLowerCase()}|${model.toLowerCase()}`] = img
        })
      )
      loaded = loaded.map(s => {
        if (s.image_url) return s
        const key = `${s.brand.toLowerCase()}|${s.model.toLowerCase()}`
        return fallbacks[key] ? { ...s, image_url: fallbacks[key] } : s
      })
    }

    setShoes(loaded)
    setLoading(false)
    loadRatings(loaded)
    checkShoeChanges(loaded)
  }

  async function checkShoeChanges(loaded: Shoe[]) {
    const refs = loaded
      .filter(s => s.sneaker_db_id?.startsWith('c-'))
      .map(s => s.sneaker_db_id!)
    if (refs.length === 0) return

    const dismissed: string[] = JSON.parse(localStorage.getItem('solemate_dismissed_changes') ?? '[]')
    const { data } = await supabase
      .from('community_shoe_changes')
      .select('*')
      .in('shoe_ref', refs)
    const unseen = ((data ?? []) as ShoeChange[]).filter(c => !dismissed.includes(c.id))
    if (unseen.length > 0) setPendingChanges(unseen)
  }

  const dismissChanges = useCallback(() => {
    const dismissed: string[] = JSON.parse(localStorage.getItem('solemate_dismissed_changes') ?? '[]')
    const next = [...new Set([...dismissed, ...pendingChanges.map(c => c.id)])]
    localStorage.setItem('solemate_dismissed_changes', JSON.stringify(next))
    setPendingChanges([])
  }, [pendingChanges])

  async function loadRatings(loaded: Shoe[]) {
    if (loaded.length === 0) return
    const refs = [...new Set(
      loaded.map(s => s.sneaker_db_id || `${s.brand}|${s.model}`.toLowerCase())
    )]
    const { data } = await supabase
      .from('shoe_ratings')
      .select('shoe_ref, rating')
      .in('shoe_ref', refs)

    const sums: Record<string, { sum: number; count: number }> = {}
    data?.forEach((r: { shoe_ref: string; rating: number }) => {
      if (!sums[r.shoe_ref]) sums[r.shoe_ref] = { sum: 0, count: 0 }
      sums[r.shoe_ref].sum += Number(r.rating)
      sums[r.shoe_ref].count++
    })
    const map: Record<string, { avg: number; count: number }> = {}
    Object.entries(sums).forEach(([ref, { sum, count }]) => {
      map[ref] = { avg: parseFloat((sum / count).toFixed(2)), count }
    })
    setRatingMap(map)
  }

  async function signOut() {
    await supabase.auth.signOut()
    router.push('/login')
  }

  async function setRetired(shoeId: string, retired: boolean) {
    await supabase.from('shoes').update({ is_retired: retired }).eq('id', shoeId)
    await loadShoes()
  }

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id))
  }

  async function handleDragEnd(event: DragEndEvent) {
    setActiveId(null)
    const { active, over } = event
    if (!over || active.id === over.id) return

    const activeShoes = shoes.filter(s => !s.is_retired)
    const oldIndex = activeShoes.findIndex(s => s.id === active.id)
    const newIndex = activeShoes.findIndex(s => s.id === over.id)
    if (oldIndex === -1 || newIndex === -1) return

    const reordered = arrayMove(activeShoes, oldIndex, newIndex)
    const retired = shoes.filter(s => s.is_retired)

    // Optimistic update
    setShoes([...reordered, ...retired])

    // Persist to DB
    await Promise.all(
      reordered.map((s, index) => supabase.from('shoes').update({ sort_order: index }).eq('id', s.id))
    )
  }

  const activeShoes = shoes.filter(s => !s.is_retired)
  const retiredShoes = shoes.filter(s => s.is_retired)
  const totalMileage = shoes.reduce((acc, s) => acc + s.current_mileage, 0)
  const activeShoe = activeId ? shoes.find(s => s.id === activeId) : null

  return (
    <div className="min-h-screen overflow-x-hidden">
      {/* Header */}
      <header className="safe-area-top border-b border-[var(--border)] bg-white sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <h1 className="text-base font-black tracking-[0.25em] text-[var(--ink)]">
            SOLEMATE
          </h1>

          <div className="flex items-center gap-1 sm:gap-5 shrink-0">
            <div className="hidden sm:flex items-center gap-6 text-xs">
              <div>
                <span className="text-[var(--stone)]">Shoes </span>
                <span className="text-[var(--ink)] font-bold">{shoes.length}</span>
              </div>
              <div>
                <span className="text-[var(--stone)]">Total km </span>
                <span className="text-[var(--ink)] font-bold">{totalMileage.toFixed(0)}</span>
              </div>
            </div>

            {isAdmin && (
              <Link
                href="/admin"
                title="Admin Panel"
                className="btn-secondary btn-compact p-2 sm:py-2 sm:px-3.5 text-[0.65rem]"
              >
                <ShieldCheck size={13} />
                <span className="hidden sm:inline">Admin</span>
              </Link>
            )}

            <button
              onClick={() => setShowExplore(true)}
              title="Explore community shoes"
              className="btn-secondary btn-compact p-2 sm:py-2 sm:px-3.5 text-[0.65rem]"
            >
              <Search size={13} />
              <span className="hidden sm:inline">Explore</span>
            </button>

            {shoes.length > 0 && (
              <button
                onClick={() => setShowSummary(true)}
                title="Running Summary"
                className="btn-secondary btn-compact p-2 sm:py-2 sm:px-3.5 text-[0.65rem]"
              >
                <PieChart size={13} />
                <span className="hidden sm:inline">Summarize</span>
              </button>
            )}

            <button
              onClick={() => setShowAdd(true)}
              className="btn-primary btn-compact p-2 sm:py-2 sm:px-4 text-[0.65rem]"
            >
              <Plus size={13} />
              <span className="hidden sm:inline">Add Shoe</span>
            </button>

            <button
              onClick={signOut}
              title={userEmail}
              className="p-2 flex items-center justify-center text-[var(--stone)] hover:text-[var(--ink)] transition-colors"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10 sm:space-y-16">
        {loading ? (
          <div className="flex items-center justify-center py-28">
            <div className="text-center space-y-4">
              <div className="w-6 h-6 border border-[var(--ink)] border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-[0.65rem] tracking-widest text-[var(--stone)] uppercase">Loading collection...</p>
            </div>
          </div>
        ) : shoes.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-32 space-y-8">
            <div className="text-6xl opacity-10 select-none">👟</div>
            <div className="text-center space-y-2">
              <p className="text-[var(--ink)] font-medium">Your collection is empty</p>
              <p className="text-xs text-[var(--stone)]">Add your first running shoe to get started</p>
            </div>
            <button onClick={() => setShowAdd(true)} className="btn-primary py-3 px-8">
              <Plus size={14} />
              Add First Shoe
            </button>
          </div>
        ) : (
          <>
            {/* Active Collection */}
            <section>
              <div className="flex items-center gap-4 mb-8 sm:mb-10">
                <div className="h-px flex-1 bg-[var(--border)]" />
                <h2 className="text-[0.62rem] tracking-[0.28em] text-[var(--stone)] uppercase font-medium">
                  Active Collection
                </h2>
                <div className="h-px flex-1 bg-[var(--border)]" />
                {activeShoes.length > 1 && (
                  <button
                    onClick={() => { setIsLocked(l => !l); setActiveId(null) }}
                    className={`flex items-center gap-1.5 text-[0.62rem] tracking-wide px-2.5 py-1 border rounded-sm transition-all ${
                      isLocked
                        ? 'text-[var(--stone)] border-[var(--border)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
                        : 'text-white bg-[var(--ink)] border-[var(--ink)]'
                    }`}
                  >
                    {isLocked ? <GripVertical size={11} /> : <Check size={11} />}
                    {isLocked ? 'Reorder' : 'Done'}
                  </button>
                )}
              </div>

              {isLocked ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-5">
                  {activeShoes.map(shoe => {
                    const ref = shoe.sneaker_db_id || `${shoe.brand}|${shoe.model}`.toLowerCase()
                    return (
                      <ShoeCard
                        key={shoe.id}
                        shoe={shoe}
                        onRetire={() => setRetired(shoe.id, true)}
                        ratingInfo={ratingMap[ref]}
                      />
                    )
                  })}
                  <button
                    onClick={() => setShowAdd(true)}
                    className="luxury-card border-dashed flex flex-col items-center justify-center min-h-[220px] text-[var(--stone-light)] hover:text-[var(--stone)] hover:border-[var(--border-strong)] transition-all group"
                  >
                    <Plus size={20} className="mb-2 group-hover:scale-105 transition-transform" />
                    <span className="text-[0.6rem] tracking-[0.15em] uppercase">Add Shoe</span>
                  </button>
                </div>
              ) : (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragStart={handleDragStart}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext items={activeShoes.map(s => s.id)} strategy={rectSortingStrategy}>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-5">
                      {activeShoes.map(shoe => {
                        const ref = shoe.sneaker_db_id || `${shoe.brand}|${shoe.model}`.toLowerCase()
                        return (
                          <SortableShoeCard
                            key={shoe.id}
                            shoe={shoe}
                            onRetire={() => setRetired(shoe.id, true)}
                            ratingInfo={ratingMap[ref]}
                          />
                        )
                      })}
                    </div>
                  </SortableContext>

                  <DragOverlay dropAnimation={{ duration: 180, easing: 'ease' }}>
                    {activeShoe ? (
                      <div className="rotate-1 scale-105 shadow-2xl">
                        <ShoeCard shoe={activeShoe} />
                      </div>
                    ) : null}
                  </DragOverlay>
                </DndContext>
              )}
            </section>

            {/* Retired Collection */}
            {retiredShoes.length > 0 && (
              <section>
                <div className="flex items-center gap-4 mb-8">
                  <div className="h-px flex-1 bg-[var(--border)]" />
                  <h2 className="text-[0.62rem] tracking-[0.28em] text-[var(--stone)] uppercase font-medium">
                    Retired Collection
                  </h2>
                  <div className="h-px flex-1 bg-[var(--border)]" />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
                  {retiredShoes.map(shoe => {
                    const ref = shoe.sneaker_db_id || `${shoe.brand}|${shoe.model}`.toLowerCase()
                    return (
                      <ShoeCard
                        key={shoe.id}
                        shoe={shoe}
                        onReactivate={() => setRetired(shoe.id, false)}
                        ratingInfo={ratingMap[ref]}
                      />
                    )
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      {showAdd && (
        <AddShoeModal onClose={() => setShowAdd(false)} onAdded={loadShoes} />
      )}

      {showSummary && (
        <SummaryModal shoes={activeShoes} onClose={() => setShowSummary(false)} />
      )}

      {showExplore && (
        <ExploreModal userShoes={shoes} onClose={() => setShowExplore(false)} />
      )}

      {pendingChanges.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4 sm:p-6">
          <div className="bg-white w-full max-w-md rounded-sm shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border)]">
              <p className="text-xs font-semibold tracking-wide text-[var(--ink)]">신발 정보 변경 알림</p>
              <p className="text-[0.65rem] text-[var(--stone)] mt-0.5">보유 중인 신발의 커뮤니티 DB 정보가 변경되었습니다.</p>
            </div>
            <div className="px-5 py-3 space-y-2 max-h-60 overflow-y-auto">
              {pendingChanges.map(c => (
                <div key={c.id} className="flex items-start gap-2.5 py-2 border-b border-[var(--border)] last:border-0">
                  <span className={`mt-0.5 shrink-0 text-[0.55rem] font-semibold tracking-wide px-1.5 py-0.5 rounded-sm ${
                    c.change_type === 'deleted'
                      ? 'bg-red-100 text-red-700'
                      : 'bg-amber-100 text-amber-700'
                  }`}>
                    {c.change_type === 'deleted' ? '삭제' : '수정'}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--ink)]">
                      {c.old_brand} {c.old_model}
                    </p>
                    {c.change_type === 'updated' && c.new_brand && (
                      <p className="text-[0.65rem] text-[var(--stone)] mt-0.5">
                        → {c.new_brand} {c.new_model}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="px-5 py-4">
              <button onClick={dismissChanges} className="btn-primary w-full py-2.5 text-xs justify-center">
                확인
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Types ─────────────────────────────────────────────────────────────────────

type ShoeChange = {
  id: string
  shoe_ref: string
  change_type: 'deleted' | 'updated'
  old_brand: string
  old_model: string
  new_brand: string | null
  new_model: string | null
  changed_at: string
}
