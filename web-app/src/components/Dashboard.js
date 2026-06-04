"use client";
import React, { useRef, useCallback, useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
  LineChart, Line,
  AreaChart, Area, Legend,
  ReferenceLine, ComposedChart,
} from 'recharts';
import { Download, X } from 'lucide-react';
import { useResults } from '@/hooks/useResults';
import { exportChart } from '@/utils/exportChart';
import Table from '@/components/Table';

const TRACK_COLORS = [
  '#60a5fa', '#34d399', '#f87171', '#fbbf24', '#a78bfa',
  '#fb923c', '#38bdf8', '#4ade80', '#f472b6', '#facc15',
  '#818cf8', '#2dd4bf', '#f97316', '#e879f9', '#84cc16',
];

const TRACK_COLUMNS = [
  { key: 'File', label: 'File', title: row => row.File, style: () => ({ maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }) },
  { key: 'track_id', label: 'Track ID' },
  { key: 'track_length_points', label: 'Length' },
  { key: 'start_mean_r', label: 'Start mean_r', render: row => row.start_mean_r?.toFixed(4) ?? 'N/A' },
  { key: 'end_mean_r', label: 'End mean_r', render: row => row.end_mean_r?.toFixed(4) ?? 'N/A' },
  { key: 'mean_dI_dt', label: 'Mean dI/dt', render: row => row.mean_dI_dt?.toFixed(4) ?? 'N/A' },
  { key: 'n_brightening_intervals', label: 'Bright' },
  { key: 'n_dimming_intervals', label: 'Dim' },
  { key: 'n_stable_intervals', label: 'Stable' },
];

const QC_COLUMNS = [
  { key: 'step', label: 'Step' },
  { key: 'metric', label: 'Metric' },
  { key: 'value', label: 'Value' },
];

const POINT_DETAIL_COLUMNS = [
  { key: 'frame_index_kept', label: 'Frame Index' },
  { key: 'blob_id_in_frame', label: 'Blob ID in Frame' },
  { key: 'x', label: 'X (px)', render: row => row.x?.toFixed(1) ?? 'N/A' },
  { key: 'y', label: 'Y (px)', render: row => row.y?.toFixed(1) ?? 'N/A' },
  { key: 'time_sec', label: 'Time Section (hr)', render: row => row.time_sec?.toFixed(2) ?? 'N/A' },
];

export default function Dashboard({ results }) {
  const {
    totalTracks, totalBrightening, totalDimming, totalStable,
    trackChartData, trackTableData,
    aggregatedPointSummary, aggregatedIntervalSummary,
    aggregatedDirectionSummary, aggregatedQC,
    individualIntensityData, individualGradientData,
  } = useResults(results);

  const directionRef = useRef(null);
  const meanDIdtRef = useRef(null);
  const barRef = useRef(null);
  const trackLineRef = useRef(null);

  const [selectedTrackKeys, setSelectedTrackKeys] = useState([]);
  const [trackSearch, setTrackSearch] = useState('');
  const [selectedDetailKey, setSelectedDetailKey] = useState(null);
  const [detailSearch, setDetailSearch] = useState('');

  const handleExport = useCallback((ref, filename) => {
    if (ref.current) exportChart(ref.current, filename);
  }, []);

  if (!results || results.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '48px', color: 'var(--text-secondary)' }}>
        No results to display. Run analysis first.
      </div>
    );
  }

  // Prepare individual intensity data per track for line chart
  const intensityByTrack = {};
  individualIntensityData.forEach(pt => {
    const key = `${pt.file}-T${pt.track_id}`;
    if (!intensityByTrack[key]) intensityByTrack[key] = [];
    intensityByTrack[key].push({ time_hr: pt.time_hr, mean_r: pt.mean_r, condition: pt.condition });
  });

  // Prepare individual gradient data per track
  const gradientByTrack = {};
  individualGradientData.forEach(iv => {
    const key = `${iv.file}-T${iv.track_id}`;
    if (!gradientByTrack[key]) gradientByTrack[key] = [];
    gradientByTrack[key].push({ time_mid_hr: iv.time_mid_hr, dI_dt: iv.dI_dt, condition: iv.condition });
  });

  // Compute mean dI/dt per timepoint directly from raw interval data
  const meanDIdtByTime = (() => {
    const byTime = {};
    individualGradientData.forEach(iv => {
      if (iv.time_mid_hr == null || iv.dI_dt == null) return;
      const key = iv.time_mid_hr.toFixed(6);
      if (!byTime[key]) byTime[key] = { time_mid_hr: iv.time_mid_hr, values: [] };
      byTime[key].values.push(iv.dI_dt);
    });
    return Object.values(byTime)
      .map(g => ({
        time_mid_hr: Number(g.time_mid_hr.toFixed(4)),
        mean_dI_dt: g.values.reduce((a, b) => a + b, 0) / g.values.length,
        n: g.values.length,
      }))
      .sort((a, b) => a.time_mid_hr - b.time_mid_hr);
  })();

  // Track selector helpers
  const allTrackKeys = Object.keys(gradientByTrack).sort();
  const filteredTrackKeys = allTrackKeys.filter(k =>
    k.toLowerCase().includes(trackSearch.toLowerCase())
  );

  const toggleTrack = (key) => {
    setSelectedTrackKeys(prev =>
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    );
  };

  // Build pivot data for selected tracks line chart
  const trackLineData = (() => {
    if (selectedTrackKeys.length === 0) return [];
    const timeSet = new Set();
    selectedTrackKeys.forEach(key => {
      (gradientByTrack[key] || []).forEach(d => timeSet.add(d.time_mid_hr));
    });
    const times = [...timeSet].sort((a, b) => a - b);
    return times.map(t => {
      const row = { time_mid_hr: Number(t.toFixed(4)) };
      selectedTrackKeys.forEach(key => {
        const pt = (gradientByTrack[key] || []).find(d => d.time_mid_hr === t);
        row[key] = pt ? pt.dI_dt : null;
      });
      return row;
    });
  })();

  // Build point lookup by track key
  const pointsByTrack = {};
  individualIntensityData.forEach(pt => {
    const key = `${pt.file}-T${pt.track_id}`;
    if (!pointsByTrack[key]) pointsByTrack[key] = [];
    pointsByTrack[key].push(pt);
  });

  const filteredDetailKeys = allTrackKeys.filter(k =>
    k.toLowerCase().includes(detailSearch.toLowerCase())
  );

  const detailRows = selectedDetailKey
    ? (pointsByTrack[selectedDetailKey] || []).slice().sort((a, b) => a.frame_index_kept - b.frame_index_kept)
    : [];

  // Prepare stacked direction data for area chart
  const directionChartData = aggregatedDirectionSummary.map(d => ({
    time_hr: d.time_mid_hr,
    brightening: d.fraction_brightening,
    dimming: d.fraction_dimming,
    stable: d.fraction_stable,
  }));

  return (
    <div>
      {/* QC Stats */}
      <div className="dashboard-grid">
        <div className="glass-panel stat-card">
          <div className="stat-title">Total Continuous Tracks</div>
          <div className="stat-value">{totalTracks}</div>
        </div>
        <div className="glass-panel stat-card">
          <div className="stat-title">Brightening Intervals</div>
          <div className="stat-value" style={{ color: 'var(--accent-green)' }}>{totalBrightening}</div>
        </div>
        <div className="glass-panel stat-card">
          <div className="stat-title">Dimming Intervals</div>
          <div className="stat-value" style={{ color: 'var(--accent-red)' }}>{totalDimming}</div>
        </div>
        <div className="glass-panel stat-card">
          <div className="stat-title">Stable Intervals</div>
          <div className="stat-value">{totalStable}</div>
        </div>
      </div>

      {/* Direction Summary: Stacked Area */}
      {directionChartData.length > 0 && (
        <div className="glass-panel chart-container" ref={directionRef}>
          <div className="chart-header">
            <h3 className="chart-title">Direction Summary (Fraction per Timepoint)</h3>
            <button className="btn-export" onClick={() => handleExport(directionRef, 'direction_summary.png')}>
              <Download size={14} /> PNG
            </button>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={directionChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--grid-stroke)" />
              <XAxis dataKey="time_hr" tick={{ fill: 'var(--text-secondary)' }} />
              <YAxis tick={{ fill: 'var(--text-secondary)' }} domain={[0, 1]} />
              <Tooltip contentStyle={{ background: 'var(--tooltip-bg)', border: '1px solid var(--tooltip-border)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '12px' }} itemStyle={{ color: 'var(--text-primary)' }} labelStyle={{ color: 'var(--text-secondary)' }} />
              <Legend />
              <Area type="stepAfter" dataKey="brightening" stackId="1" stroke="var(--accent-green)" fill="var(--accent-green)" fillOpacity={0.6} />
              <Area type="stepAfter" dataKey="stable" stackId="1" stroke="var(--text-secondary)" fill="var(--text-secondary)" fillOpacity={0.3} />
              <Area type="stepAfter" dataKey="dimming" stackId="1" stroke="var(--accent-red)" fill="var(--accent-red)" fillOpacity={0.6} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Mean dI/dt per Time (aggregated across all tracks) */}
      {meanDIdtByTime.length > 0 && (
        <div className="glass-panel chart-container" ref={meanDIdtRef}>
          <div className="chart-header">
            <h3 className="chart-title">Mean dI/dt per Time ({meanDIdtByTime.length} timepoints)</h3>
            <button className="btn-export" onClick={() => handleExport(meanDIdtRef, 'mean_dIdt_per_time.png')}>
              <Download size={14} /> PNG
            </button>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <ComposedChart data={meanDIdtByTime} margin={{ top: 10, right: 20, bottom: 24, left: 10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--grid-stroke)" vertical={false} />
              <XAxis
                dataKey="time_mid_hr"
                tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                label={{ value: 'Time (hr)', position: 'insideBottom', offset: -8, fill: 'var(--text-secondary)', fontSize: 11 }}
              />
              <YAxis
                tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                label={{ value: 'Mean dI/dt', angle: -90, position: 'insideLeft', fill: 'var(--text-secondary)', fontSize: 11 }}
              />
              <Tooltip
                contentStyle={{ background: 'var(--tooltip-bg)', border: '1px solid var(--tooltip-border)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '12px' }}
                itemStyle={{ color: 'var(--text-primary)' }}
                labelStyle={{ color: 'var(--text-secondary)' }}
                labelFormatter={v => `t = ${v} hr`}
                formatter={(val, name) => [
                  val != null ? val.toFixed(4) : 'N/A',
                  name === 'mean_dI_dt' ? 'Mean dI/dt' : name,
                ]}
              />
              <ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3" />
              <Bar dataKey="mean_dI_dt" name="Mean dI/dt" radius={[4, 4, 0, 0]} barSize={20}>
                {meanDIdtByTime.map((entry, i) => (
                  <Cell
                    key={`cell-${i}`}
                    fill={entry.mean_dI_dt >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'}
                    fillOpacity={0.8}
                  />
                ))}
              </Bar>
              <Line
                type="linear"
                dataKey="mean_dI_dt"
                name="Mean dI/dt"
                stroke="var(--text-secondary)"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4 }}
                legendType="none"
                connectNulls={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Mean dI/dt Bar Chart per Track */}
      <div className="glass-panel chart-container" ref={barRef}>
        <div className="chart-header">
          <h3 className="chart-title">Mean dI/dt per Track ({trackChartData.length} tracks)</h3>
          <button className="btn-export" onClick={() => handleExport(barRef, 'mean_dIdt_per_track.png')}>
            <Download size={14} /> PNG
          </button>
        </div>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={trackChartData} margin={{ top: 10, right: 20, bottom: 10, left: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--grid-stroke)" vertical={false} />
            <XAxis dataKey="name" tick={{ fill: 'var(--text-secondary)', fontSize: 10 }} />
            <YAxis tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} />
            <Tooltip contentStyle={{ background: 'var(--tooltip-bg)', border: '1px solid var(--tooltip-border)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '12px' }} itemStyle={{ color: 'var(--text-primary)' }} labelStyle={{ color: 'var(--text-secondary)' }} />
            <ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3" />
            <Bar dataKey="dI_dt" radius={[4, 4, 0, 0]}>
              {trackChartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.dI_dt > 0 ? 'var(--accent-green)' : 'var(--accent-red)'} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Track dI/dt Explorer */}
      {allTrackKeys.length > 0 && (
        <div className="glass-panel" style={{ marginTop: '24px', padding: '24px' }}>
          <h3 className="chart-title" style={{ marginBottom: '16px' }}>
            dI/dt over Time — Track Explorer
          </h3>

          {/* Selected track chips */}
          {selectedTrackKeys.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
              {selectedTrackKeys.map((key, i) => (
                <span
                  key={key}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                    padding: '4px 10px', borderRadius: '999px', fontSize: '12px',
                    background: TRACK_COLORS[i % TRACK_COLORS.length] + '33',
                    border: `1px solid ${TRACK_COLORS[i % TRACK_COLORS.length]}`,
                    color: TRACK_COLORS[i % TRACK_COLORS.length],
                    cursor: 'pointer',
                  }}
                  onClick={() => toggleTrack(key)}
                >
                  {key}
                  <X size={12} />
                </span>
              ))}
              <button
                style={{ fontSize: '11px', padding: '4px 10px', borderRadius: '999px', background: 'transparent', border: '1px solid var(--text-secondary)', color: 'var(--text-secondary)', cursor: 'pointer' }}
                onClick={() => setSelectedTrackKeys([])}
              >
                Clear all
              </button>
            </div>
          )}

          {/* Search + track list */}
          <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
            <div style={{ flex: '0 0 280px' }}>
              <input
                type="text"
                placeholder="Search track…"
                value={trackSearch}
                onChange={e => setTrackSearch(e.target.value)}
                style={{
                  width: '100%', padding: '6px 10px', borderRadius: '6px', fontSize: '12px',
                  background: 'var(--input-bg, var(--bg-secondary))',
                  border: '1px solid var(--tooltip-border)',
                  color: 'var(--text-primary)',
                  marginBottom: '8px', boxSizing: 'border-box',
                }}
              />
              <div style={{
                maxHeight: '200px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px',
                border: '1px solid var(--tooltip-border)', borderRadius: '8px', padding: '8px',
              }}>
                {filteredTrackKeys.length === 0 && (
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>No tracks found</span>
                )}
                {filteredTrackKeys.map((key, i) => {
                  const colorIdx = selectedTrackKeys.indexOf(key);
                  const isSelected = colorIdx !== -1;
                  const color = isSelected ? TRACK_COLORS[colorIdx % TRACK_COLORS.length] : 'var(--text-secondary)';
                  return (
                    <div
                      key={key}
                      onClick={() => toggleTrack(key)}
                      style={{
                        padding: '5px 10px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer',
                        background: isSelected ? color + '22' : 'transparent',
                        border: `1px solid ${isSelected ? color : 'transparent'}`,
                        color: isSelected ? color : 'var(--text-primary)',
                        transition: 'all 0.15s',
                        userSelect: 'none',
                      }}
                    >
                      {key}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Line chart */}
            <div ref={trackLineRef} style={{ flex: 1 }}>
              {selectedTrackKeys.length === 0 ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '260px', color: 'var(--text-secondary)', fontSize: '13px' }}>
                  Select one or more tracks on the left to plot dI/dt over time
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '8px' }}>
                    <button className="btn-export" onClick={() => handleExport(trackLineRef, 'track_dIdt_over_time.png')}>
                      <Download size={14} /> PNG
                    </button>
                  </div>
                  <ResponsiveContainer width="100%" height={260}>
                    <ComposedChart data={trackLineData} margin={{ top: 10, right: 20, bottom: 24, left: 10 }} barCategoryGap="20%">
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--grid-stroke)" />
                      <XAxis
                        dataKey="time_mid_hr"
                        tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                        label={{ value: 'Time (hr)', position: 'insideBottom', offset: -8, fill: 'var(--text-secondary)', fontSize: 11 }}
                      />
                      <YAxis
                        tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                        label={{ value: 'dI/dt', angle: -90, position: 'insideLeft', fill: 'var(--text-secondary)', fontSize: 11 }}
                      />
                      <Tooltip
                        contentStyle={{ background: 'var(--tooltip-bg)', border: '1px solid var(--tooltip-border)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '12px' }}
                        itemStyle={{ color: 'var(--text-primary)' }}
                        labelStyle={{ color: 'var(--text-secondary)' }}
                        labelFormatter={v => `t = ${v} hr`}
                        formatter={(val, name) => [val != null ? val.toFixed(4) : 'N/A', name]}
                      />
                      <ReferenceLine y={0} stroke="var(--text-secondary)" strokeDasharray="3 3" />
                      <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                      {selectedTrackKeys.map((key, i) => {
                        const color = TRACK_COLORS[i % TRACK_COLORS.length];
                        return [
                          <Bar
                            key={`bar-${key}`}
                            dataKey={key}
                            fill={color}
                            radius={[3, 3, 0, 0]}
                            legendType="rect"
                            barSize={selectedTrackKeys.length > 1 ? undefined : 20}
                          >
                            {trackLineData.map((entry, idx) => (
                              <Cell
                                key={`cell-${idx}`}
                                fill={
                                  entry[key] == null
                                    ? 'transparent'
                                    : entry[key] >= 0
                                    ? 'var(--accent-green)'
                                    : 'var(--accent-red)'
                                }
                                fillOpacity={0.8}
                              />
                            ))}
                          </Bar>,
                          <Line
                            key={`line-${key}`}
                            type="linear"
                            dataKey={key}
                            stroke={color}
                            strokeWidth={2}
                            dot={false}
                            activeDot={{ r: 4 }}
                            legendType="none"
                            connectNulls={false}
                          />,
                        ];
                      })}
                    </ComposedChart>
                  </ResponsiveContainer>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* QC Attrition Table */}      {aggregatedQC.length > 0 && (
        <div className="glass-panel" style={{ marginTop: '24px', padding: '24px' }}>
          <h3 className="chart-title">Selection QC (Pipeline Attrition)</h3>
          <Table columns={QC_COLUMNS} data={aggregatedQC} />
        </div>
      )}

      {/* Track Point Detail Table */}
      {allTrackKeys.length > 0 && (
        <div className="glass-panel" style={{ marginTop: '24px', padding: '24px' }}>
          <h3 className="chart-title" style={{ marginBottom: '16px' }}>Track Point Details</h3>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
            {/* Track selector */}
            <div style={{ flex: '0 0 280px' }}>
              <input
                type="text"
                placeholder="Search track…"
                value={detailSearch}
                onChange={e => setDetailSearch(e.target.value)}
                style={{
                  width: '100%', padding: '6px 10px', borderRadius: '6px', fontSize: '12px',
                  background: 'var(--input-bg, var(--bg-secondary))',
                  border: '1px solid var(--tooltip-border)',
                  color: 'var(--text-primary)',
                  marginBottom: '8px', boxSizing: 'border-box',
                }}
              />
              <div style={{
                maxHeight: '300px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px',
                border: '1px solid var(--tooltip-border)', borderRadius: '8px', padding: '8px',
              }}>
                {filteredDetailKeys.length === 0 && (
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>No tracks found</span>
                )}
                {filteredDetailKeys.map(key => {
                  const isSelected = key === selectedDetailKey;
                  return (
                    <div
                      key={key}
                      onClick={() => setSelectedDetailKey(isSelected ? null : key)}
                      style={{
                        padding: '5px 10px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer',
                        background: isSelected ? 'var(--accent-blue, #60a5fa)22' : 'transparent',
                        border: `1px solid ${isSelected ? 'var(--accent-blue, #60a5fa)' : 'transparent'}`,
                        color: isSelected ? 'var(--accent-blue, #60a5fa)' : 'var(--text-primary)',
                        transition: 'all 0.15s',
                        userSelect: 'none',
                      }}
                    >
                      {key}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Detail table */}
            <div style={{ flex: 1, minWidth: 0 }}>
              {selectedDetailKey ? (
                <>
                  <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '8px' }}>
                    {detailRows.length} points in <strong style={{ color: 'var(--text-primary)' }}>{selectedDetailKey}</strong>
                  </div>
                  <Table columns={POINT_DETAIL_COLUMNS} data={detailRows} />
                </>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '200px', color: 'var(--text-secondary)', fontSize: '13px' }}>
                  Select a track on the left to view its points
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Track-Level Detail Table */}
      <div className="glass-panel" style={{ marginTop: '24px', padding: '24px' }}>
        <h3 className="chart-title">Track-Level Summary ({trackTableData.length} tracks)</h3>
        <Table columns={TRACK_COLUMNS} data={trackTableData} />
      </div>
    </div>
  );
}
