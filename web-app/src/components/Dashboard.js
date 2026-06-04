"use client";
import React, { useRef, useMemo, useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
  LineChart, Line, Legend, ReferenceLine, ComposedChart, ErrorBar,
  AreaChart, Area, ReferenceArea,
} from 'recharts';
import { Download } from 'lucide-react';
import { exportChart } from '@/utils/exportChart';
import Table from '@/components/Table';

// === Constants ===

const GEN_COLORS = ['#60a5fa', '#34d399', '#fbbf24', '#f87171', '#a78bfa', '#fb923c', '#2dd4bf', '#e879f9'];

const TOOLTIP_STYLE = {
  contentStyle: { background: 'var(--tooltip-bg)', border: '1px solid var(--tooltip-border)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '12px' },
  itemStyle: { color: 'var(--text-primary)' },
  labelStyle: { color: 'var(--text-secondary)' },
};
const TICK = { fill: 'var(--text-secondary)', fontSize: 11 };
const GRID_PROPS = { strokeDasharray: '3 3', stroke: 'var(--grid-stroke)', vertical: false };
const MARGIN = { top: 10, right: 20, bottom: 24, left: 10 };

// === Math ===

function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null; }
function stddev(arr) {
  if (arr.length < 2) return 0;
  const m = avg(arr);
  return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / (arr.length - 1));
}
function semVal(arr) { return arr.length > 1 ? stddev(arr) / Math.sqrt(arr.length) : 0; }

function welchT(a, b) {
  if (a.length < 2 || b.length < 2) return null;
  const mA = avg(a), mB = avg(b);
  const vA = a.reduce((s, v) => s + (v - mA) ** 2, 0) / (a.length - 1);
  const vB = b.reduce((s, v) => s + (v - mB) ** 2, 0) / (b.length - 1);
  const seA = vA / a.length, seB = vB / b.length;
  const t = (mA - mB) / Math.sqrt(seA + seB);
  const df = (seA + seB) ** 2 / (seA ** 2 / (a.length - 1) + seB ** 2 / (b.length - 1));
  const p = 2 * (1 - normCDF(Math.abs(t)));
  return { t: t.toFixed(3), df: df.toFixed(1), p };
}
function normCDF(x) {
  const a1=0.254829592,a2=-0.284496736,a3=1.421413741,a4=-1.453152027,a5=1.061405429,p=0.3275911;
  const sign = x < 0 ? -1 : 1; x = Math.abs(x);
  const t = 1 / (1 + p * x);
  return 0.5 * (1 + sign * (1 - (((((a5*t+a4)*t+a3)*t+a2)*t+a1)*t)*Math.exp(-x*x)));
}
function fmtP(p) { if (p==null) return 'N/A'; if (p<0.001) return '< 0.001'; return p.toFixed(3); }
function fmt2(v) { return v != null ? Number(v).toFixed(2) : '—'; }
function fmt4(v) { return v != null ? Number(v).toFixed(4) : '—'; }

// === Data helpers ===

function computeStats(results) {
  const allTracks = results.flatMap(r => r.trackSummary || []);
  const dIdts = allTracks.map(t => t.mean_dI_dt).filter(v => v != null);
  const m = avg(dIdts);
  const bright = allTracks.reduce((s,t)=>s+(t.n_brightening_intervals||0),0);
  const dim = allTracks.reduce((s,t)=>s+(t.n_dimming_intervals||0),0);
  const stable = allTracks.reduce((s,t)=>s+(t.n_stable_intervals||0),0);
  const total = bright+dim+stable;
  return { trackCount:allTracks.length, meanDIdt:m, sdDIdt:stddev(dIdts), semDIdt:semVal(dIdts),
    bright, dim, stable, total, dIdts,
    brightFrac:total?bright/total:0, dimFrac:total?dim/total:0, stableFrac:total?stable/total:0 };
}

function computeTimeSeries(results, groupKey) {
  if (groupKey) {
    const groups = {};
    results.forEach(r => { const k=r[groupKey]; if(!groups[k]) groups[k]=[]; groups[k].push(r); });
    const gKeys = Object.keys(groups);
    const byTime = {};
    gKeys.forEach(gk => {
      groups[gk].forEach(r => {
        (r.selectedIntervalDf||[]).forEach(iv => {
          if (iv.time_mid_hr==null||iv.dI_dt==null) return;
          const t=iv.time_mid_hr.toFixed(6);
          if(!byTime[t]) byTime[t]={time_hr:iv.time_mid_hr};
          if(!byTime[t][gk+'_v']) byTime[t][gk+'_v']=[];
          byTime[t][gk+'_v'].push(iv.dI_dt);
        });
      });
    });
    return Object.values(byTime).map(row => {
      const out={time_hr:row.time_hr};
      gKeys.forEach(k=>{ const vals=row[k+'_v']||[]; out[k]=vals.length?avg(vals):null; });
      return out;
    }).sort((a,b)=>a.time_hr-b.time_hr);
  }
  const byTime = {};
  results.forEach(r => {
    (r.selectedIntervalDf||[]).forEach(iv => {
      if (iv.time_mid_hr==null||iv.dI_dt==null) return;
      const t=iv.time_mid_hr.toFixed(6);
      if(!byTime[t]) byTime[t]={time_hr:iv.time_mid_hr,vals:[]};
      byTime[t].vals.push(iv.dI_dt);
    });
  });
  return Object.values(byTime).map(g=>({time_hr:g.time_hr,mean_dI_dt:avg(g.vals)})).sort((a,b)=>a.time_hr-b.time_hr);
}

function computeDirectionByTime(intervalDf) {
  const byTime = {};
  (intervalDf||[]).forEach(iv => {
    if (iv.time_mid_hr==null) return;
    const k=iv.time_mid_hr.toFixed(6);
    if(!byTime[k]) byTime[k]={time_hr:iv.time_mid_hr,bright:0,dim:0,stable:0,total:0};
    byTime[k].total++;
    if (iv.phase_class==='brightening') byTime[k].bright++;
    else if (iv.phase_class==='dimming') byTime[k].dim++;
    else if (iv.phase_class==='stable') byTime[k].stable++;
  });
  return Object.values(byTime).map(g=>({
    time_hr:g.time_hr,
    brightening:g.total?g.bright/g.total:0,
    stable:g.total?g.stable/g.total:0,
    dimming:g.total?g.dim/g.total:0,
  })).sort((a,b)=>a.time_hr-b.time_hr);
}

// === Shared UI ===

function KPICard({ title, value, subtitle, color }) {
  return (
    <div className="glass-panel kpi-card">
      <div className="kpi-title">{title}</div>
      <div className="kpi-value" style={color?{color}:{}}>{value}</div>
      {subtitle && <div className="kpi-subtitle">{subtitle}</div>}
    </div>
  );
}

function ChartPanel({ title, chartRef, onExport, children }) {
  return (
    <div className="glass-panel chart-container" ref={chartRef}>
      <div className="chart-header">
        <h3 className="chart-title">{title}</h3>
        {onExport && <button className="btn-export" onClick={onExport}><Download size={14} /> PNG</button>}
      </div>
      {children}
    </div>
  );
}

function SectionTitle({ children }) {
  return <h2 className="results-section-title">{children}</h2>;
}

function NoData({ msg }) {
  return <div style={{textAlign:'center',padding:'48px',color:'var(--text-secondary)'}}>{msg||'No data available.'}</div>;
}

// === Comparison Panel ===

function computeTimeSeriesWithBand(results) {
  // Per-timepoint: mean, mean+SD, mean-SD, mean+SEM, mean-SEM
  const byTime = {};
  results.forEach(r => {
    (r.selectedIntervalDf || []).forEach(iv => {
      if (iv.time_mid_hr == null || iv.dI_dt == null) return;
      const k = iv.time_mid_hr.toFixed(6);
      if (!byTime[k]) byTime[k] = { time_hr: iv.time_mid_hr, vals: [] };
      byTime[k].vals.push(iv.dI_dt);
    });
  });
  return Object.values(byTime).map(g => {
    const m = avg(g.vals);
    const sd = stddev(g.vals);
    const sem = semVal(g.vals);
    return { time_hr: g.time_hr, mean: m, sd_hi: m + sd, sd_lo: m - sd, sem_hi: m + sem, sem_lo: m - sem, n: g.vals.length };
  }).sort((a, b) => a.time_hr - b.time_hr);
}

const TOGGLE_BTN_STYLE = (active, color) => ({
  padding: '4px 14px',
  borderRadius: 20,
  border: `1.5px solid ${color}`,
  background: active ? color : 'transparent',
  color: active ? '#fff' : color,
  fontSize: '0.78rem',
  fontWeight: 600,
  cursor: 'pointer',
  transition: 'all 0.15s',
});

function ComparisonPanel({ statsPerGenotype, timeSeriesData, genotypes }) {
  const [open, setOpen] = useState(true);
  const [showWT, setShowWT] = useState(true);
  const [showKO, setShowKO] = useState(true);
  const ref1 = useRef(null), ref2 = useRef(null);

  // Identify WT / KO by name heuristic (case-insensitive)
  const wtKey = genotypes.find(g => /wt|wild/i.test(g)) || genotypes[0];
  const koKey = genotypes.find(g => /ko|knock|cd147/i.test(g)) || genotypes[1];

  // Per-genotype time-series with SD bands
  const wtSeries = useMemo(() => {
    const idx = genotypes.indexOf(wtKey);
    return idx >= 0 ? timeSeriesData.map(d => ({ time_hr: d.time_hr, mean: d[wtKey] ?? null })) : [];
  }, [timeSeriesData, wtKey, genotypes]);

  const koSeries = useMemo(() => {
    const idx = genotypes.indexOf(koKey);
    return idx >= 0 ? timeSeriesData.map(d => ({ time_hr: d.time_hr, mean: d[koKey] ?? null })) : [];
  }, [timeSeriesData, koKey, genotypes]);

  // Merged time series for overlay
  const overlaySeries = useMemo(() => {
    const times = [...new Set([...wtSeries.map(d => d.time_hr), ...koSeries.map(d => d.time_hr)])].sort((a, b) => a - b);
    const wtMap = Object.fromEntries(wtSeries.map(d => [d.time_hr, d.mean]));
    const koMap = Object.fromEntries(koSeries.map(d => [d.time_hr, d.mean]));
    return times.map(t => ({ time_hr: +t.toFixed(4), [wtKey]: wtMap[t] ?? null, [koKey]: koMap[t] ?? null }));
  }, [wtSeries, koSeries, wtKey, koKey]);

  const wtStats = statsPerGenotype.find(s => s.genotype === wtKey);
  const koStats = statsPerGenotype.find(s => s.genotype === koKey);

  const barData = [
    wtStats && showWT ? { genotype: wtKey, mean: wtStats.meanDIdt != null ? +wtStats.meanDIdt.toFixed(5) : 0, sd: +wtStats.sdDIdt.toFixed(5), tracks: wtStats.trackCount, color: GEN_COLORS[0] } : null,
    koStats && showKO ? { genotype: koKey, mean: koStats.meanDIdt != null ? +koStats.meanDIdt.toFixed(5) : 0, sd: +koStats.sdDIdt.toFixed(5), tracks: koStats.trackCount, color: GEN_COLORS[1] } : null,
  ].filter(Boolean);

  const visibleKeys = [showWT && wtKey, showKO && koKey].filter(Boolean);

  return (
    <div className="glass-panel" style={{ padding: 0, overflow: 'hidden' }}>
      {/* Header */}
      <button
        onClick={() => setOpen(v => !v)}
        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '14px 20px', background: 'none', border: 'none', cursor: 'pointer', borderBottom: open ? '1px solid var(--border-glass)' : 'none' }}
      >
        <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)', flex: 1, textAlign: 'left' }}>
          WT vs CD147KO Comparison
        </span>
        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{open ? '▲ Collapse' : '▼ Expand'}</span>
      </button>

      {open && (
        <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: 20 }}>

          {/* Toggles */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginRight: 4 }}>Show:</span>
            <button style={TOGGLE_BTN_STYLE(showWT, GEN_COLORS[0])} onClick={() => setShowWT(v => !v)}>{wtKey}</button>
            <button style={TOGGLE_BTN_STYLE(showKO, GEN_COLORS[1])} onClick={() => setShowKO(v => !v)}>{koKey}</button>
            <button
              style={TOGGLE_BTN_STYLE(showWT && showKO, '#a78bfa')}
              onClick={() => { setShowWT(true); setShowKO(true); }}
            >Both</button>
          </div>

          {/* Plot 1 — Overlay time-series */}
          {visibleKeys.length > 0 && overlaySeries.length > 0 && (
            <div className="glass-panel chart-container" ref={ref1} style={{ margin: 0 }}>
              <div className="chart-header">
                <h3 className="chart-title">Mean Kinetic Curves Overlay</h3>
                <button className="btn-export" onClick={() => exportChart(ref1.current, 'comparison_overlay.png')}><Download size={14} /> PNG</button>
              </div>
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={overlaySeries} margin={MARGIN}>
                  <CartesianGrid {...GRID_PROPS} />
                  <XAxis dataKey="time_hr" tick={TICK} label={{ value: 'Time (hr)', position: 'insideBottom', offset: -8, fill: 'var(--text-secondary)', fontSize: 11 }} />
                  <YAxis tick={TICK} label={{ value: 'Mean dI/dt', angle: -90, position: 'insideLeft', fill: 'var(--text-secondary)', fontSize: 11 }} />
                  <Tooltip {...TOOLTIP_STYLE} formatter={(v, name) => [v != null ? v.toFixed(5) : '—', name]} />
                  <ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3" />
                  <Legend />
                  {showWT && <Line type="linear" dataKey={wtKey} stroke={GEN_COLORS[0]} strokeWidth={2.5} dot={false} connectNulls={false} />}
                  {showKO && koKey && <Line type="linear" dataKey={koKey} stroke={GEN_COLORS[1]} strokeWidth={2.5} dot={false} connectNulls={false} />}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Plot 2 — Bar comparison with SD */}
          {barData.length > 0 && (
            <div className="glass-panel chart-container" ref={ref2} style={{ margin: 0 }}>
              <div className="chart-header">
                <h3 className="chart-title">Genotype Average Comparison (mean ± SD)</h3>
                <button className="btn-export" onClick={() => exportChart(ref2.current, 'comparison_bar.png')}><Download size={14} /> PNG</button>
              </div>
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={barData} margin={MARGIN}>
                  <CartesianGrid {...GRID_PROPS} />
                  <XAxis dataKey="genotype" tick={TICK} />
                  <YAxis tick={TICK} label={{ value: 'Mean dI/dt', angle: -90, position: 'insideLeft', fill: 'var(--text-secondary)', fontSize: 11 }} />
                  <Tooltip
                    {...TOOLTIP_STYLE}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload;
                      return (
                        <div style={{ ...TOOLTIP_STYLE.contentStyle, padding: '10px 14px', lineHeight: 1.8 }}>
                          <div style={{ fontWeight: 700, marginBottom: 4 }}>{d.genotype}</div>
                          <div>Mean dI/dt: <strong>{d.mean.toFixed(5)}</strong></div>
                          <div>SD: <strong>{d.sd.toFixed(5)}</strong></div>
                          <div>Tracks: <strong>{d.tracks}</strong></div>
                        </div>
                      );
                    }}
                  />
                  <ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3" />
                  <Bar dataKey="mean" name="Mean dI/dt" radius={[4, 4, 0, 0]}>
                    <ErrorBar dataKey="sd" width={8} strokeWidth={2} stroke="rgba(255,255,255,0.5)" />
                    {barData.map((e, i) => <Cell key={i} fill={e.color} fillOpacity={0.85} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              {/* n summary */}
              <div style={{ display: 'flex', gap: 24, padding: '8px 20px 16px', flexWrap: 'wrap' }}>
                {barData.map(d => (
                  <div key={d.genotype} style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                    <span style={{ color: d.color, fontWeight: 700 }}>{d.genotype}</span>: n={d.tracks} tracks, mean={d.mean.toFixed(5)}, SD={d.sd.toFixed(5)}
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      )}
    </div>
  );
}

// === Level 1 — Experiment Summary ===

function ExperimentView({ results }) {
  const genotypes = useMemo(()=>[...new Set(results.map(r=>r.condition))],[results]);
  const statsPerGenotype = useMemo(()=>
    genotypes.map((g,i)=>({genotype:g,color:GEN_COLORS[i%GEN_COLORS.length],...computeStats(results.filter(r=>r.condition===g))})),
    [results,genotypes]);

  const comparisonData = statsPerGenotype.map(s=>({genotype:s.genotype,mean:s.meanDIdt!=null?+s.meanDIdt.toFixed(5):0,errorVal:+s.semDIdt.toFixed(5),color:s.color}));
  const directionData = statsPerGenotype.map(s=>({genotype:s.genotype,Brightening:+(s.brightFrac*100).toFixed(1),Stable:+(s.stableFrac*100).toFixed(1),Dimming:+(s.dimFrac*100).toFixed(1)}));
  const timeSeriesData = useMemo(()=>computeTimeSeries(results,'condition'),[results]);
  const pResult = useMemo(()=>{
    if (genotypes.length<2) return null;
    const [gA,gB]=genotypes;
    const dA=statsPerGenotype.find(s=>s.genotype===gA)?.dIdts||[];
    const dB=statsPerGenotype.find(s=>s.genotype===gB)?.dIdts||[];
    return welchT(dA,dB);
  },[statsPerGenotype,genotypes]);

  const ref1=useRef(null),ref2=useRef(null),ref3=useRef(null);

  return (
    <div className="results-view">
      <SectionTitle>Experiment Summary</SectionTitle>
      <div className="kpi-grid">
        {statsPerGenotype.map(s=>(
          <React.Fragment key={s.genotype}>
            <KPICard title={`${s.genotype} — Mean dI/dt`} value={fmt4(s.meanDIdt)} subtitle={`SD ${fmt4(s.sdDIdt)}`} color={s.color} />
            <KPICard title={`${s.genotype} — Tracks`} value={s.trackCount} />
            <KPICard title={`${s.genotype} — Brightening`} value={`${(s.brightFrac*100).toFixed(1)}%`} color="var(--accent-green)" />
          </React.Fragment>
        ))}
        {pResult && <KPICard title="p-value (Welch's t-test)" value={fmtP(pResult.p)} subtitle={`t=${pResult.t}, df=${pResult.df}`} color={pResult.p<0.05?'var(--accent-green)':'var(--text-secondary)'} />}
      </div>

      <ChartPanel title="Mean dI/dt per Genotype (mean ± SEM)" chartRef={ref1} onExport={()=>exportChart(ref1.current,'experiment_mean_dIdt.png')}>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={comparisonData} margin={MARGIN}>
            <CartesianGrid {...GRID_PROPS}/><XAxis dataKey="genotype" tick={TICK}/><YAxis tick={TICK}/>
            <Tooltip {...TOOLTIP_STYLE}/><ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3"/>
            <Bar dataKey="mean" name="Mean dI/dt" radius={[4,4,0,0]}>
              <ErrorBar dataKey="errorVal" width={6} strokeWidth={2} stroke="rgba(255,255,255,0.4)"/>
              {comparisonData.map((e,i)=><Cell key={i} fill={e.color} fillOpacity={0.85}/>)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartPanel>

      <ChartPanel title="Direction Fraction per Genotype" chartRef={ref2} onExport={()=>exportChart(ref2.current,'experiment_direction.png')}>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={directionData} margin={MARGIN}>
            <CartesianGrid {...GRID_PROPS}/><XAxis dataKey="genotype" tick={TICK}/><YAxis tick={TICK} unit="%" domain={[0,100]}/>
            <Tooltip {...TOOLTIP_STYLE}/><Legend/>
            <Bar dataKey="Brightening" stackId="a" fill="var(--accent-green)" fillOpacity={0.85}/>
            <Bar dataKey="Stable" stackId="a" fill="var(--text-secondary)" fillOpacity={0.4}/>
            <Bar dataKey="Dimming" stackId="a" fill="var(--accent-red)" fillOpacity={0.85} radius={[4,4,0,0]}/>
          </BarChart>
        </ResponsiveContainer>
      </ChartPanel>

      {timeSeriesData.length>0&&(
        <ChartPanel title="Mean dI/dt over Time (all genotypes)" chartRef={ref3} onExport={()=>exportChart(ref3.current,'experiment_timeseries.png')}>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={timeSeriesData} margin={MARGIN}>
              <CartesianGrid {...GRID_PROPS}/>
              <XAxis dataKey="time_hr" tick={TICK} label={{value:'Time (hr)',position:'insideBottom',offset:-8,fill:'var(--text-secondary)',fontSize:11}}/>
              <YAxis tick={TICK} label={{value:'Mean dI/dt',angle:-90,position:'insideLeft',fill:'var(--text-secondary)',fontSize:11}}/>
              <Tooltip {...TOOLTIP_STYLE}/><ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3"/><Legend/>
              {genotypes.map((g,i)=><Line key={g} type="linear" dataKey={g} stroke={GEN_COLORS[i%GEN_COLORS.length]} strokeWidth={2} dot={false} connectNulls={false}/>)}
            </LineChart>
          </ResponsiveContainer>
        </ChartPanel>
      )}

      {genotypes.length >= 2 && (
        <ComparisonPanel
          statsPerGenotype={statsPerGenotype}
          timeSeriesData={timeSeriesData}
          genotypes={genotypes}
        />
      )}
    </div>
  );
}

// === Level 2 — Genotype Summary ===

function GenotypeView({ results, selection }) {
  const genotypeLabel = selection.label;
  const filtered = useMemo(()=>results.filter(r=>r.condition===genotypeLabel),[results,genotypeLabel]);
  const stats = useMemo(()=>computeStats(filtered),[filtered]);
  const replicates = useMemo(()=>[...new Set(filtered.map(r=>r.replicate))].sort(),[filtered]);
  const repStats = useMemo(()=>replicates.map((rep,i)=>({replicate:rep,color:GEN_COLORS[i%GEN_COLORS.length],...computeStats(filtered.filter(r=>r.replicate===rep))})),[filtered,replicates]);
  const repBarData = repStats.map(s=>({replicate:s.replicate,mean:s.meanDIdt!=null?+s.meanDIdt.toFixed(5):0}));
  const timeSeriesData = useMemo(()=>computeTimeSeries(filtered),[filtered]);
  const ref1=useRef(null),ref2=useRef(null);

  return (
    <div className="results-view">
      <SectionTitle>{genotypeLabel} — Genotype Summary</SectionTitle>
      <div className="kpi-grid">
        <KPICard title="Replicates" value={replicates.length}/>
        <KPICard title="Fields Analyzed" value={filtered.length}/>
        <KPICard title="Total Tracks" value={stats.trackCount}/>
        <KPICard title="Mean dI/dt" value={fmt4(stats.meanDIdt)} subtitle={`± ${fmt4(stats.semDIdt)} SEM`}/>
        <KPICard title="Brightening" value={`${(stats.brightFrac*100).toFixed(1)}%`} color="var(--accent-green)"/>
        <KPICard title="Dimming" value={`${(stats.dimFrac*100).toFixed(1)}%`} color="var(--accent-red)"/>
      </div>

      <SectionTitle>Replicates</SectionTitle>
      <div className="rep-card-grid">
        {repStats.map(s=>(
          <div key={s.replicate} className="glass-panel rep-card">
            <div className="rep-card-title" style={{color:s.color}}>{s.replicate}</div>
            <div className="rep-card-stat"><span>Tracks</span><strong>{s.trackCount}</strong></div>
            <div className="rep-card-stat"><span>Mean dI/dt</span><strong>{fmt4(s.meanDIdt)}</strong></div>
            <div className="rep-card-stat"><span>Brightening</span><strong style={{color:'var(--accent-green)'}}>{(s.brightFrac*100).toFixed(1)}%</strong></div>
            <div className="rep-card-stat"><span>Dimming</span><strong style={{color:'var(--accent-red)'}}>{(s.dimFrac*100).toFixed(1)}%</strong></div>
          </div>
        ))}
      </div>

      <ChartPanel title="Mean dI/dt per Replicate" chartRef={ref1} onExport={()=>exportChart(ref1.current,'genotype_replicates.png')}>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={repBarData} margin={MARGIN}>
            <CartesianGrid {...GRID_PROPS}/><XAxis dataKey="replicate" tick={TICK}/><YAxis tick={TICK}/>
            <Tooltip {...TOOLTIP_STYLE}/><ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3"/>
            <Bar dataKey="mean" name="Mean dI/dt" radius={[4,4,0,0]}>
              {repBarData.map((_,i)=><Cell key={i} fill={GEN_COLORS[i%GEN_COLORS.length]} fillOpacity={0.85}/>)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartPanel>

      {timeSeriesData.length>0&&(
        <ChartPanel title="Mean dI/dt over Time" chartRef={ref2} onExport={()=>exportChart(ref2.current,'genotype_timeseries.png')}>
          <ResponsiveContainer width="100%" height={240}>
            <ComposedChart data={timeSeriesData} margin={MARGIN}>
              <CartesianGrid {...GRID_PROPS}/>
              <XAxis dataKey="time_hr" tick={TICK} label={{value:'Time (hr)',position:'insideBottom',offset:-8,fill:'var(--text-secondary)',fontSize:11}}/>
              <YAxis tick={TICK} label={{value:'Mean dI/dt',angle:-90,position:'insideLeft',fill:'var(--text-secondary)',fontSize:11}}/>
              <Tooltip {...TOOLTIP_STYLE}/><ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3"/>
              <Bar dataKey="mean_dI_dt" name="Mean dI/dt" radius={[2,2,0,0]} barSize={18}>
                {timeSeriesData.map((e,i)=><Cell key={i} fill={e.mean_dI_dt>=0?'var(--accent-green)':'var(--accent-red)'} fillOpacity={0.7}/>)}
              </Bar>
              <Line type="linear" dataKey="mean_dI_dt" stroke={GEN_COLORS[0]} strokeWidth={2} dot={false} legendType="none"/>
            </ComposedChart>
          </ResponsiveContainer>
        </ChartPanel>
      )}
    </div>
  );
}

// === Level 3 — Replicate Summary ===

function ReplicateView({ results, selection }) {
  const { genotypeLabel } = selection;
  const replicateLabel = selection.replicateLabel || selection.label;
  const filtered = useMemo(()=>results.filter(r=>r.condition===genotypeLabel&&r.replicate===replicateLabel),[results,genotypeLabel,replicateLabel]);
  const stats = useMemo(()=>computeStats(filtered),[filtered]);
  const fields = useMemo(()=>[...new Set(filtered.map(r=>r.field||r.name))].sort(),[filtered]);
  const fieldBarData = useMemo(()=>fields.map((f,i)=>{
    const fr=filtered.filter(r=>(r.field||r.name)===f);
    const fs=computeStats(fr);
    return {field:f,mean:fs.meanDIdt!=null?+fs.meanDIdt.toFixed(5):0};
  }),[filtered,fields]);
  const timeByField = useMemo(()=>computeTimeSeries(filtered,'field'),[filtered]);
  const ref1=useRef(null),ref2=useRef(null);

  return (
    <div className="results-view">
      <SectionTitle>{genotypeLabel} / {replicateLabel} — Replicate Summary</SectionTitle>
      <div className="kpi-grid">
        <KPICard title="Fields" value={filtered.length}/>
        <KPICard title="Total Tracks" value={stats.trackCount}/>
        <KPICard title="Mean dI/dt" value={fmt4(stats.meanDIdt)}/>
        <KPICard title="Brightening" value={`${(stats.brightFrac*100).toFixed(1)}%`} color="var(--accent-green)"/>
        <KPICard title="Dimming" value={`${(stats.dimFrac*100).toFixed(1)}%`} color="var(--accent-red)"/>
        <KPICard title="Stable" value={`${(stats.stableFrac*100).toFixed(1)}%`}/>
      </div>

      <ChartPanel title="Mean dI/dt per Field" chartRef={ref1} onExport={()=>exportChart(ref1.current,'replicate_fields.png')}>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={fieldBarData} margin={MARGIN}>
            <CartesianGrid {...GRID_PROPS}/><XAxis dataKey="field" tick={TICK}/><YAxis tick={TICK}/>
            <Tooltip {...TOOLTIP_STYLE}/><ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3"/>
            <Bar dataKey="mean" name="Mean dI/dt" radius={[4,4,0,0]}>
              {fieldBarData.map((_,i)=><Cell key={i} fill={GEN_COLORS[i%GEN_COLORS.length]} fillOpacity={0.85}/>)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartPanel>

      {timeByField.length>0&&(
        <ChartPanel title="Mean dI/dt over Time per Field" chartRef={ref2} onExport={()=>exportChart(ref2.current,'replicate_timeseries.png')}>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={timeByField} margin={MARGIN}>
              <CartesianGrid {...GRID_PROPS}/>
              <XAxis dataKey="time_hr" tick={TICK} label={{value:'Time (hr)',position:'insideBottom',offset:-8,fill:'var(--text-secondary)',fontSize:11}}/>
              <YAxis tick={TICK} label={{value:'Mean dI/dt',angle:-90,position:'insideLeft',fill:'var(--text-secondary)',fontSize:11}}/>
              <Tooltip {...TOOLTIP_STYLE}/><ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3"/><Legend/>
              {fields.map((f,i)=><Line key={f} type="linear" dataKey={f} stroke={GEN_COLORS[i%GEN_COLORS.length]} strokeWidth={2} dot={false} connectNulls={false}/>)}
            </LineChart>
          </ResponsiveContainer>
        </ChartPanel>
      )}
    </div>
  );
}

// === Level 4 — Field Summary ===

const TRACK_COLS = [
  {key:'track_id',label:'Track ID'},
  {key:'track_length_points',label:'Length'},
  {key:'mean_dI_dt',label:'Mean dI/dt',render:r=>fmt4(r.mean_dI_dt)},
  {key:'n_brightening_intervals',label:'Bright'},
  {key:'n_dimming_intervals',label:'Dim'},
  {key:'n_stable_intervals',label:'Stable'},
  {key:'start_mean_r',label:'Start Intensity',render:r=>fmt2(r.start_mean_r)},
  {key:'end_mean_r',label:'End Intensity',render:r=>fmt2(r.end_mean_r)},
  {key:'first_time_hr',label:'Start (hr)',render:r=>fmt2(r.first_time_hr)},
  {key:'last_time_hr',label:'End (hr)',render:r=>fmt2(r.last_time_hr)},
];

function FieldView({ results, selection }) {
  const fieldResult = useMemo(()=>results.find(r=>r.fieldId===selection.fieldId),[results,selection.fieldId]);
  if (!fieldResult) return <NoData msg="No analysis results for this field. Upload an XLSX file and run analysis."/>;

  const stats = useMemo(()=>computeStats([fieldResult]),[fieldResult]);
  const trackBarData = (fieldResult.trackSummary||[]).map(t=>({name:`T${t.track_id}`,dI_dt:t.mean_dI_dt}));
  const directionData = useMemo(()=>computeDirectionByTime(fieldResult.selectedIntervalDf),[fieldResult]);
  const timeSeriesData = useMemo(()=>computeTimeSeries([fieldResult]),[fieldResult]);
  const lifetimeData = useMemo(()=>{
    const lengths=(fieldResult.trackSummary||[]).map(t=>t.track_length_points).filter(v=>v!=null);
    if (!lengths.length) return [];
    const mn=Math.min(...lengths),mx=Math.max(...lengths);
    const bs=Math.max(1,Math.ceil((mx-mn+1)/10));
    const counts={};
    for(let b=mn;b<=mx;b+=bs) counts[b]=0;
    lengths.forEach(l=>{const b=Math.floor((l-mn)/bs)*bs+mn; counts[b]=(counts[b]||0)+1;});
    return Object.entries(counts).map(([bin,count])=>({bin:`${bin}–${Number(bin)+bs-1}`,count}));
  },[fieldResult]);

  const ref1=useRef(null),ref2=useRef(null),ref3=useRef(null),ref4=useRef(null);
  const title=[selection.genotypeLabel,selection.replicateLabel,selection.fieldLabel||selection.label].filter(Boolean).join(' / ');

  return (
    <div className="results-view">
      <SectionTitle>{title} — Field Summary</SectionTitle>
      <div className="kpi-grid">
        <KPICard title="Tracks" value={stats.trackCount}/>
        <KPICard title="Mean dI/dt" value={fmt4(stats.meanDIdt)} subtitle={`SD ${fmt4(stats.sdDIdt)}`}/>
        <KPICard title="Brightening Intervals" value={stats.bright} color="var(--accent-green)"/>
        <KPICard title="Dimming Intervals" value={stats.dim} color="var(--accent-red)"/>
        <KPICard title="Stable Intervals" value={stats.stable}/>
        <KPICard title="Total Intervals" value={stats.total}/>
      </div>

      {directionData.length>0&&(
        <ChartPanel title="Direction Summary (Fraction per Timepoint)" chartRef={ref1} onExport={()=>exportChart(ref1.current,'field_direction.png')}>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={directionData} margin={MARGIN}>
              <CartesianGrid {...GRID_PROPS}/>
              <XAxis dataKey="time_hr" tick={TICK} label={{value:'Time (hr)',position:'insideBottom',offset:-8,fill:'var(--text-secondary)',fontSize:11}}/>
              <YAxis tick={TICK} domain={[0,1]}/><Tooltip {...TOOLTIP_STYLE}/><Legend/>
              <Area type="stepAfter" dataKey="brightening" stackId="1" stroke="var(--accent-green)" fill="var(--accent-green)" fillOpacity={0.6}/>
              <Area type="stepAfter" dataKey="stable" stackId="1" stroke="var(--text-secondary)" fill="var(--text-secondary)" fillOpacity={0.3}/>
              <Area type="stepAfter" dataKey="dimming" stackId="1" stroke="var(--accent-red)" fill="var(--accent-red)" fillOpacity={0.6}/>
            </AreaChart>
          </ResponsiveContainer>
        </ChartPanel>
      )}

      {timeSeriesData.length>0&&(
        <ChartPanel title="Mean dI/dt per Time" chartRef={ref2} onExport={()=>exportChart(ref2.current,'field_timeseries.png')}>
          <ResponsiveContainer width="100%" height={240}>
            <ComposedChart data={timeSeriesData} margin={MARGIN}>
              <CartesianGrid {...GRID_PROPS}/>
              <XAxis dataKey="time_hr" tick={TICK} label={{value:'Time (hr)',position:'insideBottom',offset:-8,fill:'var(--text-secondary)',fontSize:11}}/>
              <YAxis tick={TICK} label={{value:'Mean dI/dt',angle:-90,position:'insideLeft',fill:'var(--text-secondary)',fontSize:11}}/>
              <Tooltip {...TOOLTIP_STYLE}/><ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3"/>
              <Bar dataKey="mean_dI_dt" name="Mean dI/dt" radius={[2,2,0,0]} barSize={18}>
                {timeSeriesData.map((e,i)=><Cell key={i} fill={e.mean_dI_dt>=0?'var(--accent-green)':'var(--accent-red)'} fillOpacity={0.8}/>)}
              </Bar>
              <Line type="linear" dataKey="mean_dI_dt" stroke="var(--text-secondary)" strokeWidth={1.5} dot={false} legendType="none"/>
            </ComposedChart>
          </ResponsiveContainer>
        </ChartPanel>
      )}

      {trackBarData.length>0&&(
        <ChartPanel title={`Mean dI/dt per Track (${trackBarData.length} tracks)`} chartRef={ref3} onExport={()=>exportChart(ref3.current,'field_per_track.png')}>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={trackBarData} margin={MARGIN}>
              <CartesianGrid {...GRID_PROPS}/><XAxis dataKey="name" tick={TICK}/><YAxis tick={TICK}/>
              <Tooltip {...TOOLTIP_STYLE}/><ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3"/>
              <Bar dataKey="dI_dt" name="Mean dI/dt" radius={[4,4,0,0]}>
                {trackBarData.map((e,i)=><Cell key={i} fill={e.dI_dt>=0?'var(--accent-green)':'var(--accent-red)'} fillOpacity={0.85}/>)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>
      )}

      {lifetimeData.length>0&&(
        <ChartPanel title="Track Length Distribution" chartRef={ref4} onExport={()=>exportChart(ref4.current,'field_lifetime.png')}>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={lifetimeData} margin={MARGIN}>
              <CartesianGrid {...GRID_PROPS}/><XAxis dataKey="bin" tick={TICK}/><YAxis tick={TICK}/>
              <Tooltip {...TOOLTIP_STYLE}/>
              <Bar dataKey="count" name="Track Count" fill="var(--accent-blue)" fillOpacity={0.75} radius={[2,2,0,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>
      )}

      {fieldResult.trackSummary?.length>0&&(
        <div className="glass-panel results-table-panel">
          <div className="chart-header"><h3 className="chart-title">Track Summary ({fieldResult.trackSummary.length} tracks)</h3></div>
          <Table columns={TRACK_COLS} data={fieldResult.trackSummary}/>
        </div>
      )}
    </div>
  );
}

// === Level 5 — Track Detail ===

const POINT_COLS = [
  {key:'frame_index_kept',label:'Frame'},
  {key:'blob_id_in_frame',label:'Blob ID'},
  {key:'time_hr',label:'Time (hr)',render:r=>fmt4(r.time_hr)},
  {key:'mean_r',label:'Intensity',render:r=>fmt2(r.mean_r)},
  {key:'x',label:'X (px)',render:r=>fmt2(r.x)},
  {key:'y',label:'Y (px)',render:r=>fmt2(r.y)},
];

const INTERVAL_COLS = [
  {key:'frame_t',label:'Frame (t)'},
  {key:'frame_t1',label:'Frame (t+1)'},
  {key:'time_mid_hr',label:'Time Mid (hr)',render:r=>fmt4(r.time_mid_hr)},
  {key:'dI_dt',label:'dI/dt',render:r=>fmt4(r.dI_dt)},
  {key:'phase_class',label:'Phase',render:r=>(
    <span style={{color:r.phase_class==='brightening'?'var(--accent-green)':r.phase_class==='dimming'?'var(--accent-red)':'var(--text-secondary)',fontWeight:600}}>
      {r.phase_class}
    </span>
  )},
];

function TrackView({ results, selection }) {
  const fieldResult = useMemo(()=>results.find(r=>r.fieldId===selection.fieldId),[results,selection.fieldId]);
  const trackId = selection.trackId;
  const trackSummary = useMemo(()=>fieldResult?.trackSummary?.find(t=>t.track_id===trackId),[fieldResult,trackId]);
  const points = useMemo(()=>(fieldResult?.selectedPointDf||[]).filter(p=>p.track_id===trackId).sort((a,b)=>a.time_hr-b.time_hr),[fieldResult,trackId]);
  const intervals = useMemo(()=>(fieldResult?.selectedIntervalDf||[]).filter(iv=>iv.track_id===trackId).sort((a,b)=>a.time_t_hr-b.time_t_hr),[fieldResult,trackId]);

  const ref1=useRef(null),ref2=useRef(null);
  if (!fieldResult) return <NoData msg="Run analysis first."/>;
  if (!trackSummary) return <NoData msg={`Track ${trackId} not found in results.`}/>;

  const intensityData = points.map(p=>({time_hr:p.time_hr,mean_r:p.mean_r}));
  const dIdtData = intervals.map(iv=>({time_hr:iv.time_mid_hr,dI_dt:iv.dI_dt,phase:iv.phase_class}));
  const title=[selection.genotypeLabel,selection.replicateLabel,selection.fieldLabel].filter(Boolean).join(' / ');

  return (
    <div className="results-view">
      <SectionTitle>{title} — Track {trackId}</SectionTitle>
      <div className="kpi-grid">
        <KPICard title="Track ID" value={trackId}/>
        <KPICard title="Length (frames)" value={trackSummary.track_length_points}/>
        <KPICard title="Mean dI/dt" value={fmt4(trackSummary.mean_dI_dt)}/>
        <KPICard title="Start Intensity" value={fmt2(trackSummary.start_mean_r)}/>
        <KPICard title="End Intensity" value={fmt2(trackSummary.end_mean_r)}/>
        <KPICard title="Brightening Intervals" value={trackSummary.n_brightening_intervals} color="var(--accent-green)"/>
      </div>

      <ChartPanel title="Intensity over Time" chartRef={ref1} onExport={()=>exportChart(ref1.current,`track_${trackId}_intensity.png`)}>
        <div style={{fontSize:'0.7rem',color:'var(--text-secondary)',marginBottom:8,display:'flex',gap:16}}>
          <span style={{color:'var(--accent-green)'}}>■ Brightening</span>
          <span style={{color:'var(--accent-red)'}}>■ Dimming</span>
          <span style={{color:'var(--text-secondary)'}}>■ Stable</span>
        </div>
        <ResponsiveContainer width="100%" height={260}>
          <ComposedChart data={intensityData} margin={MARGIN}>
            <CartesianGrid {...GRID_PROPS}/>
            <XAxis dataKey="time_hr" tick={TICK} label={{value:'Time (hr)',position:'insideBottom',offset:-8,fill:'var(--text-secondary)',fontSize:11}}/>
            <YAxis tick={TICK} label={{value:'Intensity',angle:-90,position:'insideLeft',fill:'var(--text-secondary)',fontSize:11}}/>
            <Tooltip {...TOOLTIP_STYLE}/>
            {intervals.map((iv,i)=>(
              <ReferenceArea key={i} x1={+iv.time_t_hr.toFixed(6)} x2={+iv.time_t1_hr.toFixed(6)}
                fill={iv.phase_class==='brightening'?'#34d399':iv.phase_class==='dimming'?'#f87171':'#b0bcd0'}
                fillOpacity={0.18} strokeOpacity={0}/>
            ))}
            <Line type="linear" dataKey="mean_r" name="Intensity" stroke="var(--accent-blue)" strokeWidth={2.5} dot={{r:3,fill:'var(--accent-blue)',strokeWidth:0}}/>
          </ComposedChart>
        </ResponsiveContainer>
      </ChartPanel>

      {dIdtData.length>0&&(
        <ChartPanel title="dI/dt over Time" chartRef={ref2} onExport={()=>exportChart(ref2.current,`track_${trackId}_dIdt.png`)}>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={dIdtData} margin={MARGIN}>
              <CartesianGrid {...GRID_PROPS}/>
              <XAxis dataKey="time_hr" tick={TICK} label={{value:'Time (hr)',position:'insideBottom',offset:-8,fill:'var(--text-secondary)',fontSize:11}}/>
              <YAxis tick={TICK} label={{value:'dI/dt',angle:-90,position:'insideLeft',fill:'var(--text-secondary)',fontSize:11}}/>
              <Tooltip {...TOOLTIP_STYLE}/><ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3"/>
              <Bar dataKey="dI_dt" name="dI/dt" radius={[2,2,0,0]}>
                {dIdtData.map((e,i)=><Cell key={i} fill={e.phase==='brightening'?'var(--accent-green)':e.phase==='dimming'?'var(--accent-red)':'var(--text-secondary)'} fillOpacity={0.85}/>)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartPanel>
      )}

      <SectionTitle>Raw Point Data</SectionTitle>
      <div className="glass-panel results-table-panel" style={{marginBottom:24}}>
        <Table columns={POINT_COLS} data={points.slice(0,200)}/>
        {points.length>200&&<div style={{padding:'8px 16px',fontSize:'0.72rem',color:'var(--text-secondary)'}}>Showing 200 of {points.length} rows</div>}
      </div>

      <SectionTitle>Interval QC — Blob Linkage</SectionTitle>
      <div className="glass-panel results-table-panel">
        <Table columns={INTERVAL_COLS} data={intervals}/>
      </div>
    </div>
  );
}

// === Main export ===

export default function Dashboard({ results, selection }) {
  if (!results || results.length === 0) {
    return (
      <div style={{textAlign:'center',padding:'64px 32px',color:'var(--text-secondary)'}}>
        <p style={{fontSize:'1rem',marginBottom:'8px'}}>No analysis results yet.</p>
        <p style={{fontSize:'0.85rem'}}>Upload XLSX files into the field nodes, then click <strong style={{color:'var(--accent-blue)'}}>Run Analysis</strong>.</p>
      </div>
    );
  }
  switch (selection?.type) {
    case 'genotype': return <GenotypeView results={results} selection={selection}/>;
    case 'replicate': return <ReplicateView results={results} selection={selection}/>;
    case 'field': return <FieldView results={results} selection={selection}/>;
    case 'track': return <TrackView results={results} selection={selection}/>;
    default: return <ExperimentView results={results}/>;
  }
}
