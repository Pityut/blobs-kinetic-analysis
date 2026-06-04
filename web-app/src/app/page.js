"use client";
import React, { useState } from 'react';
import ExperimentManager from '@/components/ExperimentManager';
import Dashboard from '@/components/Dashboard';
import ErrorBoundary from '@/components/ErrorBoundary';
import { DEFAULT_CONFIG, runPipeline } from '@/utils/pipeline';
import * as XLSX from 'xlsx';
import { Download, ChevronRight } from 'lucide-react';
import ThemeToggle from '@/components/ThemeToggle';

function Breadcrumb({ selection }) {
  if (!selection) return null;
  const parts = [];
  if (selection.genotypeLabel) parts.push(selection.genotypeLabel);
  if (selection.replicateLabel) parts.push(selection.replicateLabel);
  if (selection.fieldLabel) parts.push(selection.fieldLabel);
  if (selection.trackLabel) parts.push(selection.trackLabel);
  if (parts.length === 0) return null;
  return (
    <div className="breadcrumb">
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          {i > 0 && <ChevronRight size={13} className="breadcrumb-sep" />}
          <span className={i === parts.length - 1 ? 'breadcrumb-active' : 'breadcrumb-item'}>{p}</span>
        </React.Fragment>
      ))}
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
    setSelection({
      genotypeLabel: node.genotypeId ? undefined : null, // resolved in ExperimentManager
      ...node,
    });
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
          <Breadcrumb selection={{
            genotypeLabel: selection.label && selection.type === 'genotype' ? selection.label : undefined,
            replicateLabel: selection.type === 'replicate' ? selection.label : undefined,
            fieldLabel: selection.type === 'field' ? selection.label : undefined,
            trackLabel: selection.type === 'track' ? selection.label : undefined,
          }} />
        )}

        {error && (
          <div className="glass-panel" style={{ padding: '16px', marginBottom: '24px', borderColor: 'var(--accent-red)' }}>
            <p style={{ color: 'var(--accent-red)' }}>{error}</p>
          </div>
        )}

        <ErrorBoundary>
          <Dashboard results={results} />
        </ErrorBoundary>
      </div>
    </div>
  );
}
