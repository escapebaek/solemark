import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import AdminDashboard from './AdminDashboard'

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS ?? 'escapebaek@gmail.com,gptbaboya@gmail.com')
  .split(',').map(e => e.trim()).filter(Boolean)

export default async function AdminPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user || !ADMIN_EMAILS.includes(user.email ?? '')) {
    redirect('/')
  }

  return <AdminDashboard />
}
