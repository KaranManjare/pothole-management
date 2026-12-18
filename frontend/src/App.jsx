import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, Bell, Camera,
  Check, CheckCircle2, ChevronDown, CircleHelp, ClipboardList, Clock3, Construction,
  Download, Eye, EyeOff, FileImage, Filter, Home, ImagePlus, LocateFixed, LogOut,
  Map as MapIcon, MapPin, Menu, Plus, Search, ShieldCheck, Siren, UploadCloud,
  UserRound, X, Trash2,
} from 'lucide-react'
import MapView from './MapView.jsx'
import CameraCapture from './CameraCapture.jsx'

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000/api/v1'
const PUNE = [18.5204, 73.8567]
const tokenKey = 'roadkind.accessToken'
const userKey = 'roadkind.user'

async function request(path, { method = 'GET', token, body, form } = {}) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(`${API}${path}`, { method, headers, body: body ? JSON.stringify(body) : form })
  const isJson = response.headers.get('content-type')?.includes('application/json')
  const payload = isJson ? await response.json() : null
  if (!response.ok) throw new Error(payload?.detail || `Request failed (${response.status})`)
  return payload
}

const shortDate = (value) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(value))
const ago = (value) => {
  const hours = Math.max(1, Math.round((Date.now() - new Date(value).getTime()) / 3600000))
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`
}
const labelStatus = (value = '') => value.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())
const activeAssignmentStatuses = new Set(['assigned', 'accepted', 'in_progress'])
const currentAssignment = (report) => report.assignments?.filter((assignment) => activeAssignmentStatuses.has(assignment.assignment_status)).at(-1) || null

function Brand({ light = false }) {
  return <div className={`brand ${light ? 'brand-light' : ''}`}><span className="brand-mark"><MapPin size={17} fill="currentColor" /></span><span>roadkind</span></div>
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem(tokenKey))
  const [user, setUser] = useState(() => { try { return JSON.parse(localStorage.getItem(userKey)) } catch { return null } })
  const [view, setView] = useState('home')
  const [pathname, setPathname] = useState(window.location.pathname)
  const [authOpen, setAuthOpen] = useState(false)
  const [authPurpose, setAuthPurpose] = useState(() => window.location.pathname.startsWith('/staff') ? 'staff' : 'report')
  const [reports, setReports] = useState([])
  const [publicReports, setPublicReports] = useState([])
  const [authorities, setAuthorities] = useState([])
  const [facilities, setFacilities] = useState([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const staffPath = pathname === '/staff' || pathname.startsWith('/staff/')

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname)
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const openStaffPortal = () => {
    window.history.pushState({}, '', '/staff')
    setPathname('/staff'); setAuthPurpose('staff'); setAuthOpen(!user || user.role === 'citizen'); setError('')
  }
  const returnPublic = () => {
    window.history.pushState({}, '', '/')
    setPathname('/'); setAuthOpen(false); setAuthPurpose('report'); setError('')
  }
  const requestSignIn = (purpose) => {
    setAuthPurpose(purpose); setAuthOpen(true); setError('')
  }
  const navigatePublic = (nextView) => {
    if (!token && nextView === 'report') {
      requestSignIn('report')
      return
    }
    if (!user && nextView === 'reports') {
      requestSignIn('reports')
      return
    }
    setView(nextView)
  }

  const refreshReports = useCallback(async () => {
    try {
      if (!token) { setReports([]); return }
      const result = await request(user?.role === 'citizen' ? '/reports/mine' : '/reports', { token })
      setReports(result)
    } catch (e) { setError(e.message) }
  }, [token, user?.role])

  const refreshPublicReports = useCallback(async () => {
    try { setPublicReports(await request('/reports?limit=200')) }
    catch (e) { setError(e.message) }
  }, [])

  const refreshAuthorities = useCallback(async () => {
    if (!token) { setAuthorities([]); return }
    try {
      const [active, inactive] = await Promise.all([
        request('/authorities', { token }),
        request('/authorities?active=false', { token }),
      ])
      setAuthorities([...active, ...inactive])
    } catch (e) { setError(e.message) }
  }, [token])

  useEffect(() => {
    if (!token) return
    request('/auth/me', { token }).then((profile) => {
      setUser(profile); localStorage.setItem(userKey, JSON.stringify(profile))
    }).catch(() => {
      localStorage.removeItem(tokenKey); localStorage.removeItem(userKey); setToken(null); setUser(null)
    })
  }, []) // restore an existing session once on load

  useEffect(() => {
    refreshPublicReports()
    request('/facilities').then(setFacilities).catch(() => {})
  }, [refreshPublicReports])

  useEffect(() => {
    if (!token) { setReports([]); return }
    refreshReports()
    refreshAuthorities()
    request('/facilities', { token }).then(setFacilities).catch(() => {})
  }, [token, refreshReports, refreshAuthorities])

  useEffect(() => {
    if (!notice && !error) return
    const timer = setTimeout(() => { setNotice(''); setError('') }, 4200)
    return () => clearTimeout(timer)
  }, [notice, error])

  const signIn = async (email, password) => {
    setBusy(true); setError('')
    try {
      const form = new URLSearchParams({ username: email, password })
      const data = await request('/auth/login', { method: 'POST', form })
      if (authPurpose === 'staff' && !['admin', 'authority'].includes(data.user.role)) {
        throw new Error('This account does not have staff access. Use an administrator or repair authority account.')
      }
      localStorage.setItem(tokenKey, data.access_token); localStorage.setItem(userKey, JSON.stringify(data.user))
      setToken(data.access_token); setUser(data.user); setAuthOpen(false)
      setView(data.user.role === 'admin' ? 'admin' : data.user.role === 'authority' ? 'authority' : authPurpose === 'reports' ? 'reports' : authPurpose === 'report' ? 'report' : 'home')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const register = async (payload) => {
    setBusy(true); setError('')
    try {
      await request('/auth/register', { method: 'POST', body: payload })
      await signIn(payload.email, payload.password)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const signOut = () => {
    localStorage.removeItem(tokenKey); localStorage.removeItem(userKey)
    setToken(null); setUser(null); setReports([]); setView('home')
  }

  const stats = useMemo(() => ({
    total: reports.length,
    resolved: reports.filter((r) => r.status === 'repaired').length,
    active: reports.filter((r) => !['repaired', 'rejected'].includes(r.status)).length,
    severe: reports.filter((r) => r.priority_level === 'Severe' && !['repaired', 'rejected'].includes(r.status)).length,
  }), [reports])

  const onReport = async (payload, image) => {
    setBusy(true); setError('')
    try {
      const report = await request('/reports', { method: 'POST', token, body: payload })
      if (image) {
        const form = new FormData(); form.append('image', image)
        await request(`/reports/${report.report_id}/images`, { method: 'POST', token, form })
      }
      await Promise.all([refreshReports(), refreshPublicReports()]); setNotice(`Report submitted. Priority: ${report.priority_level} (${report.priority_score} points).`); setView('reports')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const submitRepair = async (assignmentId, status, note, image) => {
    setBusy(true); setError('')
    try {
      if (status === 'completed') {
        const form = new FormData()
        form.append('image', image)
        form.append('note', note || 'Repair completed')
        await request(`/assignments/${assignmentId}/complete`, { method: 'POST', token, form })
      } else {
        await request(`/assignments/${assignmentId}/status`, { method: 'PATCH', token, body: { assignment_status: status, note } })
      }
      await Promise.all([refreshReports(), refreshPublicReports()])
      setNotice(status === 'completed' ? 'Repair completed and evidence saved.' : status === 'declined' ? 'Assignment declined and returned to review.' : 'Repair work started.')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const importFacilities = async (latitude = PUNE[0], longitude = PUNE[1]) => {
    setBusy(true); setError('')
    try {
      const requestedRadius = 1000
      const result = await request(`/facilities/import-osm?latitude=${latitude}&longitude=${longitude}&radius_m=${requestedRadius}`, { method: 'POST', token })
      const radiusNote = result.radius_m < requestedRadius ? ` (reduced to ${result.radius_m} m because providers were busy)` : ''
      setNotice(`Imported ${result.imported} nearby facilities${radiusNote}; refreshed severity scores for ${result.reports_recalculated} reports.`)
      await Promise.all([request('/facilities', { token }).then(setFacilities), refreshReports(), refreshPublicReports()])
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const assignReport = async (reportId, authorityId) => {
    if (!authorityId) return
    setBusy(true)
    try {
      await request(`/reports/${reportId}/assignments`, { method: 'POST', token, body: { authority_id: Number(authorityId) } })
      await Promise.all([refreshReports(), refreshPublicReports()]); setNotice('Report assigned to the selected authority.')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const reassignReport = async (assignmentId, authorityId) => {
    if (!authorityId) return
    setBusy(true); setError('')
    try {
      await request(`/assignments/${assignmentId}/reassign`, { method: 'POST', token, body: { authority_id: Number(authorityId) } })
      await Promise.all([refreshReports(), refreshPublicReports()]); setNotice('Report reassigned. The previous assignment remains in its history.')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const cancelAssignment = async (assignmentId) => {
    setBusy(true); setError('')
    try {
      await request(`/assignments/${assignmentId}/cancel`, { method: 'POST', token, body: {} })
      await Promise.all([refreshReports(), refreshPublicReports()]); setNotice('Assignment cancelled. The report returned to review.')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const createAuthority = async (payload) => {
    setBusy(true); setError('')
    try {
      await request('/authorities', { method: 'POST', token, body: payload })
      await refreshAuthorities(); setNotice('Authority account is ready. Sign in at /staff with the assigned email and password.')
      return true
    } catch (e) { setError(e.message); return false } finally { setBusy(false) }
  }

  const deleteReport = async (reportId) => {
    setBusy(true); setError('')
    try {
      await request(`/reports/${reportId}`, { method: 'DELETE', token })
      await Promise.all([refreshReports(), refreshPublicReports()])
      setNotice(`Report PH-${String(reportId).padStart(4, '0')} permanently deleted.`)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const deleteAuthority = async (authorityId) => {
    setBusy(true); setError('')
    try {
      await request(`/authorities/${authorityId}`, { method: 'DELETE', token })
      await Promise.all([refreshAuthorities(), refreshReports(), refreshPublicReports()])
      setNotice('Authority team deactivated. Its assignment and repair history has been preserved.')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  if (staffPath && !user) return <AuthScreen staffMode onClose={returnPublic} onLogin={signIn} onRegister={register} busy={busy} error={error} />
  if (staffPath && user?.role === 'citizen') return <StaffAccessDenied onBack={returnPublic} onSignOut={signOut} />
  if (!user && authOpen) return <AuthScreen staffMode={authPurpose === 'staff'} onClose={() => setAuthOpen(false)} onLogin={signIn} onRegister={register} busy={busy} error={error} />

  const portal = user?.role === 'admin' ? 'admin' : user?.role === 'authority' ? 'authority' : 'citizen'
  const pageView = portal === 'citizen' ? view : view === 'home' ? portal : view

  return (
    <div className={`app-shell ${portal === 'citizen' ? 'citizen-shell' : 'staff-shell'}`}>
      {portal === 'citizen' ? (
        <>
          <header className="mobile-topbar"><Brand /><button className="staff-entry-desktop" onClick={openStaffPortal}>Staff portal <ArrowRight size={14} /></button><button className="icon-button" aria-label="Open menu" onClick={() => setMenuOpen(!menuOpen)}><Menu size={19} /></button></header>
          {menuOpen && <div className="mobile-menu">{user && <span>{user.full_name}</span>}<button onClick={() => { setMenuOpen(false); openStaffPortal() }}><ShieldCheck size={16} /> Staff / authority portal</button>{user && <button onClick={signOut}><LogOut size={16} /> Sign out</button>}</div>}
          <main className="citizen-main">
            {view === 'home' && <CitizenHome user={user} reports={publicReports} facilities={facilities} onNavigate={navigatePublic} />}
            {view === 'report' && user && <ReportWizard onSubmit={onReport} onCancel={() => setView('home')} busy={busy} />}
            {view === 'reports' && (user ? <CitizenReports reports={reports} isMine onNavigate={navigatePublic} /> : <CitizenHome user={null} reports={publicReports} facilities={facilities} onNavigate={navigatePublic} />)}
            {view === 'map' && <PublicMap reports={publicReports} />}
            {view === 'updates' && <Updates reports={publicReports} />}
          </main>
          <nav className="bottom-nav">
            <NavItem active={view === 'home'} icon={<Home />} label="Home" onClick={() => navigatePublic('home')} />
            {user && <NavItem active={view === 'reports'} icon={<ClipboardList />} label="My reports" onClick={() => navigatePublic('reports')} />}
            <NavItem active={view === 'map'} icon={<MapIcon />} label="Map" onClick={() => navigatePublic('map')} />
            <NavItem active={view === 'updates'} icon={<Activity />} label="Updates" onClick={() => navigatePublic('updates')} />
          </nav>
        </>
      ) : (
        <StaffLayout user={user} active={pageView} onNavigate={setView} onSignOut={signOut}>
          {view === 'city-map' ? <CityMap reports={reports} onBack={() => setView(portal)} /> : portal === 'admin' ? <AdminDashboard user={user} reports={reports} authorities={authorities} facilities={facilities} busy={busy} onAssign={assignReport} onReassign={reassignReport} onCancelAssignment={cancelAssignment} onDeleteReport={deleteReport} onDeleteAuthority={deleteAuthority} onCreateAuthority={createAuthority} onImport={importFacilities} onRefresh={refreshReports} onMap={() => setView('city-map')} view={view} />
            : <AuthorityDashboard user={user} reports={reports} authorities={authorities} onRepair={submitRepair} busy={busy} onRefresh={refreshReports} view={view} onMap={() => setView('city-map')} />}
        </StaffLayout>
      )}
      {(notice || error) && <div className={`toast ${error ? 'toast-error' : ''}`} role="status"><span>{error || notice}</span><button onClick={() => { setNotice(''); setError('') }} aria-label="Dismiss"><X size={16} /></button></div>}
    </div>
  )
}

function AuthScreen({ onLogin, onRegister, busy, error, staffMode = false, onClose }) {
  const [mode, setMode] = useState('login')
  const [showPassword, setShowPassword] = useState(false)
  const [form, setForm] = useState({ full_name: '', email: '', password: '', phone: '' })
  const update = (key) => (event) => setForm({ ...form, [key]: event.target.value })
  const submit = (event) => {
    event.preventDefault()
    mode === 'login' ? onLogin(form.email, form.password) : onRegister(form)
  }
  return (
    <div className="auth-page">
      <div className="auth-brand"><Brand /></div>
      <div className="auth-card">
        <div className="eyebrow">{staffMode ? 'STAFF PORTAL' : 'CITIZEN PORTAL'}</div>
        <h1>{staffMode ? 'Staff sign in' : mode === 'login' ? 'Welcome' : 'Create your account'}</h1>
        <p className="muted">{staffMode ? 'Sign in with your administrator or repair authority account.' : mode === 'login' ? 'Sign in to report road issues.' : 'Join your neighborhood in making roads safer.'}</p>
        <form onSubmit={submit} className="auth-form">
          {!staffMode && mode === 'register' && <label>Full name<input required value={form.full_name} onChange={update('full_name')} placeholder="Your name" minLength="2" /></label>}
          <label>Email<input type="email" required value={form.email} onChange={update('email')} placeholder="Enter your email" autoComplete="email" /></label>
          {!staffMode && mode === 'register' && <label>Phone <span className="optional">optional</span><input value={form.phone} onChange={update('phone')} placeholder="Your phone number" /></label>}
          <label>Password<div className="password-wrap"><input type={showPassword ? 'text' : 'password'} required value={form.password} onChange={update('password')} placeholder="Enter your password" minLength="8" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /><button type="button" className="text-button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Hide' : 'Show'}</button></div></label>
          {error && <div className="form-error">{error}</div>}
          <button className="button button-primary button-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
        </form>
        {!staffMode && <p className="auth-switch">{mode === 'login' ? 'New to Roadkind?' : 'Already have an account?'} <button className="text-button" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'Create account' : 'Sign in'}</button></p>}
        {staffMode && <p className="auth-switch">Staff accounts are created by an administrator.</p>}
        <p className="auth-note"><ShieldCheck size={14} /> Your details stay private and help crews follow up.</p>
      </div>
      <div className="auth-illustration"><div className="roadline" /><div className="tiny-pin"><MapPin size={17} fill="currentColor" /></div><span>Safer streets start with us.</span></div>
      <button className="auth-back" onClick={onClose}>← Back to public reports</button>
    </div>
  )
}

function StaffAccessDenied({ onBack, onSignOut }) {
  return <div className="auth-page"><div className="auth-brand"><Brand /></div><div className="auth-card"><div className="eyebrow">STAFF PORTAL</div><h1>Staff account required</h1><p className="muted">This portal is for administrators and repair authorities. Sign out of the current citizen account to use a staff account.</p><button className="button button-primary button-full" onClick={onSignOut}>Sign out</button><button className="button button-outline button-full staff-back-button" onClick={onBack}>Back to public reports</button></div></div>
}

function CitizenHome({ user, reports, facilities, onNavigate }) {
  const recent = [...reports]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 3)

  const firstName = user?.full_name?.split(' ')[0] || 'there'
  const totalReports = reports.length
  const activeReports = reports.filter(
    (report) => !['repaired', 'rejected'].includes(report.status)
  ).length
  const repairedReports = reports.filter(
    (report) => report.status === 'repaired'
  ).length

  return (
    <div className="citizen-page resident-home page-in">

      <section className="resident-welcome">

        <div className="resident-welcome-copy">
          <p className="resident-greeting">
            Good morning, {firstName}
          </p>

          <h1>
            Make your streets
            <br />
            safer, together.
          </h1>

          <p className="resident-description">
            Report a road issue and follow its repair.
          </p>

          <button
            className="resident-report-button"
            onClick={() => onNavigate('report')}
          >
            <Plus size={19} />
            Report a road issue
          </button>
        </div>

        <div className="resident-snapshot">
          <p className="snapshot-label">ROAD SAFETY SNAPSHOT</p>

          <div className="snapshot-metric">
            <span>Total public reports</span>
            <strong>{totalReports}</strong>
          </div>

          <div className="snapshot-metric">
            <span>Active road issues</span>
            <strong>{activeReports}</strong>
          </div>

          <div className="snapshot-metric">
            <span>Repairs completed</span>
            <strong>{repairedReports}</strong>
          </div>
        </div>

      </section>
      <section className="resident-neighborhood">

      <div className="resident-section-heading">
        <div>
          <h2>Around your neighborhood</h2>
          <p>Kothrud, Pune</p>
        </div>

        <button
          className="link-button"
          onClick={() => onNavigate('map')}
        >
          Full map <ArrowRight size={14} />
        </button>
      </div>

      <div className="resident-map">
        <MapView reports={reports.slice(0, 7)} zoom={12} />
      </div>

      <div className="resident-map-caption">
        <MapPin size={13} />
        Pune, Maharashtra
        <span>·</span>
        {facilities.length} nearby facilities
      </div>

    </section>  

      <section className="resident-updates">

        <div className="resident-section-heading">
          <h2>Recent updates</h2>

          <button
            className="link-button"
            onClick={() => onNavigate('updates')}
          >
            See all <ArrowRight size={14} />
          </button>
        </div>

        {recent.length ? (
          <div className="resident-update-list">
            {recent.map((report) => (
              <article
                className="resident-update-card"
                key={report.report_id}
              >
                <span className={`resident-update-dot ${
                  report.status === 'repaired' ? 'resolved' : ''
                }`} />

                <div>
                  <strong>{report.description}</strong>
                  <span>
                    {labelStatus(report.status)} · {report.priority_level}
                  </span>
                </div>

                <small>{ago(report.updated_at)}</small>
              </article>
            ))}
          </div>
        ) : (
          <div className="resident-empty">
            <Construction size={20} />
            <div>
              <strong>No road reports nearby yet</strong>
              <span>Be the first to help your neighborhood.</span>
            </div>
          </div>
        )}

      </section>

    </div>
  )
}
function ReportWizard({ onSubmit, onCancel, busy }) {
  const [step, setStep] = useState(1)
  const [description, setDescription] = useState('')
  const [captured, setCaptured] = useState(null)
  const [placeName, setPlaceName] = useState('')
  const [placeLookupBusy, setPlaceLookupBusy] = useState(false)
  const [assessment, setAssessment] = useState(null)
  const [assessmentBusy, setAssessmentBusy] = useState(false)
  const [assessmentError, setAssessmentError] = useState('')

  useEffect(() => () => { if (captured?.preview) URL.revokeObjectURL(captured.preview) }, [captured?.preview])
  useEffect(() => {
    if (!captured) { setPlaceName(''); setPlaceLookupBusy(false); return }
    let cancelled = false
    setPlaceName(''); setPlaceLookupBusy(true)
    request(`/reverse-geocode?latitude=${captured.latitude}&longitude=${captured.longitude}`)
      .then((result) => { if (!cancelled) setPlaceName(result.address || '') })
      .catch(() => { if (!cancelled) setPlaceName('') })
      .finally(() => { if (!cancelled) setPlaceLookupBusy(false) })
    return () => { cancelled = true }
  }, [captured?.latitude, captured?.longitude])
  useEffect(() => {
    if (!captured) return
    setAssessmentBusy(true); setAssessmentError('')
    request(`/severity-assessment?latitude=${captured.latitude}&longitude=${captured.longitude}`)
      .then(setAssessment).catch((error) => { setAssessment(null); setAssessmentError(error.message) })
      .finally(() => setAssessmentBusy(false))
  }, [captured?.latitude, captured?.longitude])

  const acceptCapture = (photo) => setCaptured({ ...photo, preview: URL.createObjectURL(photo.image) })
  const capturedLocation = placeLookupBusy ? 'Finding nearby street or locality…' : placeName || `${captured?.latitude.toFixed(5)}, ${captured?.longitude.toFixed(5)}`
  const submit = () => {
    if (!captured) return
    onSubmit({ description, latitude: captured.latitude, longitude: captured.longitude }, captured.image)
  }

  return <div className="wizard-page page-in">
    <div className="wizard-top"><button className="icon-button" onClick={step === 1 ? onCancel : () => setStep(1)}><ArrowLeft size={19} /></button><div><span className="eyebrow">MY REPORTS / NEW REPORT</span><h1>Report a road issue</h1><p className="muted">Take a pothole photo; your location is captured with it.</p></div></div>
    <div className="stepper"><span className={step >= 1 ? 'step-active' : ''}>1 <span>Photo & location</span></span><i className={step >= 2 ? 'step-line-active' : ''} /><span className={step >= 2 ? 'step-active' : ''}>2 <span>Details</span></span></div>
    {step === 1 ? <div className="wizard-card"><div className="card-title"><div><h2>Photograph the pothole</h2><p>Use the live camera. We’ll attach your current GPS location at capture.</p></div></div>
      <CameraCapture captured={captured} onCapture={acceptCapture} onRetake={() => { setCaptured(null); setAssessment(null) }} />
      {captured && <><div className="coords-note"><MapPin size={13} /> {capturedLocation} · © OpenStreetMap</div><button className="button button-primary button-full" onClick={() => setStep(2)}>Continue to details <ArrowRight size={17} /></button></>}
    </div> : <div className="wizard-card details-card"><div className="captured-summary"><img src={captured.preview} alt="Camera-captured pothole" /><div><strong>Camera photo attached</strong><span><MapPin size={12} /> {capturedLocation}</span><button className="text-button" onClick={() => setStep(1)}>Retake photo</button></div></div><div className="form-section"><h2>Report details</h2><label>Issue type<select id="issue-type" defaultValue="Pothole"><option>Pothole</option><option>Damaged road</option><option>Open manhole</option><option>Waterlogging</option><option>Other road hazard</option></select></label><label>What did you notice?<textarea rows="3" maxLength="4000" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe the road hazard and anything that may help the repair crew…" /></label>
      </div><div className="severity-preview"><div className="severity-icon"><Siren size={17} /></div><div><strong>{assessmentBusy ? 'Checking nearby sensitive facilities…' : assessment ? `${assessment.priority_level} priority · ${assessment.priority_score} points` : 'Severity based on nearby facilities'}</strong><span>{assessment ? `${assessment.nearby_facilities.length} weighted facility/facilities within scoring distance` : assessmentError || 'Priority is calculated from nearby schools, hospitals and emergency services.'}</span></div><span className={`severity-tbd severity-${(assessment?.priority_level || 'minor').toLowerCase()}`}>{assessment?.priority_level || 'Pending'}</span></div>
      <div className="wizard-actions"><button className="button button-outline" onClick={() => setStep(1)}>Back</button><button className="button button-primary" disabled={busy || description.trim().length < 5 || !captured} onClick={submit}>{busy ? 'Submitting…' : 'Submit report'} <ArrowRight size={16} /></button></div>
    </div>}
  </div>
}

function CitizenReports({ reports, isMine, onNavigate }) {
  const [filter, setFilter] = useState('All reports')
  const shown = reports.filter((r) => filter === 'All reports' || (filter === 'Resolved' ? r.status === 'repaired' : r.status !== 'repaired'))
  return <div className="citizen-page page-in"><div className="page-title-row"><div><p className="eyebrow">{isMine ? 'YOUR CONTRIBUTION' : 'PUBLIC ROAD REPORTS'}</p><h1>{isMine ? 'My reports' : 'All reports'}</h1><p className="muted">{isMine ? 'Updates on the issues you reported.' : 'Road issues reported by your community.'}</p></div><button className="button button-primary desktop-only" onClick={() => onNavigate('report')}><Plus size={16} /> Report a pothole</button></div>
    <div className="segmented-filter">{['All reports', 'Resolved'].map((item) => <button key={item} className={filter === item ? 'selected' : ''} onClick={() => setFilter(item)}>{item === 'All reports' ? `Active ${reports.filter((r) => r.status !== 'repaired').length}` : `Resolved ${reports.filter((r) => r.status === 'repaired').length}`}</button>)}</div>
    {shown.length ? <div className="report-card-list">{shown.map((r) => <ReportCard report={r} key={r.report_id} />)}</div> : <div className="empty-state"><div className="empty-icon large"><ClipboardList size={23} /></div><h2>{isMine ? 'No reports yet' : 'No public reports yet'}</h2><p>{isMine ? 'Report a road hazard and follow the repair from here.' : 'There are no community road reports to show yet.'}</p><button className="button button-primary" onClick={() => onNavigate('report')}>Report a pothole</button></div>}
    {isMine && reports.length > 0 && <div className="thanks-card"><CheckCircle2 size={19} /><div><strong>Thanks for looking out for Pune.</strong><span>Your reports help crews prioritize safer streets.</span></div></div>}
    <button className="button button-primary button-full mobile-only" onClick={() => onNavigate('report')}>Report another pothole</button>
  </div>
}

function ReportCard({ report }) {
  const status = report.status === 'reported' ? 'Submitted' : labelStatus(report.status)
  return <article className="report-card"><div className="report-card-head"><span className="report-id">REPORT PH-{String(report.report_id).padStart(4, '0')}</span><span className={`status-pill status-${report.status}`}>{status}</span></div><h3>{report.description}</h3><p className="report-meta">{report.address || 'Location added'} · {shortDate(report.created_at)} · {report.priority_level} priority · {Number(report.priority_score).toFixed(2)} points</p>
    <div className="timeline-list">{(report.history || []).slice(-2).reverse().map((item, index) => <div className="timeline-item" key={item.history_id}><span className={`timeline-dot ${index === 0 ? 'timeline-current' : ''}`} /><div><strong>{labelStatus(item.status)}</strong><span>{item.note || 'Status updated'} · {shortDate(item.changed_at)}</span></div></div>)}</div>
    {currentAssignment(report) && <p className="assigned-note">Crew assigned · {labelStatus(currentAssignment(report).assignment_status)}</p>}
  </article>
}

function PublicMap({ reports }) {
  return <div className="citizen-page page-in"><div className="page-title-row"><div><p className="eyebrow">PUNE · LIVE REPORTS</p><h1>Neighborhood map</h1><p className="muted">Explore reported road hazards near you.</p></div><span className="live-tag"><i /> Public map</span></div><div className="full-map-card"><MapView reports={reports} zoom={12} /></div><div className="map-legend"><span><i className="legend-minor" /> Minor</span><span><i className="legend-moderate" /> Moderate</span><span><i className="legend-severe" /> Severe</span><span><i className="legend-fixed" /> Fixed</span></div></div>
}

function Updates({ reports }) {
  const items = reports.flatMap((r) => (r.history || []).map((h) => ({ ...h, report: r }))).sort((a, b) => new Date(b.changed_at) - new Date(a.changed_at))
  return <div className="citizen-page page-in"><div className="page-title-row"><div><p className="eyebrow">NEIGHBORHOOD ACTIVITY</p><h1>Updates</h1><p className="muted">Public status updates on reported road hazards.</p></div></div>
    {items.length ? <div className="activity-feed">{items.map((item) => <div className="activity-feed-item" key={item.history_id}><span className={`activity-icon ${item.status === 'repaired' ? 'activity-green' : ''}`}><Activity size={15} /></span><div><strong>{labelStatus(item.status)} · {item.report.description}</strong><p>{item.note || item.report.address || 'Location update'} · {ago(item.changed_at)}</p></div></div>)}</div> : <div className="empty-card"><CircleHelp size={20} /><div><strong>No updates yet</strong><span>Report an issue to start following its progress.</span></div></div>}
  </div>
}

function NavItem({ active, icon, label, onClick }) {
  return <button className={`nav-item ${active ? 'nav-active' : ''}`} onClick={onClick}>{icon}<span>{label}</span></button>
}

function StaffLayout({ user, active, onNavigate, onSignOut, children }) {
  const nav = user.role === 'admin' ? [
    ['admin', <Home />, 'Overview'], ['queue', <ClipboardList />, 'Reports queue'], ['city-map', <MapIcon />, 'City map'], ['repair-history', <Clock3 />, 'Repair history'],
  ] : [['authority', <Home />, 'Overview'], ['assigned', <ClipboardList />, 'Assigned reports'], ['city-map', <MapIcon />, 'City map'], ['repair-history', <Clock3 />, 'Repair history']]
  return <div className="staff-layout"><aside className="staff-sidebar"><div className="staff-brand"><Brand light /><span className="sidebar-subtitle">CITY OPERATIONS</span></div><div className="sidebar-section-label">OPERATIONS</div><nav className="staff-nav">{nav.map(([id, icon, label]) => <button className={active === id ? 'staff-nav-active' : ''} key={id} onClick={() => onNavigate(id)}>{icon}<span>{label}</span></button>)}</nav><div className="sidebar-user"><div className="sidebar-avatar">{user.full_name.slice(0, 1)}</div><div><strong>{user.full_name}</strong><span>{user.role === 'admin' ? 'Administrator' : 'Road Authority Officer'}</span></div><button title="Sign out" onClick={onSignOut}><LogOut size={15} /></button></div></aside><div className="staff-main"><header className="staff-topbar"><span>Operations <b>/</b> {labelStatus(active)}</span><div><span className="staff-date">{new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())}</span><button className="icon-button"><Bell size={17} /></button><div className="top-avatar">{user.full_name.slice(0, 1)}</div><button className="staff-mobile-logout" onClick={onSignOut}><LogOut size={14} /><span>Sign out</span></button></div></header><main className="staff-content">{children}</main></div></div>
}

function AdminDashboard({ user, reports, authorities, facilities, busy, onAssign, onReassign, onCancelAssignment, onDeleteReport, onDeleteAuthority, onCreateAuthority, onImport, onRefresh, onMap, view }) {
  const [filter, setFilter] = useState('All')
  const [search, setSearch] = useState('')
  const [addingAuthority, setAddingAuthority] = useState(false)
  const [selectedReport, setSelectedReport] = useState(null)
  const emptyAuthorityForm = { full_name: '', authority_name: '', authority_type: 'Municipal road department', email: '', password: '', jurisdiction: 'Pune' }
  const [authorityForm, setAuthorityForm] = useState(emptyAuthorityForm)
  const activeAuthorities = authorities.filter((authority) => authority.active)
  const pending = reports.filter((r) => ['reported', 'under_review'].includes(r.status))
  const filtered = reports.filter((r) => {
    const matchHistory = view !== 'repair-history' || r.status === 'repaired'
    const matchFilter = filter === 'All' || r.priority_level === filter || r.status === filter.toLowerCase()
    const matchSearch = `${r.description} ${r.address || ''}`.toLowerCase().includes(search.toLowerCase())
    return matchHistory && matchFilter && matchSearch
  })
  const resolving = reports.filter((r) => r.status === 'repaired').length
  const assigned = reports.filter((r) => r.status === 'assigned' || r.status === 'in_progress').length
  const confirmDelete = (report) => {
    const reportLabel = `PH-${String(report.report_id).padStart(4, '0')}`
    if (window.confirm(`Permanently delete ${reportLabel} and its photos, repair evidence, and status history? This cannot be undone.`)) {
      onDeleteReport(report.report_id)
    }
  }
  const confirmDeleteAuthority = (authority) => {
    if (window.confirm(`Deactivate ${authority.authority_name}? Their login will lose authority access, active assignments will be cancelled, and all assignment and repair evidence history will be kept.`)) {
      onDeleteAuthority(authority.authority_id)
    }
  }
  const confirmCancelAssignment = (assignment) => {
    if (window.confirm('Cancel this repair assignment? The authority will lose access to the active task, and the report will return to review. The assignment record and evidence will remain in history.')) {
      onCancelAssignment(assignment.assignment_id)
    }
  }
  return <div className="staff-dashboard page-in">
    <div className="staff-heading"><div><p className="eyebrow">CITY OPERATIONS</p><h1>Good morning, {user.full_name.split(' ')[0]}</h1><p className="muted">A citywide view of road repairs and repair progress.</p></div><div className="staff-head-actions"><button className="button button-outline" onClick={() => onImport()} disabled={busy}><Download size={15} /> {busy ? 'Importing…' : 'Import OSM places'}</button><button className="button button-outline" onClick={onRefresh}><Activity size={15} /> Refresh</button></div></div>
    <div className="metric-grid four-cols"><Metric icon={<ClipboardList />} label="Reports this month" value={reports.length.toLocaleString()} hint="All reported issues" tone="blue" /><Metric icon={<Eye />} label="Awaiting verification" value={pending.length} hint="Needs review" tone="amber" /><Metric icon={<Siren />} label="Active hazards" value={reports.filter((r) => !['repaired', 'rejected'].includes(r.status)).length} hint={`${facilities.length} mapped facilities`} tone="red" /><Metric icon={<CheckCircle2 />} label="Repairs completed" value={resolving} hint="Verified repairs" tone="green" /></div>
    <div className="staff-dashboard-grid"><section className="panel reports-panel"><div className="panel-head"><div><h2>{view === 'queue' ? 'Reports queue' : 'Reports to review'}</h2><p>Review evidence, compare proximity scores and assign the responsible crew.</p></div><button className="link-button" onClick={() => onRefresh()}>Refresh <ArrowRight size={14} /></button></div>
      <div className="table-toolbar"><div className="search-box"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search reports" /></div><div className="filter-wrap"><Filter size={14} /><select value={filter} onChange={(e) => setFilter(e.target.value)}><option>All</option><option>Severe</option><option>Moderate</option><option>Minor</option><option>reported</option><option>assigned</option></select><ChevronDown size={13} /></div></div>
      <div className="table-scroll"><table className="data-table"><thead><tr><th>REPORT</th><th>LOCATION / NEAREST FACILITY</th><th>PRIORITY</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>{filtered.slice(0, 30).map((r) => {
        const assignment = currentAssignment(r)
        const lastAssignment = r.assignments?.at(-1)
        const authorityName = (authorityId) => authorities.find((authority) => authority.authority_id === authorityId)?.authority_name || `Authority #${authorityId}`
        const closed = ['repaired', 'rejected'].includes(r.status)
        return <tr key={r.report_id}>
          <td><button type="button" className="table-id report-id-button" onClick={() => setSelectedReport(r)} title="View report details">PH-{String(r.report_id).padStart(4, '0')}</button><span className="table-description">{r.description}</span></td>
          <td>{r.address || `${r.latitude.toFixed(3)}, ${r.longitude.toFixed(3)}`}<span className="table-description">{shortDate(r.created_at)}</span></td>
          <td><PriorityPill level={r.priority_level} /></td>
          <td><span className={`status-pill status-${r.status}`}>{labelStatus(r.status)}</span></td>
          <td><div className="assignment-actions">
            {assignment ? <>
              <span className="assigned-authority-name">Assigned to {authorityName(assignment.authority_id)}</span>
              <select className="assign-select" value="" onChange={(event) => onReassign(assignment.assignment_id, event.target.value)} disabled={!activeAuthorities.some((authority) => authority.authority_id !== assignment.authority_id) || busy} aria-label="Reassign report">
                <option value="">Reassign to…</option>
                {activeAuthorities.filter((authority) => authority.authority_id !== assignment.authority_id).map((authority) => <option key={authority.authority_id} value={authority.authority_id}>{authority.authority_name}</option>)}
              </select>
              <button type="button" className="text-button cancel-assignment-button" onClick={() => confirmCancelAssignment(assignment)} disabled={busy}>Cancel assignment</button>
            </> : closed ? <span className="assigned-authority-name">{lastAssignment ? `${labelStatus(lastAssignment.assignment_status)} · ${authorityName(lastAssignment.authority_id)}` : 'Unassigned'}</span> : <select className="assign-select" defaultValue="" onChange={(event) => onAssign(r.report_id, event.target.value)} disabled={!authorities.length || busy} aria-label="Assign report">
              <option value="">Assign authority</option>
              {activeAuthorities.map((authority) => <option key={authority.authority_id} value={authority.authority_id}>{authority.authority_name}</option>)}
            </select>}
            <button type="button" className="text-button delete-report-button" onClick={() => confirmDelete(r)} disabled={busy} title="Permanently delete this report"><Trash2 size={12} /> Delete</button>
          </div></td>
        </tr>
      })}</tbody></table></div>
      {!filtered.length && <div className="table-empty">No reports match this filter yet.</div>}
      <div className="panel-foot"><span>{pending.length} reports are waiting for verification</span><button className="link-button" onClick={onMap}>View city map <ArrowRight size={14} /></button></div>
    </section><div className="side-panels"><section className="panel facility-panel"><div className="panel-head"><div><h2>Nearby facilities</h2><p>Imported from OpenStreetMap</p></div><span className="panel-icon"><MapPin size={17} /></span></div><strong className="big-blue-number">{facilities.length}</strong><p className="tiny-muted">Mapped sensitive sites</p><div className="facility-progress"><i style={{ width: `${Math.min(100, facilities.length * 7)}%` }} /></div><span className="facility-kinds">Schools · hospitals · police · fire services</span><button className="link-button" onClick={() => onImport()} disabled={busy}>Sync nearby places <ArrowRight size={13} /></button></section>
      <section className="panel activity-panel"><div className="panel-head"><div><h2>Latest activity</h2><p>Recent neighborhood updates</p></div><Activity size={16} color="#8b9ab2" /></div>{reports.slice(0, 4).map((r) => <div className="mini-activity" key={r.report_id}><span className={`mini-dot ${r.status === 'repaired' ? 'dot-green' : ''}`} /><div><strong>{r.status === 'repaired' ? 'Repair confirmed' : r.status === 'reported' ? 'New hazard reported' : 'Crew assigned'}</strong><span>{r.address || r.description.slice(0, 32)} · {ago(r.updated_at)}</span></div></div>)}</section></div></div>
    <div className="staff-bottom-grid"><section className="panel ward-panel"><div className="panel-head"><div><h2>Report activity by priority</h2><p>Reports grouped by severity.</p></div></div>{['Severe', 'Moderate', 'Minor'].map((level) => { const n = reports.filter((r) => r.priority_level === level).length; return <div className="bar-row" key={level}><span>{level}</span><div><i className={`bar-${level.toLowerCase()}`} style={{ width: `${reports.length ? Math.max(8, (n / reports.length) * 100) : 8}%` }} /></div><b>{n}</b></div> })}</section><section className="panel crew-panel"><div className="panel-head"><div><h2>Authority teams</h2><p>Available for report assignment.</p></div><button className="link-button" onClick={() => setAddingAuthority(!addingAuthority)}><Plus size={13} /> Add authority</button></div>{addingAuthority && <form className="authority-form" onSubmit={async (event) => { event.preventDefault(); if (await onCreateAuthority(authorityForm)) { setAddingAuthority(false); setAuthorityForm(emptyAuthorityForm) } }}><input required minLength="2" placeholder="Authority contact full name" value={authorityForm.full_name} onChange={(e) => setAuthorityForm({ ...authorityForm, full_name: e.target.value })} /><input required minLength="2" placeholder="Authority name" value={authorityForm.authority_name} onChange={(e) => setAuthorityForm({ ...authorityForm, authority_name: e.target.value })} /><input required type="email" placeholder="Sign-in email" value={authorityForm.email} onChange={(e) => setAuthorityForm({ ...authorityForm, email: e.target.value })} /><input required type="password" minLength="8" maxLength="128" autoComplete="new-password" placeholder="Initial password (8+ characters)" value={authorityForm.password} onChange={(e) => setAuthorityForm({ ...authorityForm, password: e.target.value })} /><input required placeholder="Type (e.g. Municipal department)" value={authorityForm.authority_type} onChange={(e) => setAuthorityForm({ ...authorityForm, authority_type: e.target.value })} /><input placeholder="Jurisdiction" value={authorityForm.jurisdiction} onChange={(e) => setAuthorityForm({ ...authorityForm, jurisdiction: e.target.value })} /><button className="button button-primary button-full" disabled={busy}>Save authority</button><p>Set the repair authority’s sign-in email and initial password. They can sign in at /staff.</p></form>}{activeAuthorities.map((a) => <div className="crew-row" key={a.authority_id}><span className="crew-avatar">{a.authority_name.slice(0, 1)}</span><div><strong>{a.authority_name}</strong><span>{a.authority_type} · {a.jurisdiction || 'Pune'}</span></div><button type="button" className="delete-authority-button" aria-label={`Deactivate ${a.authority_name}`} title="Deactivate authority team" onClick={() => confirmDeleteAuthority(a)} disabled={busy}><Trash2 size={13} /></button></div>)}</section></div>
    {selectedReport && <ReportDetailModal report={selectedReport} authorities={authorities} onClose={() => setSelectedReport(null)} />}
  </div>
}

function ReportDetailModal({ report, authorities, onClose }) {
  const reportLabel = `PH-${String(report.report_id).padStart(4, '0')}`
  const assignments = report.assignments || []
  const active = currentAssignment(report)
  const assignment = active || assignments.at(-1)
  const authorityName = (authorityId) => authorities.find((authority) => authority.authority_id === authorityId)?.authority_name || `Authority #${authorityId}`
  const assignedAuthorityLabel = assignment ? `${active ? '' : `${labelStatus(assignment.assignment_status)} · `}${authorityName(assignment.authority_id)}` : 'Not assigned'
  const photoUrl = (path) => `${API.replace('/api/v1', '')}${path}`
  return <div className="report-detail-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="report-detail-modal" role="dialog" aria-modal="true" aria-labelledby="report-detail-title">
      <header className="report-detail-header"><div><span className="eyebrow">POTHOLE REPORT</span><h2 id="report-detail-title">{reportLabel}</h2></div><button className="icon-button" aria-label="Close report details" onClick={onClose}><X size={19} /></button></header>
      <div className="report-detail-content">
        <div className="report-detail-photos">{report.images?.length ? report.images.map((image) => <img key={image.image_id} src={photoUrl(image.image_path)} alt={`Pothole evidence for ${reportLabel}`} />) : <div className="report-detail-no-photo"><Camera size={24} /><span>No pothole photo attached</span></div>}</div>
        <div className="report-detail-info">
          <div className="report-detail-title-row"><div><span className="eyebrow">DESCRIPTION</span><h3>{report.description}</h3></div><PriorityPill level={report.priority_level} /></div>
          <div className="report-detail-facts"><div><span>LOCATION</span><strong>{report.address || `${report.latitude.toFixed(5)}, ${report.longitude.toFixed(5)}`}</strong><small>{report.latitude.toFixed(5)}, {report.longitude.toFixed(5)}</small></div><div><span>STATUS</span><strong>{labelStatus(report.status)}</strong></div><div><span>SEVERITY SCORE</span><strong>{Number(report.priority_score).toFixed(2)} points</strong></div><div><span>REPORTED</span><strong>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(report.created_at))}</strong></div><div><span>ASSIGNED AUTHORITY</span><strong>{assignedAuthorityLabel}</strong></div></div>
          <div className="report-detail-history"><span className="eyebrow">STATUS HISTORY</span>{report.history?.length ? <ol>{report.history.map((entry) => <li key={entry.history_id}><strong>{labelStatus(entry.status)}</strong><span>{entry.note || 'Status updated'} · {shortDate(entry.changed_at)}</span></li>)}</ol> : <p>No status changes recorded.</p>}</div>
          <div className="report-detail-history"><span className="eyebrow">ASSIGNMENT HISTORY</span>{assignments.length ? <ol>{assignments.map((entry) => <li key={entry.assignment_id}><strong>{authorityName(entry.authority_id)} · {labelStatus(entry.assignment_status)}</strong><span>Assigned {shortDate(entry.assigned_at)}</span></li>)}</ol> : <p>No repair assignments recorded.</p>}</div>
          {assignments.some((entry) => entry.evidence?.length) && <div className="report-detail-history"><span className="eyebrow">REPAIR EVIDENCE</span><div className="report-detail-evidence">{assignments.flatMap((entry) => entry.evidence || []).map((evidence) => <img key={evidence.evidence_id} src={photoUrl(evidence.filepath)} alt="Repair completion evidence" />)}</div></div>}
        </div>
      </div>
    </section>
  </div>
}

function AuthorityDashboard({ user, reports, authorities, onRepair, busy, onRefresh, view, onMap }) {
  const authorityIds = authorities.filter((authority) => authority.active && authority.email?.toLowerCase() === user.email.toLowerCase()).map((authority) => authority.authority_id)
  const tasks = reports.filter((report) => {
    const assignment = currentAssignment(report)
    if (view === 'repair-history') {
      const latest = report.assignments?.at(-1)
      return report.status === 'repaired' && latest?.assignment_status === 'completed' && authorityIds.includes(latest.authority_id)
    }
    return assignment && authorityIds.includes(assignment.authority_id)
  })
  const active = tasks.filter((r) => r.status !== 'repaired')
  return <div className="staff-dashboard page-in"><div className="staff-heading"><div><p className="eyebrow">ROAD AUTHORITY PORTAL</p><h1>Good morning, {user.full_name.split(' ')[0]}</h1><p className="muted">View and update assigned repair progress.</p></div><button className="button button-outline" onClick={onRefresh}><Activity size={15} /> Refresh</button></div>
    <div className="metric-grid four-cols"><Metric icon={<ClipboardList />} label="Assigned reports" value={tasks.length} hint="Your current queue" tone="blue" /><Metric icon={<Eye />} label="Pending inspection" value={active.filter((r) => r.status === 'assigned').length} hint="Ready for inspection" tone="amber" /><Metric icon={<Construction />} label="Active repairs" value={active.filter((r) => r.status === 'in_progress').length} hint="Work in progress" tone="red" /><Metric icon={<CheckCircle2 />} label="Repairs completed" value={tasks.filter((r) => r.status === 'repaired').length} hint="Completed reports" tone="green" /></div>
    <section className="panel authority-queue"><div className="panel-head"><div><h2>{view === 'assigned' ? 'Assigned reports queue' : 'Your assigned reports'}</h2><p>Update repair status and attach completion evidence.</p></div><button className="link-button" onClick={onMap}>City map <ArrowRight size={14} /></button></div>
      {tasks.length ? <div className="authority-task-grid">{tasks.map((r) => <AuthorityTask key={r.report_id} report={r} busy={busy} onRepair={onRepair} />)}</div> : <div className="empty-state compact"><div className="empty-icon large"><ClipboardList size={22} /></div><h2>No assigned reports yet</h2><p>New assignments from the city team will appear here.</p></div>}
    </section>
  </div>
}

function AuthorityTask({ report, onRepair, busy }) {
  const [note, setNote] = useState('')
  const [image, setImage] = useState(null)
  const assignment = currentAssignment(report) || report.assignments?.at(-1)
  const declineAssignment = () => {
    if (window.confirm('Decline this assignment? It will return to the city review queue.')) {
      onRepair(assignment.assignment_id, 'declined', note || 'Authority declined the assignment')
    }
  }
  return <article className="authority-task"><div className="task-title-row"><div><span className="report-id">PH-{String(report.report_id).padStart(4, '0')}</span><span className={`status-pill status-${report.status}`}>{labelStatus(report.status)}</span></div><PriorityPill level={report.priority_level} /></div><h3>{report.description}</h3><p className="report-meta">{report.address || 'Location added'} · {shortDate(report.created_at)}</p>
    {report.images?.[0] && <img className="task-photo" src={`${API.replace('/api/v1', '')}${report.images[0].image_path}`} alt="Road hazard" />}
    {report.status !== 'repaired' && assignment && <><label className="evidence-upload"><UploadCloud size={17} /><span>{image ? image.name : 'Attach repair photo to complete'}</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setImage(e.target.files?.[0])} /></label><textarea rows="2" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Repair update notes (optional)" /><div className="task-actions">{assignment.assignment_status !== 'in_progress' && <><button className="button button-outline" disabled={busy} onClick={() => onRepair(assignment.assignment_id, 'in_progress', note)}>Start repair</button><button className="button button-outline decline-assignment-button" disabled={busy} onClick={declineAssignment}>Decline</button></>}<button className="button button-primary" disabled={busy || !image || assignment.assignment_status !== 'in_progress'} onClick={() => onRepair(assignment.assignment_id, 'completed', note || 'Repair completed', image)}>Mark repaired</button></div></>}
    {report.status === 'repaired' && <div className="repair-complete"><CheckCircle2 size={16} /> Repair completed</div>}
  </article>
}

function CityMap({ reports, onBack }) {
  return <div className="staff-dashboard page-in"><button className="link-button back-link" onClick={onBack}><ArrowLeft size={15} /> Back to overview</button><div className="staff-heading"><div><p className="eyebrow">PUNE · ROAD HAZARDS</p><h1>City map</h1><p className="muted">{reports.length} public reports across the city.</p></div></div><div className="staff-full-map"><MapView reports={reports} zoom={12} /></div><div className="map-legend"><span><i className="legend-minor" /> Minor</span><span><i className="legend-moderate" /> Moderate</span><span><i className="legend-severe" /> Severe</span><span><i className="legend-fixed" /> Fixed</span></div></div>
}

function Metric({ icon, label, value, hint, tone }) {
  return <div className="metric-card"><div className={`metric-icon metric-${tone}`}>{icon}</div><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-hint">{hint}</span></div>
}

function PriorityPill({ level = 'Minor' }) { return <span className={`priority-pill priority-${level.toLowerCase()}`}><i />{level}</span> }

export default App
