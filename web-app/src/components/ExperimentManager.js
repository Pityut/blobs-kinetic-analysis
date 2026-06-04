"use client";
import React, { useState, useRef, useCallback } from 'react';
import * as XLSX from 'xlsx';
import {
  ChevronRight, ChevronDown, Plus, Pencil, Trash2,
  FolderOpen, Folder, FileSpreadsheet, GitBranch,
  CheckCircle2, AlertTriangle, Loader2, Search, Settings, X
} from 'lucide-react';

// ─── helpers ────────────────────────────────────────────────────────────────

function uid() { return crypto.randomUUID(); }

function makeField(index) {
  return { id: uid(), label: `Field ${index}`, file: null };
}
function makeReplicate(index) {
  return { id: uid(), label: `Replicate ${index}`, expanded: true, fields: [makeField(1), makeField(2), makeField(3)] };
}
function makeGenotype(label) {
  return {
    id: uid(), label,
    expanded: true,
    replicates: [makeReplicate(1), makeReplicate(2), makeReplicate(3)],
  };
}

const DEFAULT_EXPERIMENT = [makeGenotype('WT'), makeGenotype('CD147KO')];

// ─── RenameInline ────────────────────────────────────────────────────────────

function RenameInline({ value, onCommit, onCancel }) {
  const [draft, setDraft] = useState(value);
  const ref = useRef(null);
  React.useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);

  return (
    <input
      ref={ref}
      className="em-rename-input"
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => onCommit(draft)}
      onKeyDown={e => {
        if (e.key === 'Enter') onCommit(draft);
        if (e.key === 'Escape') onCancel();
      }}
      onClick={e => e.stopPropagation()}
    />
  );
}

// ─── ContextMenu ─────────────────────────────────────────────────────────────

function ContextMenu({ x, y, items, onClose }) {
  const ref = useRef(null);
  React.useEffect(() => {
    const handle = (e) => { if (!ref.current?.contains(e.target)) onClose(); };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, [onClose]);

  return (
    <div ref={ref} className="em-context-menu" style={{ top: y, left: x }}>
      {items.map((item, i) =>
        item === 'divider'
          ? <div key={i} className="em-context-divider" />
          : (
            <button key={i} className={`em-context-item${item.danger ? ' danger' : ''}`} onClick={() => { item.action(); onClose(); }}>
              {item.icon && <span className="em-context-icon">{item.icon}</span>}
              {item.label}
            </button>
          )
      )}
    </div>
  );
}

// ─── FieldNode ────────────────────────────────────────────────────────────────

function FieldNode({ field, genotypeId, replicateId, activeNodeId, onSelect, onFileUpload, onRemove, onRename, processingIds, resultTracks }) {
  const [renaming, setRenaming] = useState(false);
  const [ctx, setCtx] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef(null);
  const isActive = activeNodeId === field.id;
  const isProcessing = processingIds?.has(field.id);

  const tracks = resultTracks || [];
  const hasResults = tracks.length > 0;

  const StatusIcon = () => {
    if (isProcessing) return <Loader2 size={12} className="em-spin" style={{ color: 'var(--accent-blue)' }} />;
    if (field.file) return <CheckCircle2 size={12} style={{ color: 'var(--accent-green)', flexShrink: 0 }} />;
    return <AlertTriangle size={12} style={{ color: '#f59e0b', flexShrink: 0 }} />;
  };

  const handleFileDrop = async (e) => {
    e.preventDefault(); e.stopPropagation(); setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) await parseAndUpload(f);
  };
  const handleFileChange = async (e) => {
    const f = e.target.files?.[0];
    if (f) await parseAndUpload(f);
  };
  const parseAndUpload = async (f) => {
    if (!f.name.endsWith('.xlsx')) return;
    const buf = await f.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json(ws);
    onFileUpload(genotypeId, replicateId, field.id, { name: f.name, size: f.size, data });
  };

  const contextItems = [
    { label: 'Rename', icon: <Pencil size={12} />, action: () => setRenaming(true) },
    'divider',
    { label: 'Remove Field', icon: <Trash2 size={12} />, danger: true, action: () => onRemove(genotypeId, replicateId, field.id) },
  ];

  return (
    <>
      <div
        className={`em-node em-field ${isActive ? 'active' : ''} ${dragOver ? 'drag-over' : ''}`}
        style={{ paddingLeft: 56 }}
        onClick={() => onSelect({ type: 'field', genotypeId, replicateId, fieldId: field.id, label: field.label })}
        onContextMenu={e => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY }); }}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleFileDrop}
      >
        <StatusIcon />
        {renaming
          ? <RenameInline value={field.label} onCommit={v => { onRename(genotypeId, replicateId, field.id, v); setRenaming(false); }} onCancel={() => setRenaming(false)} />
          : <span className="em-node-label">{field.label}</span>
        }
        {field.file && (
          <span className="em-file-badge" title={field.file.name}>
            <FileSpreadsheet size={10} /> {(field.file.size / 1024).toFixed(0)}KB
          </span>
        )}
        {!field.file && (
          <button className="em-upload-btn" onClick={e => { e.stopPropagation(); fileRef.current?.click(); }} title="Upload XLSX">
            <Plus size={10} />
          </button>
        )}
        <input type="file" accept=".xlsx" ref={fileRef} style={{ display: 'none' }} onChange={handleFileChange} />
      </div>

      {/* Drop hint when no file */}
      {!field.file && isActive && (
        <div className="em-drop-hint" style={{ marginLeft: 56 }}>
          Drop .xlsx here or click <span className="em-drop-link" onClick={() => fileRef.current?.click()}>browse</span>
        </div>
      )}

      {/* Track sub-nodes */}
      {hasResults && tracks.map(track => (
        <div
          key={track.track_id}
          className={`em-node em-track ${activeNodeId === `${field.id}-t${track.track_id}` ? 'active' : ''}`}
          style={{ paddingLeft: 72 }}
          onClick={() => onSelect({ type: 'track', genotypeId, replicateId, fieldId: field.id, trackId: track.track_id, label: `Track ${track.track_id}` })}
        >
          <GitBranch size={11} style={{ color: 'var(--accent-blue)', flexShrink: 0 }} />
          <span className="em-node-label">Track {track.track_id}</span>
        </div>
      ))}

      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={contextItems} onClose={() => setCtx(null)} />}
    </>
  );
}

// ─── ReplicateNode ────────────────────────────────────────────────────────────

function ReplicateNode({ rep, genotypeId, activeNodeId, onSelect, onFileUpload, onRemove, onRename, onAddField, processingIds, resultsByField }) {
  const [renaming, setRenaming] = useState(false);
  const [ctx, setCtx] = useState(null);
  const [expanded, setExpanded] = useState(rep.expanded ?? true);
  const isActive = activeNodeId === rep.id;

  const contextItems = [
    { label: 'Rename', icon: <Pencil size={12} />, action: () => setRenaming(true) },
    { label: 'Add Field', icon: <Plus size={12} />, action: () => onAddField(genotypeId, rep.id) },
    'divider',
    { label: 'Remove Replicate', icon: <Trash2 size={12} />, danger: true, action: () => onRemove(genotypeId, rep.id) },
  ];

  return (
    <>
      <div
        className={`em-node em-replicate ${isActive ? 'active' : ''}`}
        style={{ paddingLeft: 32 }}
        onClick={() => { setExpanded(v => !v); onSelect({ type: 'replicate', genotypeId, replicateId: rep.id, label: rep.label }); }}
        onContextMenu={e => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY }); }}
      >
        {expanded ? <ChevronDown size={13} style={{ flexShrink: 0 }} /> : <ChevronRight size={13} style={{ flexShrink: 0 }} />}
        <FileSpreadsheet size={13} style={{ color: 'var(--accent-blue)', flexShrink: 0 }} />
        {renaming
          ? <RenameInline value={rep.label} onCommit={v => { onRename(genotypeId, rep.id, null, v); setRenaming(false); }} onCancel={() => setRenaming(false)} />
          : <span className="em-node-label">{rep.label}</span>
        }
        <span className="em-count-badge">{rep.fields.filter(f => f.file).length}/{rep.fields.length}</span>
      </div>

      {expanded && rep.fields.map(field => (
        <FieldNode
          key={field.id}
          field={field}
          genotypeId={genotypeId}
          replicateId={rep.id}
          activeNodeId={activeNodeId}
          onSelect={onSelect}
          onFileUpload={onFileUpload}
          onRemove={onRemove}
          onRename={onRename}
          processingIds={processingIds}
          resultTracks={resultsByField?.[field.id]}
        />
      ))}

      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={contextItems} onClose={() => setCtx(null)} />}
    </>
  );
}

// ─── GenotypeNode ─────────────────────────────────────────────────────────────

function GenotypeNode({ genotype, activeNodeId, onSelect, onFileUpload, onRemove, onRename, onAddReplicate, onAddField, processingIds, resultsByField }) {
  const [renaming, setRenaming] = useState(false);
  const [ctx, setCtx] = useState(null);
  const [expanded, setExpanded] = useState(genotype.expanded ?? true);
  const isActive = activeNodeId === genotype.id;

  const totalFields = genotype.replicates.reduce((s, r) => s + r.fields.length, 0);
  const uploadedFields = genotype.replicates.reduce((s, r) => s + r.fields.filter(f => f.file).length, 0);

  const contextItems = [
    { label: 'Rename', icon: <Pencil size={12} />, action: () => setRenaming(true) },
    { label: 'Add Replicate', icon: <Plus size={12} />, action: () => onAddReplicate(genotype.id) },
    'divider',
    { label: 'Delete Genotype', icon: <Trash2 size={12} />, danger: true, action: () => onRemove(genotype.id) },
  ];

  return (
    <>
      <div
        className={`em-node em-genotype ${isActive ? 'active' : ''}`}
        onClick={() => { setExpanded(v => !v); onSelect({ type: 'genotype', genotypeId: genotype.id, label: genotype.label }); }}
        onContextMenu={e => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY }); }}
      >
        {expanded ? <ChevronDown size={14} style={{ flexShrink: 0 }} /> : <ChevronRight size={14} style={{ flexShrink: 0 }} />}
        {expanded ? <FolderOpen size={14} style={{ color: '#f59e0b', flexShrink: 0 }} /> : <Folder size={14} style={{ color: '#f59e0b', flexShrink: 0 }} />}
        {renaming
          ? <RenameInline value={genotype.label} onCommit={v => { onRename(genotype.id, null, null, v); setRenaming(false); }} onCancel={() => setRenaming(false)} />
          : <span className="em-node-label em-genotype-label">{genotype.label}</span>
        }
        <span className="em-count-badge">{uploadedFields}/{totalFields}</span>
      </div>

      {expanded && genotype.replicates.map(rep => (
        <ReplicateNode
          key={rep.id}
          rep={rep}
          genotypeId={genotype.id}
          activeNodeId={activeNodeId}
          onSelect={onSelect}
          onFileUpload={onFileUpload}
          onRemove={onRemove}
          onRename={onRename}
          onAddField={onAddField}
          processingIds={processingIds}
          resultsByField={resultsByField}
        />
      ))}

      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={contextItems} onClose={() => setCtx(null)} />}
    </>
  );
}

// ─── Progress Bar ─────────────────────────────────────────────────────────────

function ProgressSection({ experiment }) {
  const total = experiment.reduce((s, g) => s + g.replicates.reduce((ss, r) => ss + r.fields.length, 0), 0);
  const uploaded = experiment.reduce((s, g) => s + g.replicates.reduce((ss, r) => ss + r.fields.filter(f => f.file).length, 0), 0);
  const pct = total === 0 ? 0 : Math.round((uploaded / total) * 100);

  return (
    <div className="em-progress-section">
      <div className="em-progress-header">
        <span>Experiment Completion</span>
        <span className="em-progress-count">{uploaded} / {total} Files Uploaded</span>
      </div>
      <div className="em-progress-bar-bg">
        <div className="em-progress-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="em-progress-pct">{pct}%</div>
    </div>
  );
}

// ─── AnalysisSettings (collapsible) ──────────────────────────────────────────

function AnalysisSettings({ config, setConfig, onRun, processing, canRun }) {
  const [open, setOpen] = useState(false);

  const FIELDS = [
    { name: 'min_nn_distance', label: 'Min NN Distance', min: 0, max: 50, step: 0.5 },
    { name: 'max_link_distance', label: 'Max Link Distance', min: 0, max: 50, step: 0.5 },
    { name: 'frame_interval_min', label: 'Frame Interval (min)', min: 1, max: 120, step: 1 },
    { name: 'min_consecutive_frames', label: 'Min Consecutive Frames', min: 1, max: 20, step: 1 },
    { name: 'stable_eps', label: 'Stable Threshold (dI/dt)', min: 0, max: 1, step: 0.001 },
  ];

  return (
    <div className="em-settings">
      <button className="em-settings-toggle" onClick={() => setOpen(v => !v)}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <Settings size={13} />
        <span>Analysis Settings</span>
      </button>

      {open && (
        <div className="em-settings-body">
          {FIELDS.map(({ name, label, min, max, step }) => (
            <div key={name} className="em-settings-field">
              <label>{label}</label>
              <div className="em-settings-row">
                <input type="range" min={min} max={max} step={step} value={config[name]} onChange={e => setConfig(p => ({ ...p, [name]: Number(e.target.value) }))} />
                <input
                  type="number" min={min} max={max} step={step}
                  value={config[name]}
                  onChange={e => {
                    const v = Number(e.target.value);
                    if (!isNaN(v) && v >= min && v <= max) setConfig(p => ({ ...p, [name]: v }));
                  }}
                  className="em-settings-num"
                />
              </div>
            </div>
          ))}
        </div>
      )}

      <button className="btn btn-primary em-run-btn" onClick={onRun} disabled={processing || !canRun}>
        {processing ? <><Loader2 size={14} className="em-spin" /> Processing…</> : 'Run Analysis'}
      </button>
    </div>
  );
}

// ─── ExperimentManager (main export) ─────────────────────────────────────────

export default function ExperimentManager({ config, setConfig, onRun, processing, onSelectionChange, results }) {
  const [experiment, setExperiment] = useState(DEFAULT_EXPERIMENT);
  const [activeNodeId, setActiveNodeId] = useState(null);
  const [query, setQuery] = useState('');

  // Build resultsByField map: fieldId → track array
  const resultsByField = React.useMemo(() => {
    if (!results) return {};
    const map = {};
    results.forEach(r => {
      if (r.fieldId && r.trackSummary) map[r.fieldId] = r.trackSummary;
    });
    return map;
  }, [results]);

  // Build flat files array for pipeline
  const buildFileList = useCallback(() => {
    const list = [];
    experiment.forEach(g => {
      g.replicates.forEach(r => {
        r.fields.forEach(f => {
          if (f.file) list.push({
            id: f.id,
            fieldId: f.id,
            name: f.file.name,
            data: f.file.data,
            condition: g.label,
            replicate: r.label,
            field: f.label,
          });
        });
      });
    });
    return list;
  }, [experiment]);

  const handleRun = () => onRun(buildFileList());

  const canRun = experiment.some(g => g.replicates.some(r => r.fields.some(f => f.file)));

  // ── tree mutations ──────────────────────────────────────────────────────────

  const handleFileUpload = (gId, rId, fId, fileObj) => {
    setExperiment(prev => prev.map(g => g.id !== gId ? g : {
      ...g, replicates: g.replicates.map(r => r.id !== rId ? r : {
        ...r, fields: r.fields.map(f => f.id !== fId ? f : { ...f, file: fileObj })
      })
    }));
  };

  const handleRemove = (gId, rId, fId) => {
    if (fId) {
      // remove field
      setExperiment(prev => prev.map(g => g.id !== gId ? g : {
        ...g, replicates: g.replicates.map(r => r.id !== rId ? r : {
          ...r, fields: r.fields.filter(f => f.id !== fId)
        })
      }));
    } else if (rId) {
      // remove replicate
      setExperiment(prev => prev.map(g => g.id !== gId ? g : {
        ...g, replicates: g.replicates.filter(r => r.id !== rId)
      }));
    } else {
      // remove genotype
      setExperiment(prev => prev.filter(g => g.id !== gId));
    }
  };

  const handleRename = (gId, rId, fId, newLabel) => {
    setExperiment(prev => prev.map(g => {
      if (g.id !== gId) return g;
      if (!rId) return { ...g, label: newLabel };
      return {
        ...g, replicates: g.replicates.map(r => {
          if (r.id !== rId) return r;
          if (!fId) return { ...r, label: newLabel };
          return { ...r, fields: r.fields.map(f => f.id !== fId ? f : { ...f, label: newLabel }) };
        })
      };
    }));
  };

  const handleAddReplicate = (gId) => {
    setExperiment(prev => prev.map(g => {
      if (g.id !== gId) return g;
      const idx = g.replicates.length + 1;
      return { ...g, replicates: [...g.replicates, makeReplicate(idx)] };
    }));
  };

  const handleAddField = (gId, rId) => {
    setExperiment(prev => prev.map(g => {
      if (g.id !== gId) return g;
      return {
        ...g, replicates: g.replicates.map(r => {
          if (r.id !== rId) return r;
          return { ...r, fields: [...r.fields, makeField(r.fields.length + 1)] };
        })
      };
    }));
  };

  const handleAddGenotype = () => {
    setExperiment(prev => {
      const label = `Genotype ${prev.length + 1}`;
      return [...prev, makeGenotype(label)];
    });
  };

  // ── selection ───────────────────────────────────────────────────────────────

  const handleSelect = (node) => {
    const enriched = { ...node };
    const g = experiment.find(g => g.id === node.genotypeId);
    if (g) {
      enriched.genotypeLabel = g.label;
      if (node.replicateId) {
        const r = g.replicates.find(r => r.id === node.replicateId);
        if (r) {
          enriched.replicateLabel = r.label;
          if (node.fieldId) {
            const f = r.fields.find(f => f.id === node.fieldId);
            if (f) enriched.fieldLabel = f.label;
          }
        }
      }
    }
    const nodeKey = node.trackId != null
      ? `${node.fieldId}-t${node.trackId}`
      : (node.fieldId || node.replicateId || node.genotypeId);
    setActiveNodeId(nodeKey);
    onSelectionChange?.(enriched);
  };

  // ── search filter ───────────────────────────────────────────────────────────

  const filteredExperiment = React.useMemo(() => {
    if (!query.trim()) return experiment;
    const q = query.toLowerCase();
    return experiment
      .map(g => {
        if (g.label.toLowerCase().includes(q)) return g;
        const filteredReps = g.replicates
          .map(r => {
            if (r.label.toLowerCase().includes(q)) return r;
            const filteredFields = r.fields.filter(f => f.label.toLowerCase().includes(q));
            return filteredFields.length ? { ...r, fields: filteredFields } : null;
          })
          .filter(Boolean);
        return filteredReps.length ? { ...g, replicates: filteredReps } : null;
      })
      .filter(Boolean);
  }, [experiment, query]);

  // ── render ──────────────────────────────────────────────────────────────────

  return (
    <div className="em-root">
      {/* Header */}
      <div className="em-header">
        <span className="em-title">Experiment Manager</span>
        <button className="em-add-genotype-btn" onClick={handleAddGenotype} title="Add Genotype">
          <Plus size={14} />
        </button>
      </div>

      {/* Search */}
      <div className="em-search-wrapper">
        <Search size={12} className="em-search-icon" />
        <input
          className="em-search-input"
          placeholder="Search…"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        {query && <button className="em-search-clear" onClick={() => setQuery('')}><X size={11} /></button>}
      </div>

      {/* Tree */}
      <div className="em-tree">
        {filteredExperiment.map(genotype => (
          <GenotypeNode
            key={genotype.id}
            genotype={genotype}
            activeNodeId={activeNodeId}
            onSelect={handleSelect}
            onFileUpload={handleFileUpload}
            onRemove={handleRemove}
            onRename={handleRename}
            onAddReplicate={handleAddReplicate}
            onAddField={handleAddField}
            resultsByField={resultsByField}
          />
        ))}
      </div>

      {/* Progress */}
      <ProgressSection experiment={experiment} />

      {/* Analysis Settings + Run */}
      <AnalysisSettings
        config={config}
        setConfig={setConfig}
        onRun={handleRun}
        processing={processing}
        canRun={canRun}
      />
    </div>
  );
}
