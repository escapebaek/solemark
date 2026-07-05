'use client'

import { useEffect, useState, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { ChevronLeft, Plus, Edit2, Trash2, X, Save, RefreshCw, Star } from 'lucide-react'
import Link from 'next/link'
import Image from 'next/image'

// ─── Types ────────────────────────────────────────────────────────────────────

type CommunityShoe = {
  id: string; brand: string; model: string
  image_url: string | null; weight: string | null; drop: string | null
  stack_height: string | null; cushioning: string | null; description: string | null
  usage_count: number | null; created_at: string | null
}

type Colorway = {
  id: string; brand: string; model: string; color: string
  image_url: string | null; created_at: string | null
}

type Rating = {
  shoe_ref: string; user_id: string; display_name: string
  rating: number | null; categories: string[]
  toe_box: string | null; midsole_feel: string | null; outsole_grip: string | null
  created_at: string | null
}

type Comment = {
  id: string; shoe_ref: string; user_id: string
  display_name: string; content: string; created_at: string | null
}

type Tab = 'shoes' | 'colorways' | 'ratings' | 'comments'

type ShoeForm = {
  brand: string; model: string; image_url: string
  weight: string; drop: string; stack_height: string
  cushioning: string; description: string
}

const EMPTY_FORM: ShoeForm = {
  brand: '', model: '', image_url: '',
  weight: '', drop: '', stack_height: '',
  cushioning: '', description: '',
}

function shoeToForm(s: CommunityShoe): ShoeForm {
  return {
    brand: s.brand, model: s.model, image_url: s.image_url ?? '',
    weight: s.weight ?? '', drop: s.drop ?? '', stack_height: s.stack_height ?? '',
    cushioning: s.cushioning ?? '', description: s.description ?? '',
  }
}

// ─── Main Component ────────────────────────────────────────────────────────────

export default function AdminDashboard() {
  const supabase = createClient()
  const [activeTab, setActiveTab] = useState<Tab>('shoes')
  const [loading, setLoading] = useState(true)

  const [shoes, setShoes] = useState<CommunityShoe[]>([])
  const [colorways, setColorways] = useState<Colorway[]>([])
  const [ratings, setRatings] = useState<Rating[]>([])
  const [comments, setComments] = useState<Comment[]>([])

  const [editTarget, setEditTarget] = useState<CommunityShoe | null>(null)
  const [isAdding, setIsAdding] = useState(false)
  const [form, setForm] = useState<ShoeForm>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null)

  // Colorway add modal
  const [addingColorway, setAddingColorway] = useState(false)
  const [cwForm, setCwForm] = useState({ brand: '', model: '', color: '', image_url: '' })
  const [cwSaving, setCwSaving] = useState(false)
  const [cwError, setCwError] = useState('')

  // Colorway edit modal
  const [editColorway, setEditColorway] = useState<Colorway | null>(null)
  const [editCwForm, setEditCwForm] = useState({ color: '', image_url: '' })
  const [editCwSaving, setEditCwSaving] = useState(false)
  const [editCwError, setEditCwError] = useState('')

  const loadAll = useCallback(async () => {
    setLoading(true)
    const [s, c, r, co] = await Promise.all([
      supabase.from('community_shoes').select('*').order('brand').order('model'),
      supabase.from('shoe_colorways').select('*').order('brand').order('model'),
      supabase.from('shoe_ratings').select('*').order('created_at', { ascending: false }),
      supabase.from('shoe_comments').select('*').order('created_at', { ascending: false }),
    ])
    setShoes((s.data ?? []) as CommunityShoe[])
    setColorways((c.data ?? []) as Colorway[])
    setRatings((r.data ?? []) as Rating[])
    setComments((co.data ?? []) as Comment[])
    setLoading(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { loadAll() }, [loadAll])

  // ── Shoe CRUD ────────────────────────────────────────────────────────────────

  function openAdd() {
    setForm(EMPTY_FORM)
    setEditTarget(null)
    setIsAdding(true)
  }

  function openEdit(shoe: CommunityShoe) {
    setForm(shoeToForm(shoe))
    setEditTarget(shoe)
    setIsAdding(false)
  }

  function closeModal() {
    setEditTarget(null)
    setIsAdding(false)
    setSaving(false)
  }

  async function saveShoe() {
    if (!form.brand.trim() || !form.model.trim()) return
    setSaving(true)
    const payload = {
      brand: form.brand.trim(), model: form.model.trim(),
      image_url: form.image_url.trim() || null,
      weight: form.weight.trim() || null,
      drop: form.drop.trim() || null,
      stack_height: form.stack_height.trim() || null,
      cushioning: form.cushioning.trim() || null,
      description: form.description.trim() || null,
    }

    if (isAdding) {
      const { data, error } = await supabase.from('community_shoes').insert(payload).select()
      if (!error && data?.[0]) setShoes(prev => [...prev, data[0] as CommunityShoe].sort((a, b) => a.brand.localeCompare(b.brand)))
    } else if (editTarget) {
      const { error } = await supabase.from('community_shoes').update(payload).eq('id', editTarget.id)
      if (!error) {
        setShoes(prev => prev.map(s => s.id === editTarget.id ? { ...s, ...payload } : s))
        // Log brand/model changes so users see a notification
        if (payload.brand !== editTarget.brand || payload.model !== editTarget.model) {
          await supabase.from('community_shoe_changes').insert({
            shoe_ref: `c-${editTarget.id}`,
            change_type: 'updated',
            old_brand: editTarget.brand,
            old_model: editTarget.model,
            new_brand: payload.brand,
            new_model: payload.model,
          })
        }
      }
    }
    closeModal()
  }

  async function deleteShoe(id: string) {
    const shoe = shoes.find(s => s.id === id)
    const { error } = await supabase.from('community_shoes').delete().eq('id', id)
    if (!error) {
      setShoes(prev => prev.filter(s => s.id !== id))
      if (shoe) {
        // Cascade: delete all colorways matching this shoe's brand+model
        await supabase.from('shoe_colorways').delete()
          .ilike('brand', shoe.brand)
          .ilike('model', shoe.model)
        setColorways(prev => prev.filter(c =>
          !(c.brand.toLowerCase() === shoe.brand.toLowerCase() &&
            c.model.toLowerCase() === shoe.model.toLowerCase())
        ))
        await supabase.from('community_shoe_changes').insert({
          shoe_ref: `c-${id}`,
          change_type: 'deleted',
          old_brand: shoe.brand,
          old_model: shoe.model,
        })
      }
    }
    setDeleteConfirm(null)
  }

  // ── Colorway/Rating/Comment delete ──────────────────────────────────────────

  async function deleteColorway(id: string) {
    const { error } = await supabase.from('shoe_colorways').delete().eq('id', id)
    if (!error) setColorways(prev => prev.filter(c => c.id !== id))
    setDeleteConfirm(null)
  }

  function openEditColorway(cw: Colorway) {
    setEditColorway(cw)
    setEditCwForm({ color: cw.color, image_url: cw.image_url ?? '' })
    setEditCwError('')
  }

  async function updateColorway() {
    if (!editColorway || !editCwForm.color.trim()) return
    setEditCwSaving(true)
    setEditCwError('')
    const payload = {
      color: editCwForm.color.trim(),
      image_url: editCwForm.image_url.trim() || null,
    }
    const { error } = await supabase.from('shoe_colorways').update(payload).eq('id', editColorway.id)
    if (error) {
      setEditCwError(error.message)
      setEditCwSaving(false)
      return
    }
    setColorways(prev => prev.map(c => c.id === editColorway.id ? { ...c, ...payload } : c))
    setEditCwSaving(false)
    setEditColorway(null)
  }

  function openAddColorway(brand = '', model = '') {
    setCwForm({ brand, model, color: '', image_url: '' })
    setAddingColorway(true)
  }

  async function saveColorway() {
    if (!cwForm.brand.trim() || !cwForm.model.trim() || !cwForm.color.trim()) return
    setCwSaving(true)
    setCwError('')
    const { data: { user } } = await supabase.auth.getUser()
    const payload = {
      brand: cwForm.brand.trim(),
      model: cwForm.model.trim(),
      color: cwForm.color.trim(),
      image_url: cwForm.image_url.trim() || null,
      created_by: user?.id ?? null,
    }
    const { data, error } = await supabase.from('shoe_colorways').insert(payload).select()
    if (error) {
      setCwError(error.message)
      setCwSaving(false)
      return
    }
    if (data?.[0]) {
      setColorways(prev => [...prev, data[0] as Colorway].sort((a, b) =>
        a.brand.localeCompare(b.brand) || a.model.localeCompare(b.model)
      ))
    }
    setCwSaving(false)
    setAddingColorway(false)
    setCwError('')
  }

  async function deleteRating(shoe_ref: string, user_id: string) {
    const { error } = await supabase.from('shoe_ratings').delete()
      .eq('shoe_ref', shoe_ref).eq('user_id', user_id)
    if (!error) setRatings(prev => prev.filter(r => !(r.shoe_ref === shoe_ref && r.user_id === user_id)))
    setDeleteConfirm(null)
  }

  async function deleteComment(id: string) {
    const { error } = await supabase.from('shoe_comments').delete().eq('id', id)
    if (!error) setComments(prev => prev.filter(c => c.id !== id))
    setDeleteConfirm(null)
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  function fmtDate(iso: string | null) {
    if (!iso) return '—'
    return new Date(iso).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric', year: 'numeric' })
  }

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'shoes', label: 'Community Shoes', count: shoes.length },
    { key: 'colorways', label: 'Colorways', count: colorways.length },
    { key: 'ratings', label: 'Ratings', count: ratings.length },
    { key: 'comments', label: 'Comments', count: comments.length },
  ]

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-[#fafaf9] overflow-x-hidden">

      {/* Header */}
      <header className="safe-area-top sticky top-0 z-20 bg-white border-b border-[var(--border)]">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center text-[var(--stone)] hover:text-[var(--ink)] transition-colors">
              <ChevronLeft size={18} />
            </Link>
            <div>
              <h1 className="text-sm font-bold tracking-wide text-[var(--ink)]">Admin Panel</h1>
              <p className="text-[0.6rem] text-[var(--stone)] tracking-wide">SOLEMATE DB Management</p>
            </div>
          </div>
          <button
            onClick={loadAll}
            className="flex items-center gap-1.5 text-[0.65rem] text-[var(--stone)] hover:text-[var(--ink)] transition-colors px-2 py-1"
          >
            <RefreshCw size={12} />
            Refresh
          </button>
        </div>
      </header>

      {/* Tabs */}
      <div className="sticky top-14 z-10 bg-white border-b border-[var(--border)] overflow-x-auto">
        <div className="max-w-6xl mx-auto px-4 flex">
          {tabs.map(t => (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              className={`px-4 py-3 text-[0.7rem] font-medium whitespace-nowrap border-b-2 transition-colors ${
                activeTab === t.key
                  ? 'border-[var(--ink)] text-[var(--ink)]'
                  : 'border-transparent text-[var(--stone)] hover:text-[var(--ink)]'
              }`}
            >
              {t.label}
              <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[0.58rem] ${
                activeTab === t.key ? 'bg-[var(--ink)] text-white' : 'bg-[var(--bg-subtle)] text-[var(--stone)]'
              }`}>
                {t.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <main className="max-w-6xl mx-auto px-4 py-6">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-5 h-5 border border-[var(--ink)] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : activeTab === 'shoes' ? (
          <ShoesTab
            shoes={shoes}
            onAdd={openAdd}
            onEdit={openEdit}
            onDelete={id => setDeleteConfirm(`shoe:${id}`)}
            deleteConfirm={deleteConfirm}
            onConfirmDelete={id => deleteShoe(id)}
            onCancelDelete={() => setDeleteConfirm(null)}
            fmtDate={fmtDate}
          />
        ) : activeTab === 'colorways' ? (
          <ColorwaysTab
            colorways={colorways}
            shoes={shoes}
            onAdd={openAddColorway}
            onEdit={openEditColorway}
            onDelete={id => setDeleteConfirm(`colorway:${id}`)}
            deleteConfirm={deleteConfirm}
            onConfirmDelete={id => deleteColorway(id)}
            onCancelDelete={() => setDeleteConfirm(null)}
            fmtDate={fmtDate}
          />
        ) : activeTab === 'ratings' ? (
          <RatingsTab
            ratings={ratings}
            onDelete={(ref, uid) => setDeleteConfirm(`rating:${ref}::${uid}`)}
            deleteConfirm={deleteConfirm}
            onConfirmDelete={(ref, uid) => deleteRating(ref, uid)}
            onCancelDelete={() => setDeleteConfirm(null)}
            fmtDate={fmtDate}
          />
        ) : (
          <CommentsTab
            comments={comments}
            onDelete={id => setDeleteConfirm(`comment:${id}`)}
            deleteConfirm={deleteConfirm}
            onConfirmDelete={id => deleteComment(id)}
            onCancelDelete={() => setDeleteConfirm(null)}
            fmtDate={fmtDate}
          />
        )}
      </main>

      {/* Add Colorway Modal */}
      {addingColorway && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-sm shadow-xl overflow-hidden">
            <div className="border-b border-[var(--border)] px-5 py-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Add Colorway</h2>
              <button onClick={() => { setAddingColorway(false); setCwError('') }} className="text-[var(--stone)] hover:text-[var(--ink)]">
                <X size={16} />
              </button>
            </div>

            <div className="px-5 py-4 space-y-3">
              {/* Shoe picker — select from existing community shoes or type manually */}
              <FormRow label="Shoe (quick pick)">
                <select
                  onChange={e => {
                    const val = e.target.value
                    if (!val) return
                    const [brand, ...rest] = val.split('||')
                    setCwForm(f => ({ ...f, brand, model: rest.join('||') }))
                  }}
                  className="admin-input"
                  defaultValue=""
                >
                  <option value="">— 목록에서 선택 —</option>
                  {shoes.map(s => (
                    <option key={s.id} value={`${s.brand}||${s.model}`}>
                      {s.brand} {s.model}
                    </option>
                  ))}
                </select>
              </FormRow>

              <div className="grid grid-cols-2 gap-3">
                <FormRow label="Brand *">
                  <input
                    value={cwForm.brand}
                    onChange={e => setCwForm(f => ({ ...f, brand: e.target.value }))}
                    placeholder="Nike"
                    className="admin-input"
                  />
                </FormRow>
                <FormRow label="Model *">
                  <input
                    value={cwForm.model}
                    onChange={e => setCwForm(f => ({ ...f, model: e.target.value }))}
                    placeholder="Zoom Fly 6"
                    className="admin-input"
                  />
                </FormRow>
              </div>

              <FormRow label="Color *">
                <input
                  value={cwForm.color}
                  onChange={e => setCwForm(f => ({ ...f, color: e.target.value }))}
                  placeholder="e.g. Volt / Black"
                  className="admin-input"
                />
              </FormRow>

              <FormRow label="Image URL">
                <input
                  value={cwForm.image_url}
                  onChange={e => setCwForm(f => ({ ...f, image_url: e.target.value }))}
                  placeholder="https://..."
                  className="admin-input"
                />
              </FormRow>

              {cwForm.image_url && (
                <div className="relative h-32 w-full bg-[var(--bg-subtle)] rounded-sm overflow-hidden">
                  <Image src={cwForm.image_url} alt="preview" fill className="object-contain p-2" />
                </div>
              )}
            </div>

            {cwError && (
              <p className="mx-5 mb-0 text-[0.65rem] text-[var(--danger)] border border-red-200 bg-red-50 px-3 py-2">
                {cwError}
              </p>
            )}
            <div className="border-t border-[var(--border)] px-5 py-4 flex gap-2">
              <button
                onClick={saveColorway}
                disabled={cwSaving || !cwForm.brand.trim() || !cwForm.model.trim() || !cwForm.color.trim()}
                className="btn-primary flex-1 py-2.5 text-xs disabled:opacity-40"
              >
                <Save size={13} />
                {cwSaving ? 'Saving...' : 'Save Colorway'}
              </button>
              <button onClick={() => { setAddingColorway(false); setCwError('') }} className="btn-secondary flex-1 py-2.5 text-xs">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Colorway Modal */}
      {editColorway && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-sm shadow-xl overflow-hidden">
            <div className="border-b border-[var(--border)] px-5 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Edit Colorway</h2>
                <p className="text-[0.6rem] text-[var(--stone)] mt-0.5">{editColorway.brand} {editColorway.model}</p>
              </div>
              <button onClick={() => setEditColorway(null)} className="text-[var(--stone)] hover:text-[var(--ink)]">
                <X size={16} />
              </button>
            </div>

            <div className="px-5 py-4 space-y-3">
              <FormRow label="Color *">
                <input
                  value={editCwForm.color}
                  onChange={e => setEditCwForm(f => ({ ...f, color: e.target.value }))}
                  placeholder="e.g. Volt / Black"
                  className="admin-input"
                  autoFocus
                />
              </FormRow>
              <FormRow label="Image URL">
                <input
                  value={editCwForm.image_url}
                  onChange={e => setEditCwForm(f => ({ ...f, image_url: e.target.value }))}
                  placeholder="https://..."
                  className="admin-input"
                />
              </FormRow>
              {editCwForm.image_url && (
                <div className="relative h-32 w-full bg-[var(--bg-subtle)] rounded-sm overflow-hidden">
                  <Image src={editCwForm.image_url} alt="preview" fill className="object-contain p-2" />
                </div>
              )}
            </div>

            {editCwError && (
              <p className="mx-5 mb-0 text-[0.65rem] text-[var(--danger)] border border-red-200 bg-red-50 px-3 py-2">
                {editCwError}
              </p>
            )}
            <div className="border-t border-[var(--border)] px-5 py-4 flex gap-2">
              <button
                onClick={updateColorway}
                disabled={editCwSaving || !editCwForm.color.trim()}
                className="btn-primary flex-1 py-2.5 text-xs disabled:opacity-40"
              >
                <Save size={13} />
                {editCwSaving ? 'Saving...' : 'Save Changes'}
              </button>
              <button onClick={() => setEditColorway(null)} className="btn-secondary flex-1 py-2.5 text-xs">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit / Add Modal */}
      {(isAdding || editTarget) && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-sm shadow-xl">
            <div className="sticky top-0 bg-white border-b border-[var(--border)] px-5 py-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold">{isAdding ? 'Add Community Shoe' : 'Edit Community Shoe'}</h2>
              <button onClick={closeModal} className="text-[var(--stone)] hover:text-[var(--ink)]">
                <X size={16} />
              </button>
            </div>

            <div className="px-5 py-4 space-y-3">
              <FormRow label="Brand *">
                <input
                  value={form.brand}
                  onChange={e => setForm(f => ({ ...f, brand: e.target.value }))}
                  placeholder="e.g. Nike"
                  className="admin-input"
                />
              </FormRow>
              <FormRow label="Model *">
                <input
                  value={form.model}
                  onChange={e => setForm(f => ({ ...f, model: e.target.value }))}
                  placeholder="e.g. Zoom Fly 6"
                  className="admin-input"
                />
              </FormRow>
              <FormRow label="Image URL">
                <input
                  value={form.image_url}
                  onChange={e => setForm(f => ({ ...f, image_url: e.target.value }))}
                  placeholder="https://..."
                  className="admin-input"
                />
              </FormRow>
              {form.image_url && (
                <div className="relative h-32 w-full bg-[var(--bg-subtle)] rounded-sm overflow-hidden">
                  <Image src={form.image_url} alt="preview" fill className="object-contain p-2" />
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <FormRow label="Weight">
                  <input
                    value={form.weight}
                    onChange={e => setForm(f => ({ ...f, weight: e.target.value }))}
                    placeholder="230g"
                    className="admin-input"
                  />
                </FormRow>
                <FormRow label="Drop">
                  <input
                    value={form.drop}
                    onChange={e => setForm(f => ({ ...f, drop: e.target.value }))}
                    placeholder="8mm"
                    className="admin-input"
                  />
                </FormRow>
                <FormRow label="Stack">
                  <input
                    value={form.stack_height}
                    onChange={e => setForm(f => ({ ...f, stack_height: e.target.value }))}
                    placeholder="38/30mm"
                    className="admin-input"
                  />
                </FormRow>
              </div>
              <FormRow label="Cushioning">
                <input
                  value={form.cushioning}
                  onChange={e => setForm(f => ({ ...f, cushioning: e.target.value }))}
                  placeholder="e.g. ZoomX, ReactX"
                  className="admin-input"
                />
              </FormRow>
              <FormRow label="Description">
                <textarea
                  value={form.description}
                  onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                  placeholder="Brief description..."
                  rows={3}
                  className="admin-input resize-none"
                />
              </FormRow>
            </div>

            <div className="sticky bottom-0 bg-white border-t border-[var(--border)] px-5 py-4 flex gap-2">
              <button
                onClick={saveShoe}
                disabled={saving || !form.brand.trim() || !form.model.trim()}
                className="btn-primary flex-1 py-2.5 text-xs disabled:opacity-40"
              >
                <Save size={13} />
                {saving ? 'Saving...' : 'Save'}
              </button>
              <button onClick={closeModal} className="btn-secondary flex-1 py-2.5 text-xs">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Tab Components ────────────────────────────────────────────────────────────

function ShoesTab({
  shoes, onAdd, onEdit, onDelete, deleteConfirm, onConfirmDelete, onCancelDelete, fmtDate
}: {
  shoes: CommunityShoe[]
  onAdd: () => void
  onEdit: (s: CommunityShoe) => void
  onDelete: (id: string) => void
  deleteConfirm: string | null
  onConfirmDelete: (id: string) => void
  onCancelDelete: () => void
  fmtDate: (s: string | null) => string
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-[var(--stone)]">{shoes.length}개의 신발이 등록되어 있습니다.</p>
        <button onClick={onAdd} className="btn-primary py-2 px-3.5 text-[0.65rem]">
          <Plus size={13} />
          Add Shoe
        </button>
      </div>

      <div className="space-y-2">
        {shoes.map(shoe => (
          <div key={shoe.id} className="luxury-card p-4">
            <div className="flex items-start gap-3">
              {/* Thumbnail */}
              <div className="relative w-16 h-16 shrink-0 bg-[var(--bg-subtle)] rounded-sm overflow-hidden">
                {shoe.image_url ? (
                  <Image src={shoe.image_url} alt={shoe.model} fill className="object-contain p-1" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xl opacity-20">👟</div>
                )}
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <p className="text-[0.6rem] tracking-widest text-[var(--stone)] uppercase">{shoe.brand}</p>
                <p className="text-sm font-semibold text-[var(--ink)] truncate">{shoe.model}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1">
                  {shoe.weight && <span className="text-[0.6rem] text-[var(--stone)]">⚖ {shoe.weight}</span>}
                  {shoe.drop && <span className="text-[0.6rem] text-[var(--stone)]">↕ {shoe.drop}</span>}
                  {shoe.stack_height && <span className="text-[0.6rem] text-[var(--stone)]">📐 {shoe.stack_height}</span>}
                  {shoe.cushioning && <span className="text-[0.6rem] text-[var(--stone)]">🦶 {shoe.cushioning}</span>}
                </div>
                <p className="text-[0.58rem] text-[var(--stone-light)] mt-1">
                  Usage: {shoe.usage_count ?? 0} · Added {fmtDate(shoe.created_at)}
                </p>
              </div>

              {/* Actions */}
              <div className="flex flex-col gap-1.5 shrink-0">
                <button
                  onClick={() => onEdit(shoe)}
                  className="flex items-center gap-1 text-[0.6rem] px-2.5 py-1.5 border border-[var(--border)] rounded-sm text-[var(--stone)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] transition-all"
                >
                  <Edit2 size={11} /> Edit
                </button>
                {deleteConfirm === `shoe:${shoe.id}` ? (
                  <div className="flex gap-1">
                    <button
                      onClick={() => onConfirmDelete(shoe.id)}
                      className="text-[0.6rem] px-2 py-1.5 bg-red-600 text-white rounded-sm"
                    >
                      확인
                    </button>
                    <button
                      onClick={onCancelDelete}
                      className="text-[0.6rem] px-2 py-1.5 border border-[var(--border)] rounded-sm"
                    >
                      취소
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => onDelete(shoe.id)}
                    className="flex items-center gap-1 text-[0.6rem] px-2.5 py-1.5 border border-[var(--border)] rounded-sm text-[var(--stone)] hover:text-red-600 hover:border-red-300 transition-all"
                  >
                    <Trash2 size={11} /> Delete
                  </button>
                )}
              </div>
            </div>

            {shoe.description && (
              <p className="mt-2 pt-2 border-t border-[var(--border)] text-[0.65rem] text-[var(--stone)] line-clamp-2">
                {shoe.description}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function ColorwaysTab({
  colorways, shoes, onAdd, onEdit, onDelete, deleteConfirm, onConfirmDelete, onCancelDelete, fmtDate
}: {
  colorways: Colorway[]
  shoes: CommunityShoe[]
  onAdd: (brand?: string, model?: string) => void
  onEdit: (cw: Colorway) => void
  onDelete: (id: string) => void
  deleteConfirm: string | null
  onConfirmDelete: (id: string) => void
  onCancelDelete: () => void
  fmtDate: (s: string | null) => string
}) {
  // Group colorways by brand+model for display
  const grouped = shoes.map(s => ({
    shoe: s,
    items: colorways.filter(c =>
      c.brand.toLowerCase() === s.brand.toLowerCase() &&
      c.model.toLowerCase() === s.model.toLowerCase()
    ),
  }))
  // Also show orphan colorways (not matching any community shoe)
  const orphans = colorways.filter(c =>
    !shoes.some(s =>
      s.brand.toLowerCase() === c.brand.toLowerCase() &&
      s.model.toLowerCase() === c.model.toLowerCase()
    )
  )

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-xs text-[var(--stone)]">{colorways.length}개의 컬러웨이 · {shoes.length}개 신발</p>
        <button onClick={() => onAdd()} className="btn-primary py-2 px-3.5 text-[0.65rem]">
          <Plus size={13} />
          Add Colorway
        </button>
      </div>

      {/* Per-shoe sections */}
      {grouped.map(({ shoe, items }) => (
        <div key={shoe.id} className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <p className="text-[0.6rem] font-semibold tracking-wide text-[var(--ink)] uppercase">
                {shoe.brand} {shoe.model}
              </p>
              <span className="text-[0.55rem] text-[var(--stone-light)]">{items.length}개</span>
            </div>
            <button
              onClick={() => onAdd(shoe.brand, shoe.model)}
              className="flex items-center gap-1 text-[0.6rem] px-2 py-1 border border-[var(--border)] rounded-sm text-[var(--stone)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] transition-all"
            >
              <Plus size={10} /> Add Color
            </button>
          </div>

          {items.length === 0 ? (
            <p className="text-[0.65rem] text-[var(--stone-light)] pl-1">등록된 컬러웨이 없음</p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
              {items.map(cw => (
                <ColorwayCard
                  key={cw.id}
                  cw={cw}
                  deleteConfirm={deleteConfirm}
                  onEdit={onEdit}
                  onDelete={onDelete}
                  onConfirmDelete={onConfirmDelete}
                  onCancelDelete={onCancelDelete}
                  fmtDate={fmtDate}
                />
              ))}
            </div>
          )}
        </div>
      ))}

      {/* Orphan colorways */}
      {orphans.length > 0 && (
        <div className="space-y-2">
          <p className="text-[0.6rem] font-semibold tracking-wide text-[var(--stone)] uppercase">기타 (미분류)</p>
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
            {orphans.map(cw => (
              <ColorwayCard
                key={cw.id}
                cw={cw}
                deleteConfirm={deleteConfirm}
                onEdit={onEdit}
                onDelete={onDelete}
                onConfirmDelete={onConfirmDelete}
                onCancelDelete={onCancelDelete}
                fmtDate={fmtDate}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function ColorwayCard({
  cw, deleteConfirm, onEdit, onDelete, onConfirmDelete, onCancelDelete, fmtDate
}: {
  cw: Colorway
  deleteConfirm: string | null
  onEdit: (cw: Colorway) => void
  onDelete: (id: string) => void
  onConfirmDelete: (id: string) => void
  onCancelDelete: () => void
  fmtDate: (s: string | null) => string
}) {
  return (
    <div className="luxury-card p-2 space-y-1.5">
      <div className="relative h-16 bg-[var(--bg-subtle)] rounded-sm overflow-hidden">
        {cw.image_url ? (
          <Image src={cw.image_url} alt={cw.color} fill className="object-contain p-1" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-lg opacity-20">👟</div>
        )}
      </div>
      <div>
        <p className="text-[0.6rem] font-medium truncate">{cw.color}</p>
        <p className="text-[0.55rem] text-[var(--stone-light)]">{fmtDate(cw.created_at)}</p>
      </div>
      {deleteConfirm === `colorway:${cw.id}` ? (
        <div className="flex gap-1">
          <button onClick={() => onConfirmDelete(cw.id)} className="flex-1 text-[0.55rem] py-1 bg-red-600 text-white rounded-sm">확인</button>
          <button onClick={onCancelDelete} className="flex-1 text-[0.55rem] py-1 border border-[var(--border)] rounded-sm">취소</button>
        </div>
      ) : (
        <div className="flex gap-1">
          <button
            onClick={() => onEdit(cw)}
            className="flex-1 flex items-center justify-center gap-0.5 text-[0.55rem] py-1 border border-[var(--border)] rounded-sm text-[var(--stone)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] transition-all"
          >
            <Edit2 size={9} /> Edit
          </button>
          <button
            onClick={() => onDelete(cw.id)}
            className="flex-1 flex items-center justify-center gap-0.5 text-[0.55rem] py-1 border border-[var(--border)] rounded-sm text-[var(--stone)] hover:text-red-600 hover:border-red-300 transition-all"
          >
            <Trash2 size={9} /> Del
          </button>
        </div>
      )}
    </div>
  )
}

function RatingsTab({
  ratings, onDelete, deleteConfirm, onConfirmDelete, onCancelDelete, fmtDate
}: {
  ratings: Rating[]
  onDelete: (ref: string, uid: string) => void
  deleteConfirm: string | null
  onConfirmDelete: (ref: string, uid: string) => void
  onCancelDelete: () => void
  fmtDate: (s: string | null) => string
}) {
  return (
    <div className="space-y-4">
      <p className="text-xs text-[var(--stone)]">{ratings.length}개의 평가가 등록되어 있습니다.</p>
      <div className="space-y-2">
        {ratings.map(r => {
          const key = `rating:${r.shoe_ref}::${r.user_id}`
          return (
            <div key={key} className="luxury-card p-4 flex items-start gap-3">
              <div className="flex-1 min-w-0 space-y-1">
                <p className="text-[0.6rem] font-mono text-[var(--stone)] truncate">{r.shoe_ref}</p>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium">{r.display_name}</span>
                  {r.rating != null && (
                    <span className="flex items-center gap-0.5 text-[0.65rem] text-amber-500">
                      <Star size={10} fill="currentColor" />
                      {Number(r.rating).toFixed(1)}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(r.categories ?? []).map(c => (
                    <span key={c} className="text-[0.55rem] bg-[var(--bg-subtle)] px-1.5 py-0.5 rounded-sm">{c}</span>
                  ))}
                  {r.toe_box && <span className="text-[0.55rem] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded-sm">toe:{r.toe_box}</span>}
                  {r.midsole_feel && <span className="text-[0.55rem] bg-green-50 text-green-700 px-1.5 py-0.5 rounded-sm">mid:{r.midsole_feel}</span>}
                  {r.outsole_grip && <span className="text-[0.55rem] bg-orange-50 text-orange-700 px-1.5 py-0.5 rounded-sm">grip:{r.outsole_grip}</span>}
                </div>
                <p className="text-[0.55rem] text-[var(--stone-light)]">{fmtDate(r.created_at)}</p>
              </div>
              <div className="shrink-0">
                {deleteConfirm === key ? (
                  <div className="flex flex-col gap-1">
                    <button onClick={() => onConfirmDelete(r.shoe_ref, r.user_id)} className="text-[0.6rem] px-2.5 py-1.5 bg-red-600 text-white rounded-sm">확인</button>
                    <button onClick={onCancelDelete} className="text-[0.6rem] px-2.5 py-1.5 border border-[var(--border)] rounded-sm">취소</button>
                  </div>
                ) : (
                  <button
                    onClick={() => onDelete(r.shoe_ref, r.user_id)}
                    className="flex items-center gap-1 text-[0.6rem] px-2.5 py-1.5 border border-[var(--border)] rounded-sm text-[var(--stone)] hover:text-red-600 hover:border-red-300 transition-all"
                  >
                    <Trash2 size={11} /> Delete
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function CommentsTab({
  comments, onDelete, deleteConfirm, onConfirmDelete, onCancelDelete, fmtDate
}: {
  comments: Comment[]
  onDelete: (id: string) => void
  deleteConfirm: string | null
  onConfirmDelete: (id: string) => void
  onCancelDelete: () => void
  fmtDate: (s: string | null) => string
}) {
  return (
    <div className="space-y-4">
      <p className="text-xs text-[var(--stone)]">{comments.length}개의 댓글이 등록되어 있습니다.</p>
      <div className="space-y-2">
        {comments.map(c => (
          <div key={c.id} className="luxury-card p-4 flex items-start gap-3">
            <div className="flex-1 min-w-0 space-y-1">
              <p className="text-[0.6rem] font-mono text-[var(--stone)] truncate">{c.shoe_ref}</p>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium">{c.display_name}</span>
                <span className="text-[0.55rem] text-[var(--stone-light)]">{fmtDate(c.created_at)}</span>
              </div>
              <p className="text-[0.7rem] text-[var(--ink)] leading-relaxed">{c.content}</p>
            </div>
            <div className="shrink-0">
              {deleteConfirm === `comment:${c.id}` ? (
                <div className="flex flex-col gap-1">
                  <button onClick={() => onConfirmDelete(c.id)} className="text-[0.6rem] px-2.5 py-1.5 bg-red-600 text-white rounded-sm">확인</button>
                  <button onClick={onCancelDelete} className="text-[0.6rem] px-2.5 py-1.5 border border-[var(--border)] rounded-sm">취소</button>
                </div>
              ) : (
                <button
                  onClick={() => onDelete(c.id)}
                  className="flex items-center gap-1 text-[0.6rem] px-2.5 py-1.5 border border-[var(--border)] rounded-sm text-[var(--stone)] hover:text-red-600 hover:border-red-300 transition-all"
                >
                  <Trash2 size={11} /> Delete
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Shared ────────────────────────────────────────────────────────────────────

function FormRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label className="text-[0.6rem] font-medium tracking-wide text-[var(--stone)] uppercase">{label}</label>
      {children}
    </div>
  )
}
