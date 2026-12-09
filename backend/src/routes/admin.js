const express = require('express')
const router = express.Router()
const supabase = require('../lib/supabase')
const { authenticate, requireRole } = require('../middleware/auth')
const { sendCycleAnnouncementEmail , sendBulkEmail } = require('../lib/email')

const ADMIN = ['super_admin','ec_admin']
const ADMIN_AND_NC_CHAIR = ['super_admin','ec_admin','nc_chair']
// CU Secretary has broad access (almost same as Chairperson) except nominations and role management
const ADMIN_AND_SECRETARY = ['super_admin','ec_admin','cu_secretary']
const CYCLE_STATUSES = ['setup','prayer_period','nominations_open','vetting','nominees_published','objection_period','pre_agm','commissioned']

// GET /api/admin/dashboard
router.get('/dashboard', authenticate, requireRole(...ADMIN_AND_SECRETARY), async (req, res) => {
  try {
    const [totalRes, activeRes, pendingRes, ministryRes, cycleRes, logsRes] = await Promise.all([
      supabase.from('users').select('*', { count: 'exact', head: true }),
      supabase.from('users').select('*', { count: 'exact', head: true }).eq('enrollment_status','active'),
      supabase.from('users').select('*', { count: 'exact', head: true }).eq('enrollment_status','pending'),
      supabase.from('ministries').select('*', { count: 'exact', head: true }).eq('is_active',true),
      supabase.from('nomination_cycles').select('*').not('status','in','("draft","commissioned","cancelled")').order('created_at',{ascending:false}).limit(1).single(),
      supabase.from('audit_logs').select('*, actor:actor_id(name)').order('created_at',{ascending:false}).limit(10),
    ])
    const { data: ec } = await supabase.from('appointments').select('*, user:user_id(name,photo_url), position:position_id(title)').eq('is_current',true)
    res.json({
      stats: { total_members: totalRes.count||0, active_members: activeRes.count||0, pending_members: pendingRes.count||0, ministry_count: ministryRes.count||0 },
      activeCycle: cycleRes.data||null, currentEC: ec||[], recentLogs: logsRes.data||[],
    })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// POST /api/admin/cycles/:id/advance-status — NC Chair can advance from vetting stages
router.post('/cycles/:id/advance-status', authenticate, requireRole(...ADMIN_AND_NC_CHAIR), async (req, res) => {
  try {
    const { data: cycle } = await supabase.from('nomination_cycles').select('*').eq('id', req.params.id).single()
    if (!cycle) return res.status(404).json({ error: 'Cycle not found' })
    const currentIdx = CYCLE_STATUSES.indexOf(cycle.status)
    if (currentIdx === -1 || currentIdx >= CYCLE_STATUSES.length - 1) {
      return res.status(400).json({ error: 'Cannot advance from current status' })
    }
    const nextStatus = CYCLE_STATUSES[currentIdx + 1]
    const { data, error } = await supabase.from('nomination_cycles')
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq('id', req.params.id).select().single()
    if (error) throw error
    res.json({ cycle: data, message: `Cycle advanced to: ${nextStatus.replace(/_/g,' ')}` })

    // Fire and forget — bulk email members on key status changes
    const emailStatuses = ['nominations_open', 'nominees_published', 'objection_period']
    if (emailStatuses.includes(nextStatus)) {
      try {
        const { data: notifSetting } = await supabase.from('system_settings')
          .select('value').eq('key', `notify_${nextStatus}`).single()
        if (!notifSetting || notifSetting.value === 'true') {
          const { data: members } = await supabase.from('users')
            .select('email').eq('enrollment_status', 'active').eq('is_active', true)
          if (members && members.length > 0) {
            const emails = members.map(m => m.email).filter(Boolean)
            sendCycleAnnouncementEmail({
              recipientEmails: emails,
              cycleTitle: data.title,
              spiritualYear: data.spiritual_year,
              status: nextStatus,
              closeDate: nextStatus === 'nominations_open' ? data.nomination_close_date
                       : nextStatus === 'objection_period' ? data.objection_deadline : null,
            }).catch(e => console.error('[CYCLE EMAIL ERROR]', e.message))
          }
        }
      } catch (e) { console.error('[CYCLE EMAIL SETUP ERROR]', e.message) }
    }
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// POST /api/admin/cycles/:id/set-status — NC Chair can set vetting-related statuses directly
router.post('/cycles/:id/set-status', authenticate, requireRole(...ADMIN_AND_NC_CHAIR), async (req, res) => {
  try {
    const { status } = req.body
    if (!CYCLE_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' })

    // NC Chair can only set vetting-related statuses
    if (req.user.role === 'nc_chair') {
      const allowedStatuses = ['vetting', 'nominees_published', 'objection_period', 'pre_agm']
      if (!allowedStatuses.includes(status)) {
        return res.status(403).json({ error: 'NC Chair can only set vetting-related statuses' })
      }
    }

    const { data, error } = await supabase.from('nomination_cycles')
      .update({ status, updated_at: new Date().toISOString() }).eq('id', req.params.id).select().single()
    if (error) throw error
    res.json({ cycle: data, message: `Status set to: ${status.replace(/_/g,' ')}` })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// GET /api/admin/nc-audit-log — NC-specific audit log with filtering
router.get('/nc-audit-log', authenticate, requireRole('super_admin', 'ec_admin'), async (req, res) => {
  try {
    const { from, to, actor_id, page = 1, limit = 50 } = req.query
    let query = supabase.from('audit_logs')
      .select('*, actor:actor_id(id,name,email,role)', { count: 'exact' })
      .in('action', ['nc.data_reset', 'nc.cycle_deleted', 'nc.data_deleted', 'nc.nominees_published', 'nc.dissolved'])
      .order('created_at', { ascending: false })
    if (from) query = query.gte('created_at', from)
    if (to) query = query.lte('created_at', to + 'T23:59:59')
    if (actor_id) query = query.eq('actor_id', actor_id)
    const offset = (parseInt(page) - 1) * parseInt(limit)
    query = query.range(offset, offset + parseInt(limit) - 1)
    const { data, error, count } = await query
    if (error) throw error
    res.json({ logs: data || [], total: count || 0 })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// GET /api/admin/audit-log
router.get('/audit-log', authenticate, requireRole(...ADMIN_AND_SECRETARY), async (req, res) => {
  try {
    const { from, to, page=1, limit=50 } = req.query
    let query = supabase.from('audit_logs').select('*, actor:actor_id(name)', { count: 'exact' }).order('created_at',{ascending:false})
    if (from) query = query.gte('created_at', from)
    if (to) query = query.lte('created_at', to+'T23:59:59')
    const offset = (parseInt(page)-1)*parseInt(limit)
    query = query.range(offset, offset+parseInt(limit)-1)
    const { data, error, count } = await query
    if (error) throw error
    res.json({ logs: data||[], total: count||0 })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// GET /api/admin/cycles/:id/stats — get data counts for a cycle (resilient — never fails)
router.get('/cycles/:id/stats', authenticate, requireRole('super_admin', 'ec_admin', 'nc_chair'), async (req, res) => {
  const cycleId = req.params.id
  const safeCount = async (table, field = 'cycle_id') => {
    try {
      const { count } = await supabase.from(table).select('*', { count: 'exact', head: true }).eq(field, cycleId)
      return count || 0
    } catch { return 0 }
  }
  try {
    const [nc_members, recommendations, vetting_decisions, nominees, objections, suggestions, by_nominations] = await Promise.all([
      safeCount('nc_members'),
      safeCount('recommendations'),
      safeCount('vetting_decisions'),
      safeCount('nominees'),
      safeCount('objections'),
      safeCount('free_text_suggestions'),
      safeCount('by_nominations'),
    ])
    res.json({ stats: { nc_members, recommendations, vetting_decisions, nominees, objections, suggestions, by_nominations } })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// GET /api/admin/cycles — NC Chair & Secretary can read cycles
router.get('/cycles', authenticate, requireRole(...ADMIN_AND_SECRETARY, 'nc_chair', 'nc_secretary'), async (req, res) => {
  try {
    const { data, error } = await supabase.from('nomination_cycles').select('*').order('created_at',{ascending:false})
    if (error) throw error
    res.json({ cycles: data||[] })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// POST /api/admin/cycles — NC Chair can create cycles
router.post('/cycles', authenticate, requireRole(...ADMIN_AND_NC_CHAIR), async (req, res) => {
  try {
    const { data, error } = await supabase.from('nomination_cycles')
      .insert({ ...req.body, created_by: req.user.id, status: 'setup' }).select().single()
    if (error) throw error
    res.status(201).json({ cycle: data })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// PUT /api/admin/cycles/:id — NC Chair can configure cycles
router.put('/cycles/:id', authenticate, requireRole(...ADMIN_AND_NC_CHAIR), async (req, res) => {
  try {
    const { data, error } = await supabase.from('nomination_cycles')
      .update({ ...req.body, updated_at: new Date().toISOString() }).eq('id', req.params.id).select().single()
    if (error) throw error
    res.json({ cycle: data })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// POST /api/admin/cycles/:id/nc — NC Chair can appoint NC members
router.post('/cycles/:id/nc', authenticate, requireRole(...ADMIN_AND_NC_CHAIR), async (req, res) => {
  try {
    const { user_id, nc_role } = req.body
    const cycleId = req.params.id
    const { data: existing } = await supabase.from('nc_members').select('id').eq('cycle_id', cycleId).eq('user_id', user_id).single()
    let data, error
    if (existing) {
      const result = await supabase.from('nc_members')
        .update({ nc_role: nc_role||'member', appointed_by: req.user.id, appointed_at: new Date().toISOString() })
        .eq('id', existing.id).select().single()
      data = result.data; error = result.error
    } else {
      const result = await supabase.from('nc_members')
        .insert({ cycle_id: cycleId, user_id, nc_role: nc_role||'member', appointed_by: req.user.id, appointed_at: new Date().toISOString(), is_active: true })
        .select().single()
      data = result.data; error = result.error
    }
    if (error) throw error
    await supabase.from('users').update({ role: nc_role === 'chairperson' ? 'nc_chair' : nc_role === 'secretary' ? 'nc_secretary' : 'nc_member' }).eq('id', user_id)
    res.json({ nc_member: data, message: 'NC member appointed' })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// GET /api/admin/cycles/:id/nc — NC Chair can view NC members
router.get('/cycles/:id/nc', authenticate, requireRole(...ADMIN_AND_NC_CHAIR), async (req, res) => {
  try {
    const { data } = await supabase.from('nc_members')
      .select('*, user:user_id(id,name,photo_url,email,student_id,mutcu_number)')
      .eq('cycle_id', req.params.id).eq('is_active', true)
    res.json({ nc_members: data||[] })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// DELETE /api/admin/cycles/:cycleId/nc/:ncId — NC Chair can remove NC members
router.delete('/cycles/:cycleId/nc/:ncId', authenticate, requireRole(...ADMIN_AND_NC_CHAIR), async (req, res) => {
  try {
    await supabase.from('nc_members').delete().eq('id', req.params.ncId)
    res.json({ message: 'NC member removed' })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// POST /api/admin/cycles/:id/commission
router.post('/cycles/:id/commission', authenticate, requireRole(...ADMIN), async (req, res) => {
  try {
    const cycleId = req.params.id
    const { data: cycle } = await supabase.from('nomination_cycles').select('spiritual_year').eq('id', cycleId).single()
    const { data: nominees } = await supabase.from('nominees').select('*').eq('cycle_id', cycleId).eq('status','active')
    await supabase.from('appointments').update({ is_current: false }).neq('cycle_id', cycleId)
    for (const nominee of nominees||[]) {
      const { count } = await supabase.from('appointments').select('*',{count:'exact',head:true}).eq('position_id',nominee.position_id).eq('user_id',nominee.candidate_id)
      await supabase.from('appointments').insert({
        cycle_id: cycleId, position_id: nominee.position_id, user_id: nominee.candidate_id,
        term_number: (count||0)+1, spiritual_year: cycle?.spiritual_year,
        commissioned_at: new Date().toISOString(), is_current: true,
      })
    }
    await supabase.from('nomination_cycles').update({ status: 'commissioned' }).eq('id', cycleId)
    res.json({ message: 'New EC commissioned successfully' })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// GET /api/admin/roles/members — complete member directory for role assignment
// Fetches in batches because Supabase applies a server-side row cap (commonly 1,000 rows).
router.get('/roles/members', authenticate, requireRole('super_admin', 'ec_admin'), async (req, res) => {
  try {
    const batchSize = 1000
    let from = 0
    let members = []

    while (true) {
      const { data, error } = await supabase.from('users')
        .select('id,name,email,student_id,mutcu_number,photo_url,role,secondary_role,enrollment_status,is_active')
        .is('deleted_at', null)
        .order('name', { ascending: true })
        .range(from, from + batchSize - 1)

      if (error) throw error
      const batch = data || []
      members = members.concat(batch)
      if (batch.length < batchSize) break
      from += batchSize
    }

    res.json({ members, total: members.length })
  } catch (err) {
    console.error('[ROLE MEMBER DIRECTORY ERROR]', err.message)
    res.status(500).json({ error: 'Failed to load the member directory' })
  }
})

// GET /api/admin/roles
router.get('/roles', authenticate, requireRole('super_admin', 'ec_admin'), async (req, res) => {
  try {
    const { data } = await supabase.from('users').select('id,name,email,role,secondary_role,enrollment_status,photo_url,mutcu_number').neq('role','full_member').order('name')
    res.json({ users: data||[] })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// PUT /api/admin/roles/:userId
router.put('/roles/:userId', authenticate, requireRole('super_admin', 'ec_admin'), async (req, res) => {
  try {
    const { role } = req.body
    const validRoles = ['super_admin','ec_admin','cu_secretary','vice_secretary','cu_treasurer','1st_vp','2nd_vp','prayer_coordinator','music_coordinator','missions_coordinator','bible_study_coordinator','discipleship_coordinator','tech_media_coordinator','creative_arts_coordinator','ministry_secretary','music_secretary','creative_arts_secretary','technical_media_secretary','hospitality_secretary','prayer_secretary','missions_secretary','bible_study_secretary','discipleship_secretary','welfare_secretary','nc_member','nc_chair','nc_secretary','full_member','special_member','associate_member','interim_chair','interim_secretary','interim_treasurer','interim_prayer_coordinator','interim_music_coordinator','interim_missions_coordinator','interim_bible_study_coordinator','interim_tech_media_coordinator','interim_creative_arts_coordinator']
    if (!validRoles.includes(role)) return res.status(400).json({ error: 'Invalid role' })
   

    // Get old role for audit log
    const { data: oldUser } = await supabase.from('users').select('id,name,email,role').eq('id', req.params.userId).single()
    const oldRole = oldUser?.role || 'unknown'

    const { data, error } = await supabase.from('users').update({ role }).eq('id', req.params.userId).select('id,name,email,role,secondary_role,photo_url,mutcu_number').single()
    if (error) throw error

    // Audit log — role change
    supabase.from('audit_logs').insert({
      actor_id: req.user.id,
      action: 'role.changed',
      entity_type: 'user',
      entity_id: req.params.userId,
      description: `Role changed for ${data.name} (${data.email}): ${oldRole} → ${role} | Changed by: ${req.user.name}`,
    }).then(() => {}).catch(() => {})

    res.json({ user: data, message: `Role updated to ${role}`, old_role: oldRole })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// GET /api/admin/role-audit-log — role change audit log
router.get('/role-audit-log', authenticate, requireRole('super_admin', 'ec_admin'), async (req, res) => {
  try {
    const { from, to, page = 1, limit = 50 } = req.query
    let query = supabase.from('audit_logs')
      .select('*, actor:actor_id(id,name,email,role)', { count: 'exact' })
      .eq('action', 'role.changed')
      .order('created_at', { ascending: false })
    if (from) query = query.gte('created_at', from)
    if (to) query = query.lte('created_at', to + 'T23:59:59')
    const offset = (parseInt(page) - 1) * parseInt(limit)
    query = query.range(offset, offset + parseInt(limit) - 1)
    const { data, error, count } = await query
    if (error) throw error
    res.json({ logs: data || [], total: count || 0 })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// GET /api/admin/finalists
router.get('/finalists', authenticate, requireRole(...ADMIN_AND_SECRETARY), async (req, res) => {
  try {
    const { data } = await supabase.from('users')
      .select('id,name,email,student_id,mutcu_number,year_of_study,photo_url,gender')
      .eq('enrollment_status','active').or('is_finalist.eq.true,year_of_study.gte.4').order('name')
    res.json({ finalists: data||[] })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// POST /api/admin/members/bulk-approve
router.post('/members/bulk-approve', authenticate, requireRole('super_admin','ec_admin','cu_secretary'), async (req, res) => {
  try {
    const { member_ids } = req.body
    if (!member_ids || !Array.isArray(member_ids)) return res.status(400).json({ error: 'member_ids array required' })
    const year = parseInt(process.env.MUTCU_FOUNDING_YEAR || new Date().getFullYear())
    let approved = 0
    for (const id of member_ids) {
      const { data: member } = await supabase.from('users').select('mutcu_number').eq('id', id).single()
      let mutcuNumber = member?.mutcu_number
      if (!mutcuNumber) {
        const { data: mData } = await supabase.from('users').select('membership_type').eq('id', id).single()
        const isAssoc = mData?.membership_type === 'associate'
        const pfx = isAssoc ? `MUTCU-A-${year}-` : `MUTCU-${year}-`
        const { data: lastUser } = await supabase.from('users').select('mutcu_number').like('mutcu_number', `${pfx}%`).order('mutcu_number', { ascending: false }).limit(1)
        const lParts = lastUser && lastUser.length > 0 ? lastUser[0].mutcu_number.split('-') : []
        let seq = lParts.length > 0 ? parseInt(lParts[lParts.length - 1]) + 1 : 2
        mutcuNumber = `${pfx}${String(seq).padStart(4,'0')}`
      }
      await supabase.from('users').update({
        enrollment_status: 'active', mutcu_number: mutcuNumber,
        approved_by: req.user.id, approved_at: new Date().toISOString(),
        is_active: true, email_verified: true,
      }).eq('id', id)
      approved++
    }
    res.json({ message: `${approved} members approved successfully`, count: approved })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// GET /api/admin/export/members
router.get('/export/members', authenticate, requireRole('super_admin','ec_admin','cu_secretary'), async (req, res) => {
  try {
    const { data } = await supabase.from('users')
      .select('name,email,mutcu_number,student_id,gender,year_of_study,membership_type,primary_ministry,enrollment_status,created_at')
      .order('name')
    const headers = ['Name','Email','MUTCU Number','Student ID','Gender','Year','Membership Type','Ministry','Status','Registered']
    const rows = (data||[]).map(m => [
      m.name, m.email, m.mutcu_number||'', m.student_id||'', m.gender||'',
      m.year_of_study||'', m.membership_type, m.primary_ministry||'General',
      m.enrollment_status, m.created_at?.split('T')[0]||'',
    ])
    const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n')
    res.setHeader('Content-Type', 'text/csv')
    res.setHeader('Content-Disposition', 'attachment; filename="mutcu-members.csv"')
    res.send(csv)
  } catch (err) { res.status(500).json({ error: err.message }) }
})


router.get('/settings', authenticate, requireRole(...ADMIN_AND_SECRETARY), async (req, res) => {
  res.json({
    settings: {
      app_name: process.env.APP_NAME || 'MUTCU DMS',
      founding_year: process.env.MUTCU_FOUNDING_YEAR || '2026',
      frontend_url: process.env.FRONTEND_URL || 'https://mutcu-portal.vercel.app',
      reply_email: process.env.MAIL_REPLY_TO || 'admin@mutcu.org',
    }
  })
})

// POST /api/admin/bulk-email — send branded email to selected members (BCC for privacy)
router.post('/bulk-email', authenticate, requireRole('super_admin', 'ec_admin', 'cu_secretary', 'vice_secretary'), async (req, res) => {
  try {
    const { subject, body, recipient_ids } = req.body
    if (!subject?.trim()) return res.status(400).json({ error: 'Subject is required' })
    if (!body?.trim()) return res.status(400).json({ error: 'Message body is required' })
    if (!recipient_ids || recipient_ids.length === 0) return res.status(400).json({ error: 'No recipients selected' })

    // Fetch emails for selected member IDs
    const { data: members, error } = await supabase
      .from('users')
      .select('id, name, email')
      .in('id', recipient_ids)
      .eq('is_active', true)
      .not('email', 'is', null)

    if (error) throw error
    if (!members || members.length === 0) return res.status(400).json({ error: 'No valid recipients found' })

    const recipientEmails = members.map(m => m.email).filter(Boolean)

    // Send immediately — respond after sending
    const result = await sendBulkEmail({
      recipientEmails,
      subject: subject.trim(),
      body: body.trim(),
      senderName: req.user.name,
    })

    // Audit log
    supabase.from('audit_logs').insert({
      actor_id: req.user.id,
      action: 'email.bulk_sent',
      entity_type: 'system',
      entity_id: req.user.id,
      description: `Bulk email sent by ${req.user.name}: "${subject}" to ${result.sent} members (${result.failed} failed)`,
    }).then(() => {}).catch(() => {})

    res.json({
      message: `Email sent to ${result.sent} members`,
      sent: result.sent,
      failed: result.failed,
      total_recipients: recipientEmails.length,
    })
  } catch (err) {
    console.error('[BULK EMAIL ROUTE ERROR]', err.message)
    res.status(500).json({ error: err.message })
  }
})

// PUT /api/admin/roles/:userId/secondary — add/remove a secondary role (dual roles for EC+NC)
// Allows a member to hold e.g. music_coordinator + nc_chair simultaneously
router.put('/roles/:userId/secondary', authenticate, requireRole('super_admin', 'ec_admin'), async (req, res) => {
  try {
    const { secondary_role } = req.body
    const validRoles = ['nc_chair','nc_secretary','nc_member','interim_chair','interim_secretary','interim_treasurer',
      'interim_prayer_coordinator','interim_music_coordinator','interim_missions_coordinator',
      'interim_bible_study_coordinator','interim_tech_media_coordinator','interim_creative_arts_coordinator',null]

    if (secondary_role !== null && !validRoles.includes(secondary_role)) {
      return res.status(400).json({ error: 'Invalid secondary role. Secondary roles are limited to NC and Interim positions.' })
    }

    const { data: oldUser } = await supabase.from('users').select('id,name,email,role,secondary_role').eq('id', req.params.userId).single()
    if (!oldUser) return res.status(404).json({ error: 'User not found' })

    const { data, error } = await supabase.from('users')
      .update({ secondary_role: secondary_role || null })
      .eq('id', req.params.userId)
      .select('id,name,email,role,secondary_role')
      .single()
    if (error) throw error

    // Audit log
    supabase.from('audit_logs').insert({
      actor_id: req.user.id,
      action: 'role.secondary_changed',
      entity_type: 'user',
      entity_id: req.params.userId,
      description: `Secondary role for ${data.name}: ${oldUser.secondary_role || 'none'} → ${secondary_role || 'none'} | Changed by: ${req.user.name}`,
    }).then(() => {}).catch(() => {})

    res.json({ user: data, message: secondary_role ? `Secondary role set to ${secondary_role}` : 'Secondary role removed' })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// POST /api/admin/members/reassign-numbers — resequence MUTCU numbers after deletions
// Reassigns MUTCU-YYYY-XXXX numbers in registration order, preserving relative order
router.post('/members/reassign-numbers', authenticate, requireRole('super_admin'), async (req, res) => {
  try {
    const { dry_run = false } = req.body

    // Get all active/pending/approved members ordered by original registration (created_at)
    const { data: members, error } = await supabase
      .from('users')
      .select('id,name,email,mutcu_number,membership_type,created_at,enrollment_status')
      .not('enrollment_status', 'in', '("rejected","deleted")')
      .not('membership_type', 'eq', 'associate')
      .order('created_at', { ascending: true })

    if (error) throw error

    const year = new Date().getFullYear()
    const updates = []
    let counter = 1

    for (const member of members) {
      const newNumber = `MUTCU-${year}-${String(counter).padStart(4, '0')}`
      if (member.mutcu_number !== newNumber) {
        updates.push({ id: member.id, old: member.mutcu_number, new: newNumber, name: member.name })
      }
      counter++
    }

    // Also handle associates separately with MUTCU-A prefix
    const { data: associates } = await supabase
      .from('users')
      .select('id,name,email,mutcu_number,created_at,enrollment_status')
      .not('enrollment_status', 'in', '("rejected","deleted")')
      .eq('membership_type', 'associate')
      .order('created_at', { ascending: true })

    let assocCounter = 1
    for (const assoc of (associates || [])) {
      const newNumber = `MUTCU-A-${year}-${String(assocCounter).padStart(4, '0')}`
      if (assoc.mutcu_number !== newNumber) {
        updates.push({ id: assoc.id, old: assoc.mutcu_number, new: newNumber, name: assoc.name })
      }
      assocCounter++
    }

    if (dry_run) {
      return res.json({ dry_run: true, changes: updates, total_changes: updates.length })
    }

    // Apply updates
    let applied = 0
    for (const u of updates) {
      const { error: upErr } = await supabase.from('users').update({ mutcu_number: u.new }).eq('id', u.id)
      if (!upErr) applied++
    }

    // Audit log
    supabase.from('audit_logs').insert({
      actor_id: req.user.id,
      action: 'members.numbers_reassigned',
      entity_type: 'system',
      entity_id: req.user.id,
      description: `MUTCU numbers reassigned: ${applied} members updated by ${req.user.name}`,
    }).then(() => {}).catch(() => {})

    res.json({ message: `MUTCU numbers reassigned successfully`, applied, total_changes: updates.length, changes: updates })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

module.exports = router