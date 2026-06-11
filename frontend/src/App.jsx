import { useState, useEffect, useRef, useCallback } from 'react'

const API = import.meta.env.VITE_API_URL || ''

// ── tiny helpers ──────────────────────────────────────────────────────────────
const fmt = (n) => {
  if (n == null) return '—'
  for (const [u, d] of [['TB',1e12],['GB',1e9],['MB',1e6],['KB',1e3]]) {
    if (n >= d) return (n/d).toFixed(1)+' '+u
  }
  return n+' B'
}
const pct = (used, total) => total ? Math.round(used/total*100) : 0

const CAT_COLORS = {
  temp:      '#ff4d6d',
  log:       '#4ea8ff',
  cache:     '#b8aaff',
  ds_store:  '#ffb347',
  crash:     '#ff4d6d',
  duplicate: '#ffb347',
  large:     '#00e5a0',
}
const CAT_LABELS = {
  temp: 'Temp Files', log: 'Log Files', cache: 'App Cache',
  ds_store: 'System Junk', crash: 'Crash Dumps', duplicate: 'Duplicates', large: 'Large Files'
}
const CAT_ICONS = {
  temp:'ti-file-x', log:'ti-file-text', cache:'ti-database',
  ds_store:'ti-brand-apple', crash:'ti-alert-triangle', duplicate:'ti-copy', large:'ti-file-analytics'
}

// ── sub-components ────────────────────────────────────────────────────────────
function StatCard({ label, value, sub, color }) {
  return (
    <div style={{
      background:'var(--ds-card)', border:'1px solid var(--ds-border)',
      borderRadius:10, padding:'14px 16px', animation:'fadeIn .4s ease both'
    }}>
      <div style={{fontSize:11,color:'var(--ds-muted)',fontFamily:'var(--font-mono)',
        letterSpacing:'1px',textTransform:'uppercase',marginBottom:6}}>{label}</div>
      <div style={{fontSize:22,fontWeight:700,fontFamily:'var(--font-mono)',
        color: color||'var(--ds-text)'}}>{value}</div>
      {sub && <div style={{fontSize:11,color:'var(--ds-muted)',marginTop:3,
        fontFamily:'var(--font-mono)'}}>{sub}</div>}
    </div>
  )
}

function DiskBar({ disk }) {
  if (!disk?.total) return null
  const usedPct = pct(disk.used, disk.total)
  const freePct = 100 - usedPct
  return (
    <div>
      <div style={{display:'flex',gap:3,height:28,borderRadius:6,overflow:'hidden',marginBottom:8}}>
        <div style={{flex:usedPct,background:'var(--ds-accent2)',transition:'flex 1.2s ease'}}
          title={`Used: ${disk.used_hr}`} />
        <div style={{flex:freePct,background:'var(--ds-border)',transition:'flex 1.2s ease'}}
          title={`Free: ${disk.free_hr}`} />
      </div>
      <div style={{display:'flex',gap:16,flexWrap:'wrap'}}>
        {[['var(--ds-accent2)','Used',disk.used_hr],['var(--ds-border)','Free',disk.free_hr],
          ['var(--ds-text)','Total',disk.total_hr]].map(([c,l,v])=>(
          <div key={l} style={{display:'flex',alignItems:'center',gap:5,fontSize:11,
            fontFamily:'var(--font-mono)',color:'var(--ds-muted)'}}>
            <div style={{width:8,height:8,borderRadius:2,background:c,border:'1px solid var(--ds-border)'}}/>
            {l}: <span style={{color:'var(--ds-text)'}}>{v}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function PhaseRow({ phase, current, done }) {
  const isDone = done || current > phase.index
  const isRunning = !done && current === phase.index
  return (
    <div style={{display:'flex',alignItems:'center',gap:10,padding:'7px 0',
      borderBottom:'1px solid rgba(255,255,255,0.03)'}}>
      <i className={`ti ${phase.icon}`} style={{
        fontSize:14, width:18, textAlign:'center',
        color: isDone?'var(--ds-safe)': isRunning?'var(--ds-accent)':'var(--ds-border)'
      }} />
      <span style={{flex:1,fontSize:12,fontFamily:'var(--font-mono)',
        color: isDone?'var(--ds-text)': isRunning?'var(--ds-accent)':'var(--ds-muted)'}}>
        {phase.name}
      </span>
      <span style={{fontSize:11,fontFamily:'var(--font-mono)',
        color: isDone?'var(--ds-safe)': isRunning?'var(--ds-accent)':'var(--ds-border)'}}>
        {isDone?'✓':isRunning?'…':'—'}
      </span>
    </div>
  )
}

function FileRow({ file, selected, onToggle }) {
  const tagStyle = (cat) => {
    const map = {
      temp:{bg:'rgba(255,77,109,.15)',c:'var(--ds-danger)'},
      log:{bg:'rgba(78,168,255,.15)',c:'var(--ds-info)'},
      cache:{bg:'rgba(184,170,255,.15)',c:'#b8aaff'},
      ds_store:{bg:'rgba(255,179,71,.15)',c:'var(--ds-warn)'},
      crash:{bg:'rgba(255,77,109,.15)',c:'var(--ds-danger)'},
      duplicate:{bg:'rgba(255,179,71,.15)',c:'var(--ds-warn)'},
      large:{bg:'rgba(0,229,160,.15)',c:'var(--ds-safe)'},
    }
    return map[cat]||{bg:'rgba(255,255,255,.08)',c:'var(--ds-muted)'}
  }
  const t = tagStyle(file.category)
  return (
    <div onClick={()=>onToggle(file.path)}
      style={{display:'flex',alignItems:'center',gap:10,padding:'8px 16px',
        borderBottom:'1px solid rgba(255,255,255,0.03)',cursor:'pointer',
        background: selected?'rgba(200,255,0,0.04)':'transparent',
        transition:'background .1s'}}>
      <input type="checkbox" readOnly checked={selected}
        onClick={e=>e.stopPropagation()}
        style={{width:14,height:14,accentColor:'var(--ds-accent)',cursor:'pointer'}} />
      <i className={`ti ${CAT_ICONS[file.category]||'ti-file'}`}
        style={{fontSize:14,color:'var(--ds-muted)',width:18,textAlign:'center'}} />
      <div style={{flex:1,overflow:'hidden',minWidth:0}}>
        <div style={{fontFamily:'var(--font-mono)',fontSize:12,
          whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{file.name}</div>
        <div style={{fontFamily:'var(--font-mono)',fontSize:10,color:'var(--ds-muted)',
          whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{file.dir}</div>
      </div>
      <div style={{fontFamily:'var(--font-mono)',fontSize:12,
        color:'var(--ds-muted)',minWidth:64,textAlign:'right'}}>{file.size_hr}</div>
      <span style={{fontSize:9,padding:'2px 7px',borderRadius:10,
        background:t.bg,color:t.c,fontFamily:'var(--font-mono)',whiteSpace:'nowrap'}}>
        {CAT_LABELS[file.category]||file.category}
      </span>
    </div>
  )
}

// ── main app ──────────────────────────────────────────────────────────────────
const PHASES_META = [
  {index:0,name:'Indexing file system',icon:'ti-database'},
  {index:1,name:'Scanning temp directories',icon:'ti-folder'},
  {index:2,name:'Finding duplicate files',icon:'ti-copy'},
  {index:3,name:'Analyzing app caches',icon:'ti-app-window'},
  {index:4,name:'Checking log files',icon:'ti-file-text'},
  {index:5,name:'Scoring & categorizing',icon:'ti-chart-bar'},
  {index:6,name:'Building results',icon:'ti-list'},
  {index:7,name:'Complete',icon:'ti-check'},
]

export default function App() {
  const [tab, setTab] = useState('overview')
  const [disk, setDisk] = useState(null)
  const [sysInfo, setSysInfo] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [scanDone, setScanDone] = useState(false)
  const [phaseIdx, setPhaseIdx] = useState(-1)
  const [scanPct, setScanPct] = useState(0)
  const [summary, setSummary] = useState(null)
  const [files, setFiles] = useState([])
  const [selected, setSelected] = useState(new Set())
  const [log, setLog] = useState('Ready — click Deep Scan to analyze this machine')
  const [scanRoot, setScanRoot] = useState('~')
  const [cleaning, setCleaning] = useState(false)
  const [cleanResult, setCleanResult] = useState(null)
  const esRef = useRef(null)

  useEffect(()=>{
    fetch(`${API}/api/disk`).then(r=>r.json()).then(setDisk).catch(()=>{})
    fetch(`${API}/api/system`).then(r=>r.json()).then(setSysInfo).catch(()=>{})
  },[])

  const startScan = useCallback(()=>{
    if (scanning) return
    setScanning(true); setScanDone(false); setPhaseIdx(0)
    setScanPct(0); setSummary(null); setFiles([]); setSelected(new Set())
    setCleanResult(null); setLog('Connecting to scanner...')

    if (esRef.current) esRef.current.close()
    const url = `${API}/api/scan/stream?root=${encodeURIComponent(scanRoot)}`
    const es = new EventSource(url)
    esRef.current = es

    es.addEventListener('phase', e=>{
      const d = JSON.parse(e.data)
      setPhaseIdx(d.phase); setScanPct(d.pct)
      setLog(d.name + (d.pct < 100 ? ` — ${d.pct}%` : ''))
    })
    es.addEventListener('summary', e=>{
      const d = JSON.parse(e.data); setSummary(d)
      setLog(`Found ${d.total_files} items — ${d.total_size_hr} of junk`)
    })
    es.addEventListener('files', e=>{
      const d = JSON.parse(e.data)
      setFiles(prev=>[...prev, ...d.items])
    })
    es.addEventListener('done', ()=>{
      setScanning(false); setScanDone(true); setScanPct(100)
      es.close(); setLog('Scan complete. Select files and click Clean Selected.')
      fetch(`${API}/api/disk`).then(r=>r.json()).then(setDisk).catch(()=>{})
    })
    es.onerror = ()=>{
      setScanning(false); es.close()
      setLog('Scan error — check backend connection')
    }
  },[scanning, scanRoot])

  const cleanSelected = async () => {
    if (!selected.size) { setLog('Select files first'); return }
    setCleaning(true); setLog(`Deleting ${selected.size} files...`)
    try {
      const res = await fetch(`${API}/api/files`, {
        method:'DELETE',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify([...selected])
      })
      const data = await res.json()
      setCleanResult(data)
      setFiles(prev=>prev.filter(f=>!selected.has(f.path)))
      setSelected(new Set())
      setLog(`Cleaned ${data.freed_hr} freed — ${data.results.filter(r=>r.ok).length} files removed`)
      fetch(`${API}/api/disk`).then(r=>r.json()).then(setDisk).catch(()=>{})
    } catch(e) {
      setLog('Delete failed: '+e.message)
    }
    setCleaning(false)
  }

  const toggleFile = (path) => {
    setSelected(prev=>{
      const n = new Set(prev)
      n.has(path)?n.delete(path):n.add(path)
      return n
    })
  }

  const selectAll = (subset) => {
    setSelected(new Set(subset.map(f=>f.path)))
  }

  // filtered views
  const byCategory = (cat) => files.filter(f=>f.category===cat)
  const junkFiles = files.filter(f=>['temp','log','ds_store','crash'].includes(f.category))
  const dupFiles = byCategory('duplicate')
  const cacheFiles = byCategory('cache')
  const largeFiles = files.filter(f=>f.size > 50*1024*1024).sort((a,b)=>b.size-a.size)

  const NAV = [
    {id:'overview', label:'Overview', icon:'ti-layout-dashboard'},
    {id:'scanner',  label:'Deep Scan', icon:'ti-radar', badge: scanDone?summary?.total_files:null},
    {id:'heavy',    label:'Heavy Files', icon:'ti-files', badge: scanDone?largeFiles.length:null},
    {id:'dupes',    label:'Duplicates', icon:'ti-copy',   badge: scanDone?dupFiles.length:null},
    {id:'cache',    label:'App Cache',  icon:'ti-database',badge: scanDone?cacheFiles.length:null},
    {id:'junk',     label:'Junk & Temp',icon:'ti-trash',  badge: scanDone?junkFiles.length:null},
  ]
  const PAGE_TITLE = {overview:'Storage Overview',scanner:'Deep Scan',
    heavy:'Heavy Files',dupes:'Duplicates',cache:'App Cache',junk:'Junk & Temp'}

  const renderContent = () => {
    if (tab === 'overview') return (
      <div style={{display:'flex',flexDirection:'column',gap:16,animation:'fadeIn .3s ease'}}>
        <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:12}}>
          <StatCard label="Junk Found" value={summary?summary.total_size_hr:'—'}
            sub={summary?`${summary.total_files} items`:'run a scan first'} color="var(--ds-accent)" />
          <StatCard label="Disk Used" value={disk?disk.used_hr:'—'}
            sub={disk?`${disk.used_pct}% of ${disk.total_hr}`:''} color="var(--ds-danger)" />
          <StatCard label="Duplicates" value={scanDone?dupFiles.length:'—'}
            sub={scanDone?fmt(dupFiles.reduce((s,f)=>s+f.size,0))+' wasted':'awaiting scan'}
            color="var(--ds-warn)" />
          <StatCard label="Free Space" value={disk?disk.free_hr:'—'}
            sub={disk?`of ${disk.total_hr} total`:''} color="var(--ds-safe)" />
        </div>

        <div style={{display:'grid',gridTemplateColumns:'1fr 1.4fr',gap:14}}>
          <div style={{background:'var(--ds-card)',border:'1px solid var(--ds-border)',borderRadius:10,overflow:'hidden'}}>
            <div style={{display:'flex',alignItems:'center',gap:8,padding:'12px 16px',borderBottom:'1px solid var(--ds-border)'}}>
              <i className="ti ti-chart-donut" style={{fontSize:15}} />
              <span style={{fontSize:13,fontWeight:700,flex:1}}>Disk Usage</span>
              {sysInfo && <span style={{fontSize:10,fontFamily:'var(--font-mono)',color:'var(--ds-muted)'}}>{sysInfo.os}</span>}
            </div>
            <div style={{padding:'16px'}}>
              <DiskBar disk={disk} />
              {sysInfo && (
                <div style={{marginTop:14,display:'flex',flexDirection:'column',gap:5}}>
                  {[['Host',sysInfo.hostname],['OS',sysInfo.os],['Arch',sysInfo.machine],['Python',sysInfo.python]].map(([k,v])=>(
                    <div key={k} style={{display:'flex',justifyContent:'space-between',
                      fontSize:11,fontFamily:'var(--font-mono)',borderBottom:'1px solid rgba(255,255,255,0.04)',paddingBottom:4}}>
                      <span style={{color:'var(--ds-muted)'}}>{k}</span>
                      <span style={{color:'var(--ds-text)'}}>{v}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div style={{background:'var(--ds-card)',border:'1px solid var(--ds-border)',borderRadius:10,overflow:'hidden'}}>
            <div style={{display:'flex',alignItems:'center',gap:8,padding:'12px 16px',borderBottom:'1px solid var(--ds-border)'}}>
              <i className="ti ti-category" style={{fontSize:15}} />
              <span style={{fontSize:13,fontWeight:700,flex:1}}>Junk Breakdown</span>
            </div>
            <div>
              {summary ? Object.entries(summary.categories).map(([cat,info])=>{
                const total = summary.total_size||1
                const w = Math.round(info.size/total*100)
                const col = CAT_COLORS[cat]||'var(--ds-muted)'
                return (
                  <div key={cat} style={{display:'flex',alignItems:'center',gap:10,
                    padding:'9px 16px',borderBottom:'1px solid rgba(255,255,255,0.03)',cursor:'pointer'}}
                    onClick={()=>{ setTab(cat==='duplicate'?'dupes':cat==='cache'?'cache':cat==='large'?'heavy':'junk') }}>
                    <div style={{width:9,height:9,borderRadius:'50%',background:col,flexShrink:0}} />
                    <div style={{flex:1,fontSize:13}}>{CAT_LABELS[cat]||cat}</div>
                    <div style={{width:80,height:4,background:'var(--ds-border)',borderRadius:2,overflow:'hidden'}}>
                      <div style={{width:w+'%',height:4,background:col,borderRadius:2,transition:'width 1.4s ease'}} />
                    </div>
                    <div style={{fontSize:11,fontFamily:'var(--font-mono)',color:'var(--ds-muted)',minWidth:56,textAlign:'right'}}>
                      {info.size_hr}
                    </div>
                  </div>
                )
              }) : (
                <div style={{padding:'40px 20px',textAlign:'center',
                  color:'var(--ds-muted)',fontSize:13,fontFamily:'var(--font-mono)'}}>
                  Run a Deep Scan to see breakdown
                </div>
              )}
            </div>
          </div>
        </div>

        <div style={{background:'var(--ds-card)',border:'1px solid var(--ds-border)',borderRadius:10,padding:'16px'}}>
          <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:12}}>
            <i className="ti ti-radar" style={{fontSize:15}} />
            <span style={{fontSize:13,fontWeight:700,flex:1}}>Scan Settings</span>
          </div>
          <div style={{display:'flex',gap:10,alignItems:'center'}}>
            <input value={scanRoot} onChange={e=>setScanRoot(e.target.value)}
              placeholder="Path to scan (e.g. ~ or /tmp)"
              style={{flex:1,background:'var(--ds-surface)',border:'1px solid var(--ds-border)',
                borderRadius:8,padding:'8px 12px',color:'var(--ds-text)',
                fontFamily:'var(--font-mono)',fontSize:13,outline:'none'}} />
            <button onClick={startScan} disabled={scanning}
              style={{padding:'8px 20px',background:'var(--ds-accent)',color:'#0a0a0b',
                border:'none',borderRadius:8,fontWeight:700,cursor:scanning?'not-allowed':'pointer',
                fontFamily:'var(--font-head)',fontSize:13,opacity:scanning?0.5:1}}>
              {scanning?'Scanning…':'Start Scan'}
            </button>
          </div>
        </div>
      </div>
    )

    if (tab === 'scanner') return (
      <div style={{display:'flex',flexDirection:'column',gap:14,animation:'fadeIn .3s ease'}}>
        <div style={{background:'var(--ds-card)',border:'1px solid var(--ds-border)',borderRadius:10,overflow:'hidden'}}>
          <div style={{display:'flex',alignItems:'center',gap:8,padding:'12px 16px',borderBottom:'1px solid var(--ds-border)'}}>
            <i className="ti ti-radar" style={{fontSize:15}} />
            <span style={{fontSize:13,fontWeight:700,flex:1}}>Scan Progress</span>
            <span style={{fontSize:10,fontFamily:'var(--font-mono)',color:scanDone?'var(--ds-safe)':'var(--ds-muted)'}}>
              {scanPct}%
            </span>
          </div>
          <div style={{padding:'16px'}}>
            <div style={{height:6,background:'var(--ds-border)',borderRadius:3,marginBottom:14,overflow:'hidden'}}>
              <div style={{height:6,borderRadius:3,background:'var(--ds-accent)',
                width:scanPct+'%',transition:'width .3s ease'}} />
            </div>
            {PHASES_META.map(p=>(
              <PhaseRow key={p.index} phase={p} current={phaseIdx} done={scanDone} />
            ))}
          </div>
        </div>

        {scanDone && files.length > 0 && (
          <div style={{background:'var(--ds-card)',border:'1px solid var(--ds-border)',borderRadius:10,overflow:'hidden'}}>
            <div style={{display:'flex',alignItems:'center',gap:8,padding:'12px 16px',borderBottom:'1px solid var(--ds-border)'}}>
              <i className="ti ti-files" style={{fontSize:15}} />
              <span style={{fontSize:13,fontWeight:700,flex:1}}>All Detected Items</span>
              <span style={{fontSize:10,fontFamily:'var(--font-mono)',color:'var(--ds-muted)'}}>{files.length} files</span>
              <button onClick={()=>selectAll(files)} style={{fontSize:11,padding:'3px 10px',
                background:'transparent',border:'1px solid var(--ds-border)',borderRadius:6,
                color:'var(--ds-muted)',cursor:'pointer',fontFamily:'var(--font-mono)'}}>Select All</button>
            </div>
            <div style={{maxHeight:380,overflowY:'auto'}}>
              {files.slice(0,200).map(f=>(
                <FileRow key={f.path} file={f} selected={selected.has(f.path)} onToggle={toggleFile} />
              ))}
            </div>
          </div>
        )}

        {!scanning && !scanDone && (
          <div style={{textAlign:'center',padding:'40px 0',
            color:'var(--ds-muted)',fontSize:13,fontFamily:'var(--font-mono)'}}>
            Press Deep Scan in the toolbar to start
          </div>
        )}
      </div>
    )

    const renderFileTab = (subset, title, icon) => (
      <div style={{background:'var(--ds-card)',border:'1px solid var(--ds-border)',borderRadius:10,overflow:'hidden',animation:'fadeIn .3s ease'}}>
        <div style={{display:'flex',alignItems:'center',gap:8,padding:'12px 16px',borderBottom:'1px solid var(--ds-border)'}}>
          <i className={`ti ${icon}`} style={{fontSize:15}} />
          <span style={{fontSize:13,fontWeight:700,flex:1}}>{title}</span>
          <span style={{fontSize:10,fontFamily:'var(--font-mono)',color:'var(--ds-muted)'}}>{subset.length} items</span>
          {subset.length>0 && <button onClick={()=>selectAll(subset)}
            style={{fontSize:11,padding:'3px 10px',background:'transparent',
              border:'1px solid var(--ds-border)',borderRadius:6,color:'var(--ds-muted)',
              cursor:'pointer',fontFamily:'var(--font-mono)'}}>Select All</button>}
        </div>
        {subset.length===0 ? (
          <div style={{padding:'40px 20px',textAlign:'center',
            color:'var(--ds-muted)',fontSize:13,fontFamily:'var(--font-mono)'}}>
            {scanDone?'None found':'Run a Deep Scan first'}
          </div>
        ) : (
          <div style={{maxHeight:500,overflowY:'auto'}}>
            {subset.map(f=>(
              <FileRow key={f.path} file={f} selected={selected.has(f.path)} onToggle={toggleFile} />
            ))}
          </div>
        )}
      </div>
    )

    if (tab==='heavy')  return renderFileTab(largeFiles,'Files over 50 MB','ti-file-analytics')
    if (tab==='dupes')  return renderFileTab(dupFiles,'Duplicate Files (by hash)','ti-copy')
    if (tab==='cache')  return renderFileTab(cacheFiles,'Application Caches','ti-database')
    if (tab==='junk')   return renderFileTab(junkFiles,'Junk & Temp Files','ti-trash')
  }

  return (
    <div style={{display:'flex',height:'100vh',overflow:'hidden'}}>
      {/* sidebar */}
      <aside style={{width:220,minWidth:220,background:'var(--ds-surface)',
        borderRight:'1px solid var(--ds-border)',display:'flex',flexDirection:'column'}}>
        <div style={{padding:'20px 18px 14px',borderBottom:'1px solid var(--ds-border)'}}>
          <div style={{fontSize:18,fontWeight:700,letterSpacing:'-0.5px'}}>
            DIOR<span style={{color:'var(--ds-accent)'}}>SORT</span>
          </div>
          <div style={{fontSize:10,color:'var(--ds-muted)',fontFamily:'var(--font-mono)',
            letterSpacing:'2px',marginTop:2}}>STORAGE ENGINE v2.1</div>
        </div>

        <nav style={{flex:1,padding:'12px 10px',display:'flex',flexDirection:'column',gap:2}}>
          {NAV.map(n=>(
            <button key={n.id} onClick={()=>setTab(n.id)}
              style={{display:'flex',alignItems:'center',gap:10,padding:'9px 10px',
                borderRadius:8,cursor:'pointer',fontSize:13,
                color: tab===n.id?'var(--ds-accent)':'var(--ds-muted)',
                background: tab===n.id?'var(--ds-card)':'transparent',
                border: tab===n.id?'1px solid var(--ds-border)':'1px solid transparent',
                fontFamily:'var(--font-head)',width:'100%',textAlign:'left',transition:'all .15s'}}>
              <i className={`ti ${n.icon}`} style={{fontSize:16,width:18}} />
              <span style={{flex:1}}>{n.label}</span>
              {n.badge!=null && (
                <span style={{background:'var(--ds-danger)',color:'#fff',fontSize:10,
                  padding:'1px 6px',borderRadius:20,fontFamily:'var(--font-mono)'}}>
                  {n.badge}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div style={{padding:'14px 12px',borderTop:'1px solid var(--ds-border)'}}>
          <div style={{display:'flex',justifyContent:'space-between',
            fontSize:11,color:'var(--ds-muted)',fontFamily:'var(--font-mono)',marginBottom:5}}>
            <span>C:\ Drive</span><span>{disk?.used_pct||0}%</span>
          </div>
          <div style={{height:4,background:'var(--ds-border)',borderRadius:2,overflow:'hidden'}}>
            <div style={{height:4,borderRadius:2,
              background:'linear-gradient(90deg,var(--ds-accent2),var(--ds-accent))',
              width:(disk?.used_pct||0)+'%',transition:'width 1.2s ease'}} />
          </div>
          <div style={{fontSize:11,color:'var(--ds-muted)',fontFamily:'var(--font-mono)',marginTop:5}}>
            {disk?`${disk.total_hr} total`:'connecting…'}
          </div>
        </div>
      </aside>

      {/* main */}
      <div style={{flex:1,display:'flex',flexDirection:'column',overflow:'hidden'}}>
        <div style={{display:'flex',alignItems:'center',gap:12,padding:'16px 22px',
          borderBottom:'1px solid var(--ds-border)',background:'var(--ds-surface)'}}>
          <div style={{fontSize:17,fontWeight:700,flex:1}}>{PAGE_TITLE[tab]}</div>
          <div style={{width:8,height:8,borderRadius:'50%',
            background: scanning?'var(--ds-accent)':scanDone?'var(--ds-safe)':'var(--ds-muted)',
            animation: scanning?'pulse 1s infinite':'none',
            boxShadow: scanning?'0 0 6px var(--ds-accent)':'none'}} />
          <span style={{fontSize:12,fontFamily:'var(--font-mono)',color:'var(--ds-muted)'}}>
            {scanning?'scanning':scanDone?'complete':'idle'}
          </span>
          <button onClick={startScan} disabled={scanning}
            style={{display:'flex',alignItems:'center',gap:7,padding:'8px 18px',
              background:'var(--ds-accent)',color:'#0a0a0b',border:'none',borderRadius:8,
              fontSize:13,fontWeight:700,cursor:scanning?'not-allowed':'pointer',
              fontFamily:'var(--font-head)',opacity:scanning?0.5:1,transition:'opacity .15s'}}>
            <i className="ti ti-radar" />
            {scanning?'Scanning…':'Deep Scan'}
          </button>
          <button onClick={cleanSelected} disabled={!selected.size||cleaning}
            style={{display:'flex',alignItems:'center',gap:7,padding:'8px 18px',
              background:'transparent',color:'var(--ds-danger)',
              border:'1px solid var(--ds-danger)',borderRadius:8,fontSize:13,fontWeight:700,
              cursor:!selected.size||cleaning?'not-allowed':'pointer',
              fontFamily:'var(--font-head)',opacity:!selected.size?0.4:1,transition:'all .15s'}}>
            <i className="ti ti-sparkles" />
            {cleaning?'Cleaning…':`Clean (${selected.size})`}
          </button>
        </div>

        <div style={{flex:1,overflowY:'auto',padding:'20px 22px',display:'flex',flexDirection:'column',gap:16}}>
          {cleanResult && (
            <div style={{background:'rgba(0,229,160,0.08)',border:'1px solid rgba(0,229,160,0.3)',
              borderRadius:10,padding:'12px 16px',display:'flex',alignItems:'center',gap:10,
              animation:'fadeIn .3s ease'}}>
              <i className="ti ti-check" style={{color:'var(--ds-safe)',fontSize:16}} />
              <span style={{fontSize:13,fontFamily:'var(--font-mono)',color:'var(--ds-safe)'}}>
                Cleaned {cleanResult.freed_hr} — {cleanResult.results.filter(r=>r.ok).length} files removed successfully
              </span>
              <button onClick={()=>setCleanResult(null)}
                style={{marginLeft:'auto',background:'transparent',border:'none',
                  color:'var(--ds-muted)',cursor:'pointer',fontSize:16}}>
                <i className="ti ti-x" />
              </button>
            </div>
          )}
          {renderContent()}
        </div>

        <div style={{padding:'8px 22px',borderTop:'1px solid var(--ds-border)',
          background:'var(--ds-surface)',display:'flex',alignItems:'center',gap:8}}>
          <span style={{fontSize:11,fontFamily:'var(--font-mono)',color:'var(--ds-accent)'}}>›</span>
          <span style={{fontSize:11,fontFamily:'var(--font-mono)',color:'var(--ds-muted)',flex:1}}>{log}</span>
          {selected.size > 0 && (
            <span style={{fontSize:11,fontFamily:'var(--font-mono)',color:'var(--ds-warn)'}}>
              {selected.size} selected — {fmt(files.filter(f=>selected.has(f.path)).reduce((s,f)=>s+f.size,0))} queued
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
