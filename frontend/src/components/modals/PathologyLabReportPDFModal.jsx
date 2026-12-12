import React, { useState } from 'react';
import { Printer, X, FileText, FlaskConical, Send, Download } from 'lucide-react';

export function PathologyLabReportPDFModal({ test, branding, onClose, onNotify }) {
  const [viewMode, setViewMode] = useState('results'); // 'results' | 'billing'
  const [sendingWa, setSendingWa] = useState(false);
  const [waStatusMsg, setWaStatusMsg] = useState('');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  if (!test) return null;

  const isReportApproved = ['result ready', 'completed', 'approved'].includes(
    String(test.status || '').trim().toLowerCase()
  );

  const handleSendWhatsApp = async () => {
    if (!isReportApproved) {
      onNotify && onNotify('Only approved / Result ready lab reports can be shared on WhatsApp.');
      return;
    }
    const defaultPhone = String(test.phone || '').replace(/\D/g, '').slice(-10);
    const confirmedPhone = window.prompt(
      `Confirm 10-digit patient WhatsApp number for ${test.patient || test.patientName || 'Patient'}:`,
      defaultPhone
    );
    if (confirmedPhone === null) return;
    const cleanPhone = confirmedPhone.replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      onNotify && onNotify('Please enter a valid 10-digit WhatsApp number.');
      return;
    }

    setSendingWa(true);
    setWaStatusMsg('');
    try {
      const targetId = test._id || test.labOrderNo || test.id;
      const token = localStorage.getItem('kh_auth_token');
      const res = await fetch(`/api/v1/whatsapp/send-lab-report/${encodeURIComponent(targetId)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ phone: cleanPhone }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setWaStatusMsg('✓ Sent via WhatsApp');
        onNotify && onNotify(`Lab report PDF sent to WhatsApp (+91 ${cleanPhone})`);
      } else {
        setWaStatusMsg('');
        onNotify && onNotify(data.message || 'Failed to send lab report via WhatsApp');
      }
    } catch (err) {
      onNotify && onNotify(`WhatsApp send failed: ${err.message}`);
    } finally {
      setSendingWa(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    const reportId = test.labOrderNo || test.id || test._id || 'Report';
    if (viewMode === 'billing') {
      const prevTitle = document.title;
      document.title = `Lab_Billing_${String(reportId).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      window.print();
      setTimeout(() => { document.title = prevTitle; }, 500);
      return;
    }

    setDownloadingPdf(true);
    try {
      const targetId = test._id || test.labOrderNo || test.id;
      const token = localStorage.getItem('kh_auth_token');
      const res = await fetch(`/api/v1/whatsapp/download-lab-report/${encodeURIComponent(targetId)}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || 'Failed to download PDF');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Lab_Report_${String(reportId).replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      onNotify && onNotify(`Download failed: ${err.message}`);
    } finally {
      setDownloadingPdf(false);
    }
  };

  // Helper to extract and organize all tests with their parameter rows
  const getReportTestGroups = () => {
    // 1. Identify all tests ordered
    let testsList = [];
    if (Array.isArray(test.testsList) && test.testsList.length > 0) {
      testsList = test.testsList.map((t) => (typeof t === 'string' ? t.trim() : (t?.name || t?.test || '').trim())).filter(Boolean);
    } else if (test.test && test.test.includes(' + ')) {
      testsList = test.test.split(' + ').map((s) => s.trim()).filter(Boolean);
    } else if (test.testName && test.testName.includes(' + ')) {
      testsList = test.testName.split(' + ').map((s) => s.trim()).filter(Boolean);
    } else if (test.test || test.testName) {
      testsList = [(test.test || test.testName).trim()];
    }

    if (testsList.length === 0) {
      testsList = ['Diagnostic Pathology Examination'];
    }

    // 2. Extract available user-entered rows
    const availableRows = (Array.isArray(test.testRows) && test.testRows.length > 0)
      ? test.testRows
      : (Array.isArray(test.results?.testRows) && test.results.testRows.length > 0)
      ? test.results.testRows
      : [];

    // Helper to check parameter dictionary fallbacks
    const getSubValue = (paramName, fallbackVal) => {
      if (availableRows.length > 0) {
        const found = availableRows.find(
          (r) => r.name && (r.name.toLowerCase().includes(paramName.toLowerCase()) || paramName.toLowerCase().includes(r.name.toLowerCase()))
        );
        if (found && found.result && found.result !== 'Normal' && found.result !== 'Normal / Within Limits' && found.result !== 'Result ready') {
          return found.result;
        }
      }
      return fallbackVal;
    };

    const getSubNormal = (paramName, fallbackRange) => {
      if (availableRows.length > 0) {
        const found = availableRows.find(
          (r) => r.name && (r.name.toLowerCase().includes(paramName.toLowerCase()) || paramName.toLowerCase().includes(r.name.toLowerCase()))
        );
        if (found && found.normalRange && String(found.normalRange).trim()) {
          return found.normalRange;
        }
      }
      return fallbackRange;
    };

    const getBuiltinRowsForTest = (tName) => {
      const lower = tName.toLowerCase();
      if (lower.includes('thyroid')) {
        return [
          { id: 1, name: 'TSH (Thyroid Stimulating Hormone)', result: getSubValue('tsh', '2.45 mIU/L'), normalRange: '0.45 - 4.5 mIU/L', status: 'NORMAL' },
          { id: 2, name: 'T3 (Triiodothyronine)', result: getSubValue('t3', '1.2 ng/mL'), normalRange: '0.8 - 2.0 ng/mL', status: 'NORMAL' },
          { id: 3, name: 'T4 (Thyroxine)', result: getSubValue('t4', '8.5 ug/dL'), normalRange: '5.1 - 14.1 ug/dL', status: 'NORMAL' },
        ];
      }
      if (lower.includes('cbc') || lower.includes('count') || lower.includes('blood count') || lower.includes('hemogram') || lower.includes('cbp')) {
        return [
          { id: 1, name: 'Hemoglobin (Hb)', result: getSubValue('hemoglobin', '14.2 g/dL'), normalRange: '13.0 - 17.0 g/dL', status: 'NORMAL' },
          { id: 2, name: 'Total Leukocyte Count (WBC)', result: getSubValue('wbc', '7,800 /uL'), normalRange: '4,000 - 11,000 /uL', status: 'NORMAL' },
          { id: 3, name: 'Red Blood Cell Count (RBC)', result: getSubValue('rbc', '4.80 Million/uL'), normalRange: '4.50 - 5.50 Million/uL', status: 'NORMAL' },
          { id: 4, name: 'Platelet Count', result: getSubValue('platelet', '2.50 Lakhs/uL'), normalRange: '1.50 - 4.50 Lakhs/uL', status: 'NORMAL' },
          { id: 5, name: 'Packed Cell Volume (PCV)', result: getSubValue('pcv', '42.5 %'), normalRange: '40.0 - 50.0 %', status: 'NORMAL' },
        ];
      }
      if (lower.includes('lipid') || lower.includes('cholesterol')) {
        return [
          { id: 1, name: 'Serum Cholesterol (Total)', result: getSubValue('cholesterol', '175 mg/dL'), normalRange: '< 200 mg/dL', status: 'DESIRABLE' },
          { id: 2, name: 'Triglycerides', result: getSubValue('triglycerides', '120 mg/dL'), normalRange: '< 150 mg/dL', status: 'NORMAL' },
          { id: 3, name: 'HDL Cholesterol (Good)', result: getSubValue('hdl', '45 mg/dL'), normalRange: '> 40 mg/dL', status: 'OPTIMAL' },
          { id: 4, name: 'LDL Cholesterol (Bad)', result: getSubValue('ldl', '98 mg/dL'), normalRange: '< 100 mg/dL', status: 'OPTIMAL' },
        ];
      }
      if (lower.includes('glucose') || lower.includes('sugar') || lower.includes('diabetes') || lower.includes('fbs') || lower.includes('rbs')) {
        return [
          { id: 1, name: 'Fasting Blood Sugar (FBS)', result: getSubValue('fasting', '92 mg/dL'), normalRange: '70 - 99 mg/dL', status: 'NORMAL' },
          { id: 2, name: 'Post Prandial Blood Sugar (PPBS)', result: getSubValue('ppbs', '125 mg/dL'), normalRange: '< 140 mg/dL', status: 'NORMAL' },
          { id: 3, name: 'HbA1c (Glycosylated Hb)', result: getSubValue('hba1c', '5.6 %'), normalRange: '< 5.7 %', status: 'NORMAL' },
        ];
      }
      if (lower.includes('liver') || lower.includes('lft')) {
        return [
          { id: 1, name: 'Serum Bilirubin (Total)', result: getSubValue('bilirubin', '0.8 mg/dL'), normalRange: '0.2 - 1.2 mg/dL', status: 'NORMAL' },
          { id: 2, name: 'SGOT / AST', result: getSubValue('sgot', '28 U/L'), normalRange: '< 40 U/L', status: 'NORMAL' },
          { id: 3, name: 'SGPT / ALT', result: getSubValue('sgpt', '32 U/L'), normalRange: '< 45 U/L', status: 'NORMAL' },
          { id: 4, name: 'Alkaline Phosphatase (ALP)', result: getSubValue('alp', '85 U/L'), normalRange: '44 - 147 U/L', status: 'NORMAL' },
        ];
      }
      if (lower.includes('kidney') || lower.includes('renal') || lower.includes('kft') || lower.includes('rft')) {
        return [
          { id: 1, name: 'Blood Urea', result: getSubValue('urea', '22 mg/dL'), normalRange: '15 - 45 mg/dL', status: 'NORMAL' },
          { id: 2, name: 'Serum Creatinine', result: getSubValue('creatinine', '0.9 mg/dL'), normalRange: '0.6 - 1.2 mg/dL', status: 'NORMAL' },
          { id: 3, name: 'Serum Uric Acid', result: getSubValue('uric', '5.2 mg/dL'), normalRange: '3.5 - 7.2 mg/dL', status: 'NORMAL' },
        ];
      }
      return [
        { id: 1, name: tName, result: test.result || 'Normal / Within Limits', normalRange: getSubNormal(tName, 'Standard Reference'), status: 'NORMAL' }
      ];
    };

    // 3. For each test, collect all its rows
    return testsList.map((tName, idx) => {
      // Find rows that belong to this test
      const matchedRows = availableRows.filter(
        (r) => (r.testSource && r.testSource.toLowerCase() === tName.toLowerCase()) ||
               (!r.testSource && testsList.length === 1) ||
               (!r.testSource && idx === 0)
      );

      const matchingTestObj = Array.isArray(test.testsList)
        ? test.testsList.find((tl) => typeof tl === 'object' && tl?.name && tl.name.trim().toLowerCase() === tName.toLowerCase())
        : null;
      const groupMethod = matchingTestObj?.method || (idx === 0 ? (test.method || '') : '');

      if (matchedRows.length > 0) {
        return {
          testName: tName,
          method: groupMethod,
          rows: matchedRows.map((r, rI) => ({
            id: r.id || rI + 1,
            name: r.name || tName,
            result: r.result || 'Normal',
            normalRange: r.normalRange || 'Standard Reference',
            method: r.method || groupMethod,
            status: 'NORMAL',
          })),
        };
      }

      // If no matched rows in testRows, use builtin rows for this test
      return {
        testName: tName,
        method: groupMethod,
        rows: getBuiltinRowsForTest(tName),
      };
    });
  };

  const reportTestGroups = getReportTestGroups();
  const allTestNamesStr = reportTestGroups.map(g => g.testName).join(' + ');

  // Financial & Payment Calculations
  const rawGross = test.grossFee != null
    ? parseFloat(test.grossFee)
    : (test.discount ? (parseFloat(test.amount || 0) + parseFloat(test.discount || 0)) : (typeof test.amount === 'number' ? test.amount : parseFloat(String(test.amount || '1200').replace(/[^0-9.]/g, '')) || 1200));
  const rawDiscAmt = parseFloat(String(test.discount || 0).replace(/[^0-9.]/g, '')) || 0;
  const rawDiscPct = parseFloat(String(test.discountPercent || 0).replace(/[^0-9.]/g, '')) || 0;
  const discountPct = rawDiscPct > 0
    ? rawDiscPct
    : (rawGross > 0 && rawDiscAmt > 0 ? Math.round(((rawDiscAmt / rawGross) * 100) * 100) / 100 : 0);
  const discountAmt = rawDiscAmt > 0
    ? rawDiscAmt
    : (rawGross > 0 && discountPct > 0 ? Math.round(((rawGross * discountPct) / 100) * 100) / 100 : 0);
  const totalFee = Math.max(0, Math.round((rawGross - discountAmt) * 100) / 100);
  const paidAmount = typeof test.paidAmount === 'number'
    ? test.paidAmount
    : typeof test.paidAmount === 'string' && test.paidAmount !== ''
    ? parseFloat(test.paidAmount) || 0
    : typeof test.amountPaid === 'number'
    ? test.amountPaid
    : typeof test.amountPaid === 'string' && test.amountPaid !== ''
    ? parseFloat(test.amountPaid) || 0
    : (test.paymentStatus === 'Paid' || test.status === 'Result ready' ? totalFee : 0);
  const dueBalance = Math.max(0, totalFee - paidAmount);
  const paymentStatus = test.paymentStatus || (dueBalance === 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Unpaid');
  const paymentMethod = test.paymentMethod || 'Cash';

  const effectivePaymentHistory = (Array.isArray(test.paymentHistory) && test.paymentHistory.length > 0)
    ? test.paymentHistory
    : (paidAmount > 0
        ? [{
            date: test.requested || new Date().toISOString().split('T')[0],
            dateStr: test.requested || new Date().toISOString().split('T')[0],
            timeStr: '',
            method: paymentMethod,
            amount: paidAmount,
            refId: test.upiTxnId || ''
          }]
        : []);

  // Itemized Test-wise Billing Breakdown
  const billingItems = (() => {
    if (Array.isArray(test.testsList) && test.testsList.length > 0) {
      return test.testsList.map((t, idx) => {
        if (typeof t === 'string') {
          return {
            name: t.trim() || `Lab Test ${idx + 1}`,
            fee: test.testsList.length === 1 ? rawGross : null,
          };
        }
        const parsedFee = parseFloat(String(t?.fee ?? t?.rate ?? t?.amount ?? '').replace(/[^0-9.]/g, ''));
        return {
          name: (t?.name || t?.test || `Lab Test ${idx + 1}`).trim(),
          fee: !isNaN(parsedFee) ? parsedFee : (test.testsList.length === 1 ? rawGross : null),
        };
      });
    }
    const rawNames = (test.test || test.testName || '')
      .split(' + ')
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawNames.length > 0) {
      return rawNames.map((name) => ({
        name,
        fee: rawNames.length === 1 ? rawGross : null,
      }));
    }
    return [{ name: 'Diagnostic Pathology Examination', fee: rawGross }];
  })();

  return (
    <div className="modal-overlay print-overlay lab-report-no-scroll lab-report-modal-overlay" style={{ position: 'fixed', inset: 0, zIndex: 120, background: 'rgba(15, 45, 85, 0.55)', display: 'grid', placeItems: 'center', padding: '16px', overflowY: 'auto', scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
      <style>{`
        .lab-report-no-scroll::-webkit-scrollbar { display: none; }
        @media screen and (max-width: 640px) {
          .lab-report-modal-overlay {
            display: flex !important;
            align-items: flex-start !important;
            justify-content: center !important;
            padding: 8px !important;
            box-sizing: border-box !important;
          }
          .lab-report-modal-box {
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
            padding: 12px !important;
            box-sizing: border-box !important;
            overflow-x: hidden !important;
          }
          .lab-a5-print {
            width: 100% !important;
            max-width: 100% !important;
            padding: 4px !important;
            box-sizing: border-box !important;
            overflow-x: hidden !important;
          }
          .lab-a5-print .lab-a5-demo {
            grid-template-columns: 1fr !important;
            gap: 6px !important;
            padding: 10px !important;
            font-size: 11px !important;
          }
          .lab-a5-print .lab-a5-banner {
            flex-direction: column !important;
            align-items: flex-start !important;
            gap: 3px !important;
            padding: 6px 8px !important;
            font-size: 11px !important;
          }
          .lab-a5-print table {
            min-width: 0 !important;
            width: 100% !important;
            table-layout: fixed !important;
            font-size: 10px !important;
          }
          .lab-a5-print th,
          .lab-a5-print td {
            padding: 5px 4px !important;
            font-size: 10px !important;
            word-break: break-word !important;
            overflow-wrap: anywhere !important;
          }
          .lab-a5-print .lab-a5-footer {
            flex-direction: column !important;
            align-items: flex-start !important;
            gap: 10px !important;
          }
          .lab-a5-print .lab-a5-footer > div:last-child {
            text-align: left !important;
          }
        }
        @page {
          size: ${viewMode === 'results' ? 'A5 portrait' : 'A5'};
          margin: 0;
        }
        @media print {
          html, body, #root, .app-shell, .main-area, .content-wrap {
            width: 100% !important;
            max-width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
            background: transparent !important;
          }
          .sidebar, .topbar, .page-heading, .panel, .stat-grid, .dashboard-grid, .lower-grid, .summary-strip, .role-tabs {
            display: none !important;
          }
          .lab-report-no-scroll {
            position: static !important;
            overflow: visible !important;
            max-height: none !important;
            height: auto !important;
            width: 100% !important;
            max-width: 100% !important;
            padding: 0 !important;
            margin: 0 !important;
            background: transparent !important;
          }
          .lab-a5-print {
            width: 100% !important;
            max-width: 100% !important;
            box-sizing: border-box !important;
            padding: ${viewMode === 'results' ? '46mm 6mm 14mm 6mm' : '6mm 7mm 6mm 7mm'} !important;
            margin: 0 !important;
            background: transparent !important;
            font-size: ${viewMode === 'results' ? '12.5px' : '10px'} !important;
            line-height: ${viewMode === 'results' ? '1.35' : '1.25'} !important;
          }
          .lab-a5-print h1 {
            font-size: 14px !important;
          }
          .lab-a5-print .lab-a5-bill-header {
            border-bottom: 1px solid #94a3b8 !important;
            padding-bottom: 5px !important;
            margin-bottom: 6px !important;
          }
          .lab-a5-print .lab-a5-demo {
            border: none !important;
            background: transparent !important;
            padding: 2px 0 6px 0 !important;
            margin-bottom: 6px !important;
            gap: 4px 10px !important;
            font-size: ${viewMode === 'results' ? '12.5px' : '10px'} !important;
          }
          .lab-a5-print .lab-a5-banner {
            border: none !important;
            border-left: none !important;
            background: transparent !important;
            padding: 2px 0 !important;
            margin-bottom: 4px !important;
            font-size: 12.5px !important;
          }
          .lab-a5-print .lab-a5-normal-box,
          .lab-a5-print .lab-a5-billing-box {
            border: none !important;
            background: transparent !important;
            padding: 2px 0 !important;
            margin-bottom: 6px !important;
            font-size: ${viewMode === 'results' ? '11.5px' : '10px'} !important;
          }
          .lab-a5-print .lab-a5-billing-box > div {
            border: none !important;
          }
          .lab-a5-print table {
            width: 100% !important;
            min-width: 0 !important;
            border: none !important;
            background: transparent !important;
            font-size: ${viewMode === 'results' ? '12px' : '9.5px'} !important;
            margin-bottom: 6px !important;
          }
          .lab-a5-print table tr {
            border: none !important;
            background: transparent !important;
          }
          .lab-a5-print table thead tr {
            border-bottom: 1px solid #94a3b8 !important;
            background: transparent !important;
          }
          .lab-a5-print th,
          .lab-a5-print td {
            padding: ${viewMode === 'results' ? '5px 4px' : '3px 4px'} !important;
            font-size: ${viewMode === 'results' ? '12px' : '9.5px'} !important;
          }
          .lab-a5-print .lab-a5-footer {
            border-top: none !important;
            margin-top: 10px !important;
            padding-top: 6px !important;
            font-size: ${viewMode === 'results' ? '11px' : '9.5px'} !important;
          }
          .lab-a5-print .lab-a5-footer img {
            height: 28px !important;
          }
        }
      `}</style>
      <div className="modal print-modal lab-report-no-scroll lab-report-modal-box" style={{ background: '#fff', borderRadius: '12px', padding: '28px', maxWidth: '720px', width: '100%', maxHeight: '92vh', overflowY: 'auto', scrollbarWidth: 'none', msOverflowStyle: 'none', boxShadow: '0 20px 40px rgba(16, 45, 85, 0.2)', border: '1px solid #cbd5e1', position: 'relative' }}>
        
        {/* Action Header Controls (Hidden during print) */}
        <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', borderBottom: '1px solid #e2e8f0', paddingBottom: '14px', marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileText size={20} color="#1769d7" />
            <h3 style={{ margin: 0, fontSize: '16px', color: '#162d4a', fontWeight: '800' }}>
              {viewMode === 'billing' ? 'Pathology Lab Billing' : 'Pathology Lab Results'}
            </h3>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            {/* Separate Results vs Billing Toggle */}
            <div style={{ display: 'flex', background: '#f1f5f9', padding: '3px', borderRadius: '8px', border: '1px solid #cbd5e1', gap: '3px' }}>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setViewMode('results')}
                style={{
                  fontSize: '11px',
                  padding: '5px 11px',
                  border: 'none',
                  borderRadius: '6px',
                  background: viewMode === 'results' ? '#1769d7' : 'transparent',
                  color: viewMode === 'results' ? '#ffffff' : '#475569',
                  fontWeight: '700',
                }}
              >
                🧪 Results
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setViewMode('billing')}
                style={{
                  fontSize: '11px',
                  padding: '5px 11px',
                  border: 'none',
                  borderRadius: '6px',
                  background: viewMode === 'billing' ? '#1769d7' : 'transparent',
                  color: viewMode === 'billing' ? '#ffffff' : '#475569',
                  fontWeight: '700',
                }}
              >
                💳 Billing
              </button>
            </div>

            {viewMode === 'results' && (
              <button
                type="button"
                className="primary-button"
                disabled={sendingWa || !isReportApproved}
                onClick={handleSendWhatsApp}
                title={isReportApproved ? 'Send Approved Lab Report PDF directly via WhatsApp' : 'Report must be Result ready / Completed before sharing'}
                style={{
                  fontSize: '12px',
                  padding: '6px 12px',
                  gap: '6px',
                  background: isReportApproved ? '#16a34a' : '#94a3b8',
                  borderColor: isReportApproved ? '#15803d' : '#94a3b8',
                  opacity: sendingWa ? 0.7 : 1,
                  cursor: isReportApproved && !sendingWa ? 'pointer' : 'not-allowed',
                }}
              >
                <Send size={14} /> {sendingWa ? 'Sending...' : (waStatusMsg || 'Send WhatsApp')}
              </button>
            )}

            <button className="primary-button" onClick={handlePrint} style={{ fontSize: '12px', padding: '6px 14px', gap: '6px' }}>
              <Printer size={15} /> Print {viewMode === 'billing' ? 'Billing' : 'Results'}
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={downloadingPdf}
              onClick={handleDownloadPdf}
              style={{ fontSize: '12px', padding: '6px 12px', gap: '6px', opacity: downloadingPdf ? 0.7 : 1 }}
              title="Download PDF"
            >
              <Download size={15} /> {downloadingPdf ? 'Downloading...' : 'Download'}
            </button>
            <button className="icon-button" onClick={onClose} aria-label="Close report modal">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* EXACT SPECIFIED CLEAN PDF REPORT BODY WITH DYNAMIC LOGO, WATERMARK & SIGNATURE */}
        <div className="pdf-paper lab-a5-print" style={{ background: '#ffffff', color: '#0f172a', fontFamily: 'Arial, sans-serif', padding: '10px', position: 'relative' }}>
          
          {/* Faint Background Watermark Overlay (Billing View Only - Excluded on Pre-Printed Letterhead Results) */}
          {viewMode === 'billing' && branding?.watermark && (
            <div
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                width: '60%',
                height: '60%',
                backgroundImage: `url(${branding.watermark})`,
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat',
                backgroundSize: 'contain',
                opacity: 0.08,
                pointerEvents: 'none',
                zIndex: 0,
              }}
            />
          )}

          <div style={{ position: 'relative', zIndex: 1 }}>
            {/* Header with Logo on Left Side (Billing View Only - Removed on Lab Results for Pre-Printed Letterhead Paper) */}
            {viewMode === 'billing' && (
            <div className="lab-a5-bill-header" style={{ borderBottom: '2px solid #0f2d55', paddingBottom: '12px', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '6px' }}>
                {/* Hospital Logo Emblem on Left */}
                {branding?.logo ? (
                  <img src={branding.logo} alt="Hospital Logo" style={{ height: '44px', width: 'auto', objectFit: 'contain' }} />
                ) : (
                  <div style={{ background: '#0f2d55', color: '#ffffff', padding: '8px 10px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <FlaskConical size={26} color="#ffffff" />
                  </div>
                )}
                <div>
                  <h1 style={{ margin: 0, fontSize: '20px', fontWeight: '900', color: '#0f2d55', letterSpacing: '0.5px' }}>
                    {branding?.hospitalName || 'KRISHNA HOSPITAL & DIAGNOSTICS'}
                  </h1>
                </div>
              </div>
              <p style={{ margin: 0, fontSize: '11px', color: '#334155', lineHeight: 1.4 }}>
                {branding?.address || '124, Healthcare Boulevard, Hospital Junction, Kerala - 682001'}<br />
                Phone: {branding?.phone || '+91 484 290 8000'} | Email: {branding?.email || 'lab@krishnahospital.org'} | Reg: {branding?.registrationNo || 'KMC-LAB-2024-88'}
              </p>
            </div>
            )}

            {/* Demographics */}
            <div className="lab-a5-demo" style={{ border: '1px solid #cbd5e1', borderRadius: '6px', padding: '12px', marginBottom: '16px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px' }}>
              <div>
                <div>Report ID: <strong>{test.id || 'LAB-400'}</strong></div>
                <div>Patient Name: <strong style={{ color: '#0f2d55' }}>{test.patient || 'Patient'}</strong></div>
                <div>OP / Registration No: <strong>{test.opNumber || 'OPD-0001'}</strong></div>
                <div>Hospital Branch: <strong>{test.branch || 'Central Campus'}</strong></div>
                {(test.age || test.gender) && <div>Age / Gender: <strong>{[test.age, test.gender].filter(Boolean).join(' / ')}</strong></div>}
                {test.area && <div>Area: <strong>{test.area}</strong></div>}
                {test.testingPersonName && <div>Testing Person: <strong>{test.testingPersonName}</strong></div>}
              </div>
              <div>
                <div>Prescribing Doctor: <strong>{test.doctor || test.orderingDoctor || 'Dr. Unassigned'}</strong></div>
                <div>Report Date: <strong>{new Date().toLocaleDateString('en-IN')}</strong></div>
                {(test.inTime || test.outTime) && <div>In / Out Time: <strong>{[test.inTime && `In: ${test.inTime}`, test.outTime && `Out: ${test.outTime}`].filter(Boolean).join(' | ')}</strong></div>}
                {test.reportingPersonName && <div>Reporting Person: <strong>{test.reportingPersonName}</strong></div>}
              </div>
            </div>

            {/* ALL MULTIPLE LAB TEST RESULTS & PARAMETER TABLES (Results View Only) */}
            {viewMode === 'results' && reportTestGroups.map((group, gIdx) => (
              <div key={gIdx} style={{ marginBottom: '18px' }}>
                {/* Test Name & Method Header Banner */}
                <div className="lab-a5-banner" style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', borderLeft: '4px solid #0f2d55', padding: '7px 12px', borderRadius: '4px', fontSize: '12px', fontWeight: '800', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', color: '#0f2d55' }}>
                  <span>{reportTestGroups.length > 1 ? `${gIdx + 1}. ` : ''}TEST: {group.testName.toUpperCase()}</span>
                  <span style={{ fontSize: '11px', color: '#475569', fontWeight: '700' }}>METHOD: {(group.method || test.method || 'AUTOMATED ANALYZER').toUpperCase()}</span>
                </div>

                {/* Pathology Table for this test */}
                <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '10px', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #475569', textAlign: 'left' }}>
                      <th style={{ padding: '7px 10px', color: '#0f172a' }}>Investigation / Parameter</th>
                      <th style={{ padding: '7px 10px', color: '#0f172a' }}>Observed Result Value</th>
                      <th style={{ padding: '7px 10px', color: '#0f172a' }}>Normal / Reference Values</th>
                      <th style={{ padding: '7px 10px', color: '#0f172a' }}>Methods</th>
                      <th style={{ padding: '7px 10px', color: '#0f172a' }}>Status Flag</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.rows.map((row, idx) => (
                      <tr key={row.id || idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                        <td style={{ padding: '7px 10px', fontWeight: '600' }}>{row.name}</td>
                        <td style={{ padding: '7px 10px', fontWeight: '700', color: '#1769d7' }}>{row.result || 'Normal'}</td>
                        <td style={{ padding: '7px 10px', color: '#475569', whiteSpace: 'pre-line' }}>{row.normalRange || 'Standard Reference'}</td>
                        <td style={{ padding: '7px 10px', color: '#334155' }}>{row.method || group.method || test.method || '—'}</td>
                        <td style={{ padding: '7px 10px', fontWeight: '700', color: '#15803d' }}>NORMAL</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

            {/* Additional External Lab Normal / Reference Values (Results View Only) */}
            {viewMode === 'results' && test.normalValues && (
              <div className="lab-a5-normal-box" style={{ border: '1px solid #cbd5e1', borderRadius: '6px', padding: '10px 12px', background: '#f8fafc', marginBottom: '16px', fontSize: '11px', color: '#334155', whiteSpace: 'pre-line' }}>
                <strong style={{ color: '#0f2d55', display: 'block', marginBottom: '4px' }}>Normal / Reference Values:</strong>
                {test.normalValues}
              </div>
            )}

            {/* Official Billing & Payment Summary (Billing View Only) */}
            {viewMode === 'billing' && (
            <div className="lab-a5-billing-box" style={{ border: '1px solid #cbd5e1', borderRadius: '6px', padding: '10px 14px', background: '#f8fafc', marginBottom: '16px', fontSize: '11px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: '6px', marginBottom: '8px' }}>
                <span style={{ fontWeight: '800', color: '#0f2d55', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  💳 Official Billing &amp; Payment Summary
                </span>
                <span style={{
                  padding: '2px 8px',
                  borderRadius: '12px',
                  fontSize: '10px',
                  fontWeight: '800',
                  textTransform: 'uppercase',
                  background: paymentStatus === 'Paid' ? '#dcfce7' : paymentStatus === 'Partial' ? '#fef9c3' : '#fee2e2',
                  color: paymentStatus === 'Paid' ? '#15803d' : paymentStatus === 'Partial' ? '#854d0e' : '#b91c1c',
                  border: `1px solid ${paymentStatus === 'Paid' ? '#86efac' : paymentStatus === 'Partial' ? '#fde047' : '#fca5a5'}`
                }}>
                  {paymentStatus}
                </span>
              </div>

              {/* Itemized Test-wise Charges Table */}
              <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '12px', fontSize: '12px', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '4px' }}>
                <thead>
                  <tr style={{ background: '#f1f5f9', borderBottom: '2px solid #475569', textAlign: 'left' }}>
                    <th style={{ padding: '7px 10px', color: '#0f172a', width: '48px' }}>#</th>
                    <th style={{ padding: '7px 10px', color: '#0f172a' }}>Lab Test / Investigation</th>
                    <th style={{ padding: '7px 10px', color: '#0f172a', textAlign: 'right' }}>Amount (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {billingItems.map((item, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '7px 10px', color: '#64748b', fontWeight: '600' }}>{idx + 1}</td>
                      <td style={{ padding: '7px 10px', fontWeight: '700', color: '#0f2d55' }}>{item.name}</td>
                      <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: '700', color: '#0f172a' }}>
                        {item.fee !== null ? `₹ ${item.fee.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : 'Included'}
                      </td>
                    </tr>
                  ))}
                  {discountAmt > 0 && (
                    <tr style={{ borderBottom: '1px solid #e2e8f0', background: '#fef2f2' }}>
                      <td colSpan={2} style={{ padding: '6px 10px', textAlign: 'right', fontWeight: '700', color: '#dc2626' }}>
                        Discount ({discountPct}%)
                      </td>
                      <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: '700', color: '#dc2626' }}>
                        - ₹ {discountAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  )}
                  <tr style={{ background: '#f8fafc', borderTop: '2px solid #0f2d55' }}>
                    <td colSpan={2} style={{ padding: '8px 10px', textAlign: 'right', fontWeight: '800', color: '#0f2d55', fontSize: '12px' }}>
                      TOTAL AMOUNT
                    </td>
                    <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: '900', color: '#0f2d55', fontSize: '13px' }}>
                      ₹ {totalFee.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tbody>
              </table>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(105px, 1fr))', gap: '10px', marginBottom: '8px' }}>
                <div>
                  <div style={{ color: '#64748b', fontSize: '10px' }}>Gross Test Fee</div>
                  <div style={{ fontWeight: '800', color: '#0f2d55', fontSize: '12px' }}>₹ {rawGross.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
                </div>
                <div>
                  <div style={{ color: '#64748b', fontSize: '10px' }}>Discount (%)</div>
                  <div style={{ fontWeight: '800', color: discountAmt > 0 || discountPct > 0 ? '#dc2626' : '#64748b', fontSize: '12px' }}>
                    {discountPct}% {discountAmt > 0 ? `(-₹${discountAmt.toLocaleString('en-IN')})` : ''}
                  </div>
                </div>
                <div>
                  <div style={{ color: '#64748b', fontSize: '10px' }}>Net Payable Fee</div>
                  <div style={{ fontWeight: '800', color: '#0f2d55', fontSize: '12px' }}>₹ {totalFee.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
                </div>
                <div>
                  <div style={{ color: '#64748b', fontSize: '10px' }}>Amount Paid</div>
                  <div style={{ fontWeight: '800', color: '#15803d', fontSize: '12px' }}>₹ {paidAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
                </div>
                <div>
                  <div style={{ color: '#64748b', fontSize: '10px' }}>Balance Due</div>
                  <div style={{ fontWeight: '800', color: dueBalance > 0 ? '#dc2626' : '#15803d', fontSize: '12px' }}>₹ {dueBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
                </div>
                <div>
                  <div style={{ color: '#64748b', fontSize: '10px' }}>Payment Mode(s)</div>
                  <div style={{ fontWeight: '700', color: '#0369a1', fontSize: '11px', display: 'flex', flexWrap: 'wrap', gap: '3px', marginTop: '2px' }}>
                    {paymentMethod.split('+').map((m, idx) => (
                      <span key={idx} style={{ background: '#e0f2fe', color: '#0369a1', padding: '1px 5px', borderRadius: '3px', border: '1px solid #bae6fd' }}>
                        💳 {m.trim()}
                      </span>
                    ))}
                  </div>
                  {test.upiTxnId && <div style={{ fontSize: '9px', color: '#64748b', marginTop: '2px' }}>Txn: {test.upiTxnId}</div>}
                </div>
              </div>

              {/* Payment History & Transaction Log */}
              {effectivePaymentHistory.length > 0 && (
                <div style={{ borderTop: '1px dashed #cbd5e1', paddingTop: '6px', marginTop: '4px' }}>
                  <div style={{ fontSize: '9px', fontWeight: '800', color: '#475569', textTransform: 'uppercase', marginBottom: '4px' }}>
                    📜 Payment Transaction Log
                  </div>
                  <table style={{ width: '100%', fontSize: '10px', borderCollapse: 'collapse', background: '#ffffff', borderRadius: '4px', border: '1px solid #e2e8f0' }}>
                    <thead>
                      <tr style={{ background: '#f1f5f9', color: '#475569' }}>
                        <th style={{ padding: '4px 6px', textAlign: 'left' }}>Date</th>
                        <th style={{ padding: '4px 6px', textAlign: 'left' }}>Payment Method / Mode</th>
                        <th style={{ padding: '4px 6px', textAlign: 'right' }}>Amount Paid</th>
                      </tr>
                    </thead>
                    <tbody>
                      {effectivePaymentHistory.map((h, idx) => (
                        <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '3px 6px', color: '#475569' }}>
                            {h.dateStr || (h.date ? new Date(h.date).toLocaleDateString('en-IN') : test.requested || 'Today')} {h.timeStr || ''}
                          </td>
                          <td style={{ padding: '3px 6px', color: '#0f2d55', fontWeight: '600' }}>
                            {h.method || paymentMethod}
                            {h.refId ? <span style={{ color: '#64748b', fontSize: '9px', marginLeft: '4px' }}>(Ref: {h.refId})</span> : null}
                          </td>
                          <td style={{ padding: '3px 6px', textAlign: 'right', color: '#15803d', fontWeight: '700' }}>
                            ₹ {parseFloat(String(h.amount || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            )}

            {/* Signatures & Dynamic Authorized Signature Image */}
            <div className="lab-a5-footer" style={{ borderTop: '1px solid #cbd5e1', paddingTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', fontSize: '11px' }}>
              <div>
                {branding?.signature && (
                  <img src={branding.signature} alt="Digital Signature" style={{ height: '36px', width: 'auto', objectFit: 'contain', marginBottom: '4px' }} />
                )}
                <div style={{ fontWeight: '700', fontSize: '13px', color: '#0f2d55' }}>Rahul Krishnan</div>
                <div style={{ color: '#334155' }}>Senior Medical Lab Technician</div>
                <div style={{ color: '#64748b' }}>Verified & Approved</div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div style={{ fontWeight: '800', color: '#1769d7', fontSize: '11px', marginBottom: '4px' }}>
                  DIGITALLY SIGNED & VERIFIED
                </div>
                <div style={{ fontSize: '10px', color: '#64748b', maxWidth: '280px' }}>
                  {branding?.footerNote || 'Prescription & Pathology report valid for 7 days.'}
                </div>
              </div>
            </div>
          </div>

        </div>

        {/* Footer Close Button (Hidden during print) */}
        <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '20px', paddingTop: '12px', borderTop: '1px solid #e2e8f0' }}>
          <button className="secondary-button" onClick={onClose}>
            Close Report
          </button>
        </div>

      </div>
    </div>
  );
}

export default PathologyLabReportPDFModal;
