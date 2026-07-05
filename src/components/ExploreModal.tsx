'use client'

import { useEffect, useState, useMemo } from 'react'
import { X, Search, Plus, ChevronDown, ChevronUp, Loader2, Check } from 'lucide-react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { Shoe } from '@/lib/types'
import { pickBestColorwayImage } from '@/lib/colorway'

const CATEGORY_GROUPS = [
  {
    label: 'Type',
    items: [
      { value: 'stability', label: 'Stability' },
      { value: 'cushioned', label: 'Cushioned' },
      { value: 'responsive', label: 'Responsive' },
      { value: 'motion_control', label: 'Motion Control' },
      { value: 'minimalist', label: 'Minimalist' },
      { value: 'plated', label: 'Plated' },
    ],
  },
  {
    label: 'Purpose',
    items: [
      { value: 'racing', label: 'Racing' },
      { value: 'daily_training', label: 'Daily Training' },
      { value: 'long_run', label: 'Long Run' },
      { value: 'recovery', label: 'Recovery Run' },
      { value: 'trail', label: 'Trail' },
      { value: 'tempo', label: 'Tempo / Workout' },
    ],
  },
]

const ATTR_GROUPS = [
  {
    key: 'toe_box',
    label: 'Toe Box',
    options: [
      { value: 'wide', label: 'Wide' },
      { value: 'normal', label: 'Normal' },
      { value: 'narrow', label: 'Narrow' },
    ],
  },
  {
    key: 'midsole_feel',
    label: 'Midsole',
    options: [
      { value: 'soft', label: 'Soft' },
      { value: 'medium', label: 'Medium' },
      { value: 'firm', label: 'Firm' },
    ],
  },
  {
    key: 'outsole_grip',
    label: 'Grip',
    options: [
      { value: 'grippy', label: 'Grippy' },
      { value: 'average', label: 'Average' },
      { value: 'slippery', label: 'Slippery' },
    ],
  },
]

// ── Types ─────────────────────────────────────────────────────────────────────

type ShoeAgg = {
  catCounts: Record<string, number>
  catVoters: number
  attrCounts: Record<string, Record<string, number>>
  attrTotals: Record<string, number>
  ratingSum: number
  ratingCount: number
}

type RawCommunityShoe = {
  id: string
  brand: string
  model: string
  image_url: string | null
}

type ShoeEntry = {
  shoeRef: string
  brand: string
  model: string
  imageUrl: string | null
}

type ExploreColorway = {
  id: string
  color: string
  image_url: string | null
}

type QuickAdd = {
  shoeRef: string
  brand: string
  model: string
  colorway: ExploreColorway | null
  shoeImageUrl: string | null
}

type ActiveFilter =
  | { type: 'category'; value: string; label: string }
  | { type: 'attr'; key: string; value: string; label: string }
  | null

interface Props {
  userShoes: Shoe[]
  onClose: () => void
  onAdded?: () => void
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function ExploreModal({ userShoes, onClose, onAdded }: Props) {
  const supabase = createClient()
  const [loading, setLoading] = useState(true)
  const [searchText, setSearchText] = useState('')
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>(null)

  const [rawCommunityShoes, setRawCommunityShoes] = useState<RawCommunityShoe[]>([])
  const [imgFallbacks, setImgFallbacks] = useState<Record<string, string>>({})
  const [aggMap, setAggMap] = useState<Map<string, ShoeAgg>>(new Map())
  const [colorwayCountMap, setColorwayCountMap] = useState<Map<string, number>>(new Map())

  // Colorway expand state
  const [expandedRef, setExpandedRef] = useState<string | null>(null)
  const [colorwayCache, setColorwayCache] = useState<Map<string, ExploreColorway[]>>(new Map())
  const [colorwayLoading, setColorwayLoading] = useState<string | null>(null)

  // Quick add state
  const [quickAdd, setQuickAdd] = useState<QuickAdd | null>(null)
  const [qaForm, setQaForm] = useState({ nickname: '', size: '', maxMileage: '800' })
  const [qaLoading, setQaLoading] = useState(false)
  const [qaError, setQaError] = useState('')
  const [addedColorwayIds, setAddedColorwayIds] = useState<Set<string>>(new Set())

  // shoeRef → user's shoe.id (for "View" link)
  const ownedMap = useMemo(
    () =>
      new Map(
        userShoes
          .filter(s => s.sneaker_db_id)
          .map(s => [s.sneaker_db_id!, s.id])
      ),
    [userShoes]
  )

  // "brand|model|color" set for per-colorway owned check
  const ownedColorSet = useMemo(
    () =>
      new Set(
        userShoes.map(
          s =>
            `${s.brand.toLowerCase()}|${s.model.toLowerCase()}|${(s.color || '').toLowerCase()}`
        )
      ),
    [userShoes]
  )

  useEffect(() => {
    async function load() {
      const { data: cData } = await supabase
        .from('community_shoes')
        .select('id, brand, model, image_url')
      const cShoes = (cData || []) as RawCommunityShoe[]
      setRawCommunityShoes(cShoes)

      const communityRefs = cShoes.map(s => `c-${s.id}`)
      const nonCommunityRefs = [
        ...new Set(
          userShoes
            .filter(s => s.sneaker_db_id && !s.sneaker_db_id.startsWith('c-'))
            .map(s => s.sneaker_db_id!)
        ),
      ]
      const allRefs = [...communityRefs, ...nonCommunityRefs]

      const [ratingsRes, cwRes] = await Promise.all([
        allRefs.length > 0
          ? supabase
              .from('shoe_ratings')
              .select(
                'shoe_ref, categories, toe_box, midsole_feel, outsole_grip, breathability, durability, rating'
              )
              .in('shoe_ref', allRefs)
          : Promise.resolve({ data: [] }),
        supabase.from('shoe_colorways').select('brand, model'),
      ])

      // Build aggMap
      const map = new Map<string, ShoeAgg>()
      for (const r of ((ratingsRes.data || []) as Record<string, unknown>[])) {
        const ref = r.shoe_ref as string
        if (!map.has(ref)) {
          map.set(ref, {
            catCounts: {},
            catVoters: 0,
            attrCounts: {},
            attrTotals: {},
            ratingSum: 0,
            ratingCount: 0,
          })
        }
        const agg = map.get(ref)!
        const cats = r.categories as string[] | null
        if (cats && cats.length > 0) {
          agg.catVoters++
          for (const c of cats) agg.catCounts[c] = (agg.catCounts[c] ?? 0) + 1
        }
        for (const k of ['toe_box', 'midsole_feel', 'outsole_grip', 'breathability', 'durability']) {
          const v = r[k] as string | null
          if (v) {
            if (!agg.attrCounts[k]) agg.attrCounts[k] = {}
            agg.attrCounts[k][v] = (agg.attrCounts[k][v] ?? 0) + 1
            agg.attrTotals[k] = (agg.attrTotals[k] ?? 0) + 1
          }
        }
        const rat = r.rating as number | null
        if (rat != null) { agg.ratingSum += rat; agg.ratingCount++ }
      }
      setAggMap(map)

      // Build colorway count map
      const countMap = new Map<string, number>()
      for (const cw of ((cwRes.data || []) as { brand: string; model: string }[])) {
        const key = `${cw.brand.toLowerCase()}|${cw.model.toLowerCase()}`
        countMap.set(key, (countMap.get(key) ?? 0) + 1)
      }
      setColorwayCountMap(countMap)

      // Image fallbacks for community shoes missing image_url
      const noImg = cShoes.filter(s => !s.image_url)
      if (noImg.length > 0) {
        const pairs = [
          ...new Map(
            noImg.map(s => [
              `${s.brand.toLowerCase()}|${s.model.toLowerCase()}`,
              { brand: s.brand, model: s.model },
            ])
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
            if (img) fallbacks[`${brand.toLowerCase()}|${model.toLowerCase()}`] = img
          })
        )
        setImgFallbacks(fallbacks)
      }

      setLoading(false)
    }

    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Build shoe list
  const shoeList = useMemo<ShoeEntry[]>(() => {
    const communityEntries = rawCommunityShoes
      .filter(s => {
        const ref = `c-${s.id}`
        return ownedMap.has(ref) || aggMap.has(ref)
      })
      .map(s => {
        const imgKey = `${s.brand.toLowerCase()}|${s.model.toLowerCase()}`
        return {
          shoeRef: `c-${s.id}`,
          brand: s.brand,
          model: s.model,
          imageUrl: s.image_url || imgFallbacks[imgKey] || null,
        }
      })

    const communityRefSet = new Set(communityEntries.map(e => e.shoeRef))
    const seenNonCommunity = new Set<string>()
    const nonCommunityEntries: ShoeEntry[] = []
    for (const s of userShoes) {
      if (!s.sneaker_db_id || s.sneaker_db_id.startsWith('c-')) continue
      if (communityRefSet.has(s.sneaker_db_id)) continue
      if (seenNonCommunity.has(s.sneaker_db_id)) continue
      seenNonCommunity.add(s.sneaker_db_id)
      nonCommunityEntries.push({
        shoeRef: s.sneaker_db_id,
        brand: s.brand,
        model: s.model,
        imageUrl: s.image_url || null,
      })
    }

    return [...communityEntries, ...nonCommunityEntries]
  }, [rawCommunityShoes, imgFallbacks, aggMap, ownedMap, userShoes])

  const results = useMemo(() => {
    const q = searchText.trim().toLowerCase()

    let list = shoeList.filter(
      s =>
        !q ||
        s.brand.toLowerCase().includes(q) ||
        s.model.toLowerCase().includes(q) ||
        `${s.brand} ${s.model}`.toLowerCase().includes(q)
    )

    if (activeFilter?.type === 'category') {
      const cat = activeFilter.value
      list = list.filter(s => (aggMap.get(s.shoeRef)?.catCounts[cat] ?? 0) > 0)
      list.sort((a, b) => {
        const aggA = aggMap.get(a.shoeRef)
        const aggB = aggMap.get(b.shoeRef)
        const pA = aggA && aggA.catVoters > 0 ? aggA.catCounts[cat] / aggA.catVoters : 0
        const pB = aggB && aggB.catVoters > 0 ? aggB.catCounts[cat] / aggB.catVoters : 0
        return pB - pA
      })
    } else if (activeFilter?.type === 'attr') {
      const { key, value } = activeFilter
      list = list.filter(s => (aggMap.get(s.shoeRef)?.attrCounts[key]?.[value] ?? 0) > 0)
      list.sort((a, b) => {
        const aggA = aggMap.get(a.shoeRef)
        const aggB = aggMap.get(b.shoeRef)
        const pA =
          aggA && aggA.attrTotals[key] > 0
            ? (aggA.attrCounts[key]?.[value] ?? 0) / aggA.attrTotals[key]
            : 0
        const pB =
          aggB && aggB.attrTotals[key] > 0
            ? (aggB.attrCounts[key]?.[value] ?? 0) / aggB.attrTotals[key]
            : 0
        return pB - pA
      })
    } else {
      list.sort(
        (a, b) =>
          (aggMap.get(b.shoeRef)?.ratingCount ?? 0) - (aggMap.get(a.shoeRef)?.ratingCount ?? 0)
      )
    }

    return list.map(s => {
      const agg = aggMap.get(s.shoeRef)
      let metric: { pct: number; label: string; voters: number } | null = null
      if (activeFilter?.type === 'category' && agg && agg.catVoters > 0) {
        const count = agg.catCounts[activeFilter.value] ?? 0
        metric = { pct: Math.round((count / agg.catVoters) * 100), label: activeFilter.label, voters: agg.catVoters }
      } else if (activeFilter?.type === 'attr' && agg && agg.attrTotals[activeFilter.key] > 0) {
        const count = agg.attrCounts[activeFilter.key]?.[activeFilter.value] ?? 0
        const attrLabel =
          activeFilter.key === 'toe_box' ? 'Toe Box' :
          activeFilter.key === 'midsole_feel' ? 'Midsole' : 'Grip'
        metric = {
          pct: Math.round((count / agg.attrTotals[activeFilter.key]) * 100),
          label: `${activeFilter.label} ${attrLabel}`,
          voters: agg.attrTotals[activeFilter.key],
        }
      }
      return { ...s, agg, metric, ownedShoeId: ownedMap.get(s.shoeRef) }
    })
  }, [shoeList, aggMap, searchText, activeFilter, ownedMap])

  function toggleFilter(f: NonNullable<ActiveFilter>) {
    setActiveFilter(prev => {
      if (!prev) return f
      if (f.type === 'category' && prev.type === 'category' && prev.value === f.value) return null
      if (f.type === 'attr' && prev.type === 'attr' && prev.key === f.key && prev.value === f.value) return null
      return f
    })
  }

  async function loadColorwaysForShoe(shoeRef: string, brand: string, model: string) {
    if (colorwayCache.has(shoeRef)) return
    setColorwayLoading(shoeRef)
    const { data } = await supabase
      .from('shoe_colorways')
      .select('id, color, image_url')
      .ilike('brand', brand)
      .ilike('model', model)
      .order('created_at', { ascending: true })
    setColorwayCache(prev => {
      const next = new Map(prev)
      next.set(shoeRef, (data || []) as ExploreColorway[])
      return next
    })
    setColorwayLoading(null)
  }

  function toggleExpand(shoeRef: string, brand: string, model: string) {
    if (expandedRef === shoeRef) {
      setExpandedRef(null)
      setQuickAdd(null)
    } else {
      setExpandedRef(shoeRef)
      setQuickAdd(null)
      loadColorwaysForShoe(shoeRef, brand, model)
    }
  }

  async function doQuickAdd() {
    if (!quickAdd) return
    setQaLoading(true)
    setQaError('')

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setQaLoading(false); return }

    const imageUrl = quickAdd.colorway?.image_url || quickAdd.shoeImageUrl

    // Pull specs from community_shoes
    let specs: Record<string, string | undefined> | null = null
    if (quickAdd.shoeRef.startsWith('c-')) {
      const { data: cs } = await supabase
        .from('community_shoes')
        .select('weight, drop, stack_height, cushioning')
        .eq('id', quickAdd.shoeRef.slice(2))
        .maybeSingle()
      if (cs) {
        const s = {
          weight: cs.weight ?? undefined,
          drop: cs.drop ?? undefined,
          stack_height: cs.stack_height ?? undefined,
          cushioning: cs.cushioning ?? undefined,
        }
        if (Object.values(s).some(v => v)) specs = s
      }
    }

    const { error } = await supabase.from('shoes').insert({
      user_id: user.id,
      brand: quickAdd.brand,
      model: quickAdd.model,
      nickname: qaForm.nickname.trim() || null,
      color: quickAdd.colorway?.color || null,
      size: qaForm.size.trim() ? qaForm.size.trim() + 'mm' : null,
      image_url: imageUrl || null,
      max_mileage: parseFloat(qaForm.maxMileage) || 800,
      current_mileage: 0,
      is_retired: false,
      specs,
      sneaker_db_id: quickAdd.shoeRef,
    })

    if (error) {
      setQaError(error.message)
      setQaLoading(false)
      return
    }

    // Mark colorway as just-added
    if (quickAdd.colorway) {
      setAddedColorwayIds(prev => new Set([...prev, quickAdd.colorway!.id]))
    }
    setQaLoading(false)
    setQuickAdd(null)
    setQaForm({ nickname: '', size: '', maxMileage: '800' })
    onAdded?.()
  }

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white overflow-hidden">
      {/* Header */}
      <div className="safe-area-top border-b border-[var(--border)] bg-white shrink-0">
        <div className="px-4 h-14 flex items-center gap-3">
          <button
            onClick={onClose}
            className="text-[var(--stone)] hover:text-[var(--ink)] transition-colors p-1 -ml-1"
          >
            <X size={18} />
          </button>
          <p className="text-[0.6rem] tracking-[0.2em] text-[var(--stone)] uppercase font-medium flex-1">
            Explore
          </p>
        </div>
      </div>

      {/* Search */}
      <div className="border-b border-[var(--border)] bg-white shrink-0 px-4 py-2.5">
        <div className="flex items-center gap-2.5 border border-[var(--border)] px-3 py-2 focus-within:border-[var(--border-strong)] transition-colors">
          <Search size={13} className="text-[var(--stone-light)] shrink-0" />
          <input
            type="text"
            placeholder="Search by brand or model..."
            value={searchText}
            onChange={e => setSearchText(e.target.value)}
            autoFocus
            className="flex-1 text-sm text-[var(--ink)] placeholder:text-[var(--stone-light)] bg-transparent outline-none min-w-0"
          />
          {searchText && (
            <button onClick={() => setSearchText('')} className="text-[var(--stone-light)] hover:text-[var(--stone)] shrink-0">
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="border-b border-[var(--border)] bg-white shrink-0 px-4 py-3 space-y-2.5">
        {CATEGORY_GROUPS.map(group => (
          <div key={group.label} className="flex items-start gap-2 min-w-0">
            <span className="text-[0.55rem] tracking-[0.1em] text-[var(--stone-light)] uppercase shrink-0 w-14 pt-1">
              {group.label}
            </span>
            <div className="flex flex-wrap gap-1.5 min-w-0">
              {group.items.map(item => {
                const isActive = activeFilter?.type === 'category' && activeFilter.value === item.value
                return (
                  <button
                    key={item.value}
                    onClick={() => toggleFilter({ type: 'category', value: item.value, label: item.label })}
                    className={`px-2.5 py-1 text-[0.62rem] tracking-wide border rounded-sm transition-all ${
                      isActive
                        ? 'bg-[var(--ink)] text-white border-[var(--ink)]'
                        : 'text-[var(--stone)] border-[var(--border)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {item.label}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
        {ATTR_GROUPS.map(group => (
          <div key={group.key} className="flex items-start gap-2 min-w-0">
            <span className="text-[0.55rem] tracking-[0.1em] text-[var(--stone-light)] uppercase shrink-0 w-14 pt-1">
              {group.label}
            </span>
            <div className="flex flex-wrap gap-1.5 min-w-0">
              {group.options.map(opt => {
                const isActive =
                  activeFilter?.type === 'attr' &&
                  activeFilter.key === group.key &&
                  activeFilter.value === opt.value
                return (
                  <button
                    key={opt.value}
                    onClick={() => toggleFilter({ type: 'attr', key: group.key, value: opt.value, label: opt.label })}
                    className={`px-2.5 py-1 text-[0.62rem] tracking-wide border rounded-sm transition-all ${
                      isActive
                        ? 'bg-[var(--ink)] text-white border-[var(--ink)]'
                        : 'text-[var(--stone)] border-[var(--border)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Results */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-5 h-5 border border-[var(--ink)] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="px-4 py-4">
            {results.length === 0 ? (
              <p className="text-center text-xs text-[var(--stone)] py-16">
                {searchText || activeFilter ? 'No matching shoes' : 'No shoes found'}
              </p>
            ) : (
              <div className="space-y-2">
                <p className="text-[0.58rem] tracking-[0.12em] text-[var(--stone-light)] uppercase mb-3">
                  {results.length} {results.length === 1 ? 'shoe' : 'shoes'}
                  {activeFilter && (
                    <>
                      {' · '}
                      <button
                        onClick={() => setActiveFilter(null)}
                        className="underline hover:text-[var(--stone)] transition-colors"
                      >
                        Clear filter
                      </button>
                    </>
                  )}
                </p>

                {results.map(({ shoeRef, brand, model, imageUrl, agg, metric, ownedShoeId }) => {
                  const avgRating =
                    agg && agg.ratingCount > 0 ? (agg.ratingSum / agg.ratingCount).toFixed(1) : null
                  const cwKey = `${brand.toLowerCase()}|${model.toLowerCase()}`
                  const cwCount = colorwayCountMap.get(cwKey) ?? 0
                  const isExpanded = expandedRef === shoeRef
                  const colorways = colorwayCache.get(shoeRef) ?? []
                  const isLoadingCw = colorwayLoading === shoeRef

                  return (
                    <div
                      key={shoeRef}
                      className="border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors"
                    >
                      {/* ── Main row ── */}
                      <div className="flex items-center gap-3 p-3">
                        {/* Thumbnail */}
                        <div className="w-16 h-12 bg-[var(--bg-subtle)] shrink-0 flex items-center justify-center overflow-hidden">
                          {imageUrl ? (
                            <img
                              src={imageUrl}
                              alt={`${brand} ${model}`}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <span className="text-[0.45rem] text-[var(--stone-light)] uppercase tracking-wider">no img</span>
                          )}
                        </div>

                        {/* Info */}
                        <div className="flex-1 min-w-0">
                          <p className="text-[0.55rem] tracking-[0.12em] text-[var(--stone)] uppercase">
                            {brand}
                          </p>
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-[0.82rem] font-semibold text-[var(--ink)] truncate leading-tight">
                              {model}
                            </p>
                            {ownedShoeId && (
                              <Link
                                href={`/shoes/${ownedShoeId}`}
                                onClick={onClose}
                                className="shrink-0 text-[0.52rem] tracking-[0.08em] text-[var(--stone)] border border-[var(--border)] px-1.5 py-0.5 uppercase hover:border-[var(--border-strong)] transition-colors"
                              >
                                Owned ↗
                              </Link>
                            )}
                          </div>
                          {avgRating && (
                            <span className="text-[0.58rem] text-[var(--stone-light)]">
                              ★ {avgRating} ({agg!.ratingCount})
                            </span>
                          )}
                        </div>

                        {/* Right: metric + colors button */}
                        <div className="shrink-0 flex flex-col items-end gap-1.5">
                          {metric && (
                            <div className="text-right">
                              <p className="text-xl font-black text-[var(--ink)] leading-none">{metric.pct}%</p>
                              <p className="text-[0.52rem] text-[var(--stone)] mt-0.5 leading-tight">{metric.label}</p>
                              <p className="text-[0.52rem] text-[var(--stone-light)]">{metric.voters} votes</p>
                            </div>
                          )}
                          <button
                            onClick={() => toggleExpand(shoeRef, brand, model)}
                            className={`flex items-center gap-1 text-[0.58rem] px-2 py-1 border rounded-sm transition-all whitespace-nowrap ${
                              isExpanded
                                ? 'border-[var(--ink)] text-[var(--ink)] bg-[var(--bg-subtle)]'
                                : 'border-[var(--border)] text-[var(--stone)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]'
                            }`}
                          >
                            {cwCount > 0 ? `${cwCount} Colors` : 'Colors'}
                            {isExpanded ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                          </button>
                        </div>
                      </div>

                      {/* ── Expanded colorway panel ── */}
                      {isExpanded && (
                        <div className="border-t border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-3 space-y-3">
                          {isLoadingCw ? (
                            <div className="flex items-center gap-2 text-[var(--stone)] py-1">
                              <Loader2 size={12} className="animate-spin" />
                              <span className="text-xs">Loading colorways...</span>
                            </div>
                          ) : colorways.length === 0 ? (
                            <div className="space-y-2">
                              <p className="text-[0.65rem] text-[var(--stone-light)]">등록된 컬러웨이 없음</p>
                              {!ownedShoeId && (
                                <button
                                  onClick={() => {
                                    setQuickAdd({ shoeRef, brand, model, colorway: null, shoeImageUrl: imageUrl })
                                    setQaForm({ nickname: '', size: '', maxMileage: '800' })
                                    setQaError('')
                                  }}
                                  className="btn-primary text-[0.6rem] py-1.5 px-3"
                                >
                                  <Plus size={11} />
                                  내 컬렉션에 추가
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="flex gap-2 overflow-x-auto pb-1">
                              {colorways.map(cw => {
                                const cwOwnedKey = `${brand.toLowerCase()}|${model.toLowerCase()}|${cw.color.toLowerCase()}`
                                const isOwned = ownedColorSet.has(cwOwnedKey)
                                const justAdded = addedColorwayIds.has(cw.id)
                                const isSelectedForAdd = quickAdd?.colorway?.id === cw.id

                                return (
                                  <div
                                    key={cw.id}
                                    className={`shrink-0 w-[4.5rem] border rounded-sm overflow-hidden bg-white transition-all ${
                                      isSelectedForAdd
                                        ? 'border-[var(--ink)] shadow-sm'
                                        : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                                    }`}
                                  >
                                    <div className="relative h-14 bg-[var(--bg-subtle)]">
                                      {cw.image_url ? (
                                        <img
                                          src={cw.image_url}
                                          alt={cw.color}
                                          className="w-full h-full object-contain p-1 mix-blend-multiply"
                                        />
                                      ) : (
                                        <div className="w-full h-full flex items-center justify-center text-base opacity-20">
                                          👟
                                        </div>
                                      )}
                                    </div>
                                    <div className="p-1.5 space-y-1">
                                      <p className="text-[0.55rem] leading-tight truncate text-[var(--ink)]">
                                        {cw.color}
                                      </p>
                                      {isOwned || justAdded ? (
                                        <span className="flex items-center gap-0.5 text-[0.5rem] text-[var(--safe)]">
                                          <Check size={8} /> 보유중
                                        </span>
                                      ) : (
                                        <button
                                          onClick={() => {
                                            setQuickAdd({ shoeRef, brand, model, colorway: cw, shoeImageUrl: imageUrl })
                                            setQaForm({ nickname: '', size: '', maxMileage: '800' })
                                            setQaError('')
                                          }}
                                          className="w-full flex items-center justify-center gap-0.5 text-[0.52rem] py-0.5 border border-[var(--border)] rounded-sm text-[var(--stone)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] transition-all"
                                        >
                                          <Plus size={8} /> Add
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          )}

                          {/* ── Quick add form ── */}
                          {quickAdd?.shoeRef === shoeRef && (
                            <div className="border border-[var(--border)] bg-white p-3 space-y-2.5">
                              <p className="text-[0.6rem] font-medium tracking-wide text-[var(--ink)]">
                                내 컬렉션에 추가
                                {quickAdd.colorway && (
                                  <span className="ml-1 text-[var(--stone)] font-normal">
                                    — {quickAdd.colorway.color}
                                  </span>
                                )}
                              </p>
                              <div className="grid grid-cols-3 gap-2">
                                <div>
                                  <label className="block text-[0.55rem] text-[var(--stone)] mb-1">
                                    닉네임
                                  </label>
                                  <input
                                    value={qaForm.nickname}
                                    onChange={e => setQaForm(f => ({ ...f, nickname: e.target.value }))}
                                    placeholder="선택사항"
                                    className="admin-input text-[0.7rem]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[0.55rem] text-[var(--stone)] mb-1">
                                    사이즈 (mm)
                                  </label>
                                  <input
                                    value={qaForm.size}
                                    onChange={e => setQaForm(f => ({ ...f, size: e.target.value }))}
                                    placeholder="270"
                                    inputMode="decimal"
                                    className="admin-input text-[0.7rem]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[0.55rem] text-[var(--stone)] mb-1">
                                    최대 거리 (km)
                                  </label>
                                  <input
                                    value={qaForm.maxMileage}
                                    onChange={e => setQaForm(f => ({ ...f, maxMileage: e.target.value }))}
                                    inputMode="decimal"
                                    className="admin-input text-[0.7rem]"
                                  />
                                </div>
                              </div>
                              {qaError && (
                                <p className="text-[0.6rem] text-[var(--danger)]">{qaError}</p>
                              )}
                              <div className="flex gap-2">
                                <button
                                  onClick={doQuickAdd}
                                  disabled={qaLoading}
                                  className="btn-primary flex-1 py-2 text-[0.65rem] justify-center disabled:opacity-40"
                                >
                                  {qaLoading ? (
                                    <Loader2 size={11} className="animate-spin" />
                                  ) : (
                                    <Plus size={11} />
                                  )}
                                  컬렉션에 추가
                                </button>
                                <button
                                  onClick={() => { setQuickAdd(null); setQaError('') }}
                                  className="btn-secondary py-2 px-3 text-[0.65rem]"
                                >
                                  취소
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
