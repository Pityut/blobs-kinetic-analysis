"use client";
import React, { useState } from 'react';
import ExperimentManager from '@/components/ExperimentManager';
import Dashboard from '@/components/Dashboard';
import ErrorBoundary from '@/components/ErrorBoundary';
import { DEFAULT_CONFIG, runPipeline } from '@/utils/pipeline';
import * as XLSX from 'xlsx';
import { Download, ChevronRight } from 'lucide-react';
import ThemeToggle from '@/components/ThemeToggle';

function Breadcrumb({ selection, onNavigate }) {
  if (!selection) return null;

  // Build crumbs: root "Experiment" + hierarchy based on selection depth
  const crumbs = [
    { label: 'Experiment', nav: null },
  ];
  if (selection.genotypeLabel) {
    crumbs.push({
      label: selection.genotypeLabel,
      nav: { type: 'genotype', genotypeId: selection.genotypeId, label: selection.genotypeLabel, genotypeLabel: selection.genotypeLabel },
    });
  }
  if (selection.replicateLabel) {
    crumbs.push({
      label: selection.replicateLabel,
      nav: { type: 'replicate', genotypeId: selection.genotypeId, replicateId: selection.replicateId, label: selection.replicateLabel, genotypeLabel: selection.genotypeLabel, replicateLabel: selection.replicateLabel },
    });
  }
  if (selection.fieldLabel) {
    crumbs.push({
      label: selection.fieldLabel,
      nav: { type: 'field', genotypeId: selection.genotypeId, replicateId: selection.replicateId, fieldId: selection.fieldId, label: selection.fieldLabel, genotypeLabel: selection.genotypeLabel, replicateLabel: selection.replicateLabel, fieldLabel: selection.fieldLabel },
    });
  }
  if (selection.type === 'track' && selection.label) {
    crumbs.push({ label: selection.label, nav: null });
  }

  return (
    <div className="breadcrumb">
      {crumbs.map((crumb, i) => {
        const isLast = i === crumbs.length - 1;
        return (
          <React.Fragment key={i}>
            {i > 0 && <ChevronRight size={13} className="breadcrumb-sep" />}
            {!isLast ? (
              <button className="breadcrumb-item breadcrumb-link" onClick={() => onNavigate(crumb.nav)}>
                {crumb.label}
              </button>
            ) : (
              <span className="breadcrumb-active">{crumb.label}</span>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

export default function Home() {
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [results, setResults] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState(null);
  const [selection, setSelection] = useState(null);

  const handleRun = (files) => {
    if (files.length === 0) return;
    setProcessing(true);
    setError(null);

    setTimeout(() => {
      try {
        const out = [];
        for (const file of files) {
          const res = runPipeline(file.data, config);
          out.push({
            id: file.id,
            fieldId: file.fieldId,
            name: file.name,
            condition: file.condition,
            replicate: file.replicate,
            field: file.field,
            ...res,
          });
        }
        setResults(out);
      } catch (e) {
        console.error(e);
        setError(e.message || 'Processing failed. Check console.');
      } finally {
        setProcessing(false);
      }
    }, 0);
  };

  const handleExport = () => {
    if (!results) return;
    const wb = XLSX.utils.book_new();
    results.forEach(res => {
      const baseName = res.name.replace('.xlsx', '').substring(0, 24);
      if (res.trackSummary?.length > 0) {
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(res.trackSummary), `${baseName}_tracks`);
      }
      if (res.pointSummary?.length > 0) {
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(res.pointSummary), `${baseName}_pts`);
      }
      if (res.intervalSummary?.length > 0) {
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(res.intervalSummary), `${baseName}_iv`);
      }
      if (res.directionSummary?.length > 0) {
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(res.directionSummary), `${baseName}_dir`);
      }
    });
    XLSX.writeFile(wb, "Blob_Kinetics_Results.xlsx");
  };

  const handleSelectionChange = (node) => {
    setSelection(node);
  };

  return (
    <div className="layout-container">
      <ExperimentManager
        config={config}
        setConfig={setConfig}
        onRun={handleRun}
        processing={processing}
        onSelectionChange={handleSelectionChange}
        results={results}
      />
      <div className="main-content">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <div>
            <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>Blob Kinetics Dashboard</h1>
            <p style={{ color: 'var(--text-secondary)' }}>Configure parameters and run analysis to compute dI/dt kinetics.</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {results && (
              <button className="btn btn-success" onClick={handleExport}>
                <Download size={18} /> Export Excel
              </button>
            )}
            <ThemeToggle />
          </div>
        </div>

        {selection && (
          <Breadcrumb selection={selection} onNavigate={setSelection} />
        )}

        {error && (
          <div className="glass-panel" style={{ padding: '16px', marginBottom: '24px', borderColor: 'var(--accent-red)' }}>
            <p style={{ color: 'var(--accent-red)' }}>{error}</p>
          </div>
        )}

        <ErrorBoundary>
          <Dashboard results={results} selection={selection} />
        </ErrorBoundary>
      </div>
    </div>
  );
}
