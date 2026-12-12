import React, { useState, useEffect } from 'react';
import { ShieldCheck, RefreshCw, CheckCircle2, AlertTriangle, RotateCcw, Save } from 'lucide-react';
import { waFetch } from '../../lib/whatsappApi';

const maskPhone = (p) => {
  const digits = String(p || '').replace(/\D/g, '');
  if (digits.length < 4) return '—';
  return `+${digits.slice(0, 2)} ******${digits.slice(-4)}`;
};

export function WhatsAppAdminControlPanel({ notify }) {
  const [connInfo, setConnInfo] = useState(null);
  const [testingConn, setTestingConn] = useState(false);

  const [settings, setSettings] = useState({
    enabled: false,
    autoOpConfirmation: true,
    autoOpAttachReceipt: false,
    autoLabBooking: false,
    autoLabReportReady: false,
    defaultLanguage: 'en_US',
    templates: {
      opConfirmation: '',
      opReceiptPdf: '',
      labReportReady: '',
      labReportPdf: '',
    },
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const [approvedTemplates, setApprovedTemplates] = useState([]);
  const [logs, setLogs] = useState([]);
  const [queueStatus, setQueueStatus] = useState(null);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [retryingId, setRetryingId] = useState('');

  const loadAll = async () => {
    setLoadingLogs(true);
    try {
      const [setRes, tplRes, logRes, qRes] = await Promise.all([
        waFetch('/api/v1/whatsapp/notification-settings'),
        waFetch('/api/v1/marketing/templates/sync'),
        waFetch('/api/v1/whatsapp/logs?limit=50'),
        waFetch('/api/v1/whatsapp/queue-status'),
      ]);
      const setData = await setRes.json().catch(() => ({}));
      if (setRes.ok && setData.success && setData.data) {
        setSettings((prev) => ({
          ...prev,
          ...setData.data,
          templates: { ...prev.templates, ...(setData.data.templates || {}) },
        }));
      }
      const tplData = await tplRes.json().catch(() => ({}));
      if (tplRes.ok && tplData.success && Array.isArray(tplData.data)) {
        setApprovedTemplates(tplData.data.filter((t) => t.status === 'APPROVED'));
      }
      const logData = await logRes.json().catch(() => ({}));
      if (logRes.ok && logData.success && Array.isArray(logData.data)) {
        setLogs(logData.data);
      }
      const qData = await qRes.json().catch(() => ({}));
      if (qRes.ok && qData.success && qData.data) {
        setQueueStatus(qData.data);
      }
    } catch (err) {
      console.warn('WhatsApp control panel load warning:', err.message);
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleTestConnection = async () => {
    setTestingConn(true);
    try {
      const res = await waFetch('/api/v1/whatsapp/test-connection');
      const data = await res.json();
      if (res.ok && data.success && data.data) {
        setConnInfo({ ...data.data, verifiedAt: new Date().toLocaleTimeString() });
        notify && notify(`✓ Meta WhatsApp Connected: ${data.data.verifiedName || data.data.displayPhoneNumber}`);
      } else {
        setConnInfo({ error: data.message || 'Connection failed' });
        notify && notify(data.message || 'Meta connection check failed');
      }
    } catch (err) {
      setConnInfo({ error: err.message });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await waFetch('/api/v1/whatsapp/notification-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        notify && notify('✓ WhatsApp transactional notification settings saved!');
      } else {
        notify && notify(data.message || 'Failed to save notification settings');
      }
    } catch (err) {
      notify && notify(`Save failed: ${err.message}`);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRetryLog = async (logId) => {
    setRetryingId(logId);
    try {
      const res = await waFetch(`/api/v1/whatsapp/logs/${logId}/retry`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        notify && notify('✓ Failed WhatsApp message resent!');
        loadAll();
      } else {
        notify && notify(data.message || 'Retry failed');
      }
    } catch (err) {
      notify && notify(`Retry failed: ${err.message}`);
    } finally {
      setRetryingId('');
    }
  };

  const statusBadgeStyle = (st) => {
    const s = String(st || '').toLowerCase();
    if (s === 'read') return { bg: '#dbeafe', color: '#1d4ed8' };
    if (s === 'delivered') return { bg: '#dcfce7', color: '#15803d' };
    if (s === 'sent' || s === 'api_accepted') return { bg: '#f0f9ff', color: '#0284c7' };
    if (s === 'failed') return { bg: '#fee2e2', color: '#dc2626' };
    return { bg: '#f1f5f9', color: '#475569' };
  };

  return (
    <section className="panel full-panel" style={{ marginTop: '20px', display: 'grid', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '15px', color: '#0f2d55', fontWeight: '800', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldCheck size={18} color="#15803d" /> Hospital Transactional WhatsApp Control Panel
          </h3>
          <span style={{ fontSize: '11px', color: '#64748b' }}>
            Connection verification, event-level auto-notification toggles (OFF by default), approved template mapping, and delivery logs.
          </span>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className="secondary-button"
            disabled={testingConn}
            onClick={handleTestConnection}
            style={{ fontSize: '11px', padding: '6px 12px', gap: '6px' }}
          >
            <RefreshCw size={13} /> {testingConn ? 'Testing...' : 'Test Meta Connection'}
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={savingSettings}
            onClick={handleSaveSettings}
            style={{ fontSize: '11px', padding: '6px 14px', gap: '6px', background: '#15803d', borderColor: '#15803d' }}
          >
            <Save size={13} /> {savingSettings ? 'Saving...' : 'Save Notification Settings'}
          </button>
        </div>
      </div>

      {/* Live Read-Only Connection Status */}
      {connInfo && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', border: `1px solid ${connInfo.error ? '#fecaca' : '#bbf7d0'}`, background: connInfo.error ? '#fef2f2' : '#f0fdf4', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {connInfo.error ? (
            <>
              <AlertTriangle size={15} color="#dc2626" />
              <strong style={{ color: '#dc2626' }}>Connection Error:</strong> <span>{connInfo.error}</span>
            </>
          ) : (
            <>
              <CheckCircle2 size={15} color="#15803d" />
              <strong style={{ color: '#15803d' }}>Connected:</strong>
              <span>{connInfo.verifiedName}</span> | <span>Number: <strong>{connInfo.displayPhoneNumber}</strong></span> | <span>Quality: <strong>{connInfo.qualityRating}</strong></span> | <span style={{ color: '#64748b' }}>Verified at {connInfo.verifiedAt}</span>
            </>
          )}
        </div>
      )}

      {/* Queue Monitoring & Honest Production Readiness */}
      {queueStatus && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px', padding: '12px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
          <div>
            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: '700' }}>READINESS STATUS</div>
            <div style={{ fontSize: '11px', fontWeight: '800', color: '#b45309', marginTop: '2px' }}>{queueStatus.readiness?.status || 'CONFIGURATION PENDING'}</div>
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: '700' }}>QUEUED / PENDING</div>
            <div style={{ fontSize: '14px', fontWeight: '800', color: '#0f2d55' }}>{queueStatus.queue?.pending ?? 0}</div>
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: '700' }}>PROCESSING</div>
            <div style={{ fontSize: '14px', fontWeight: '800', color: '#0284c7' }}>{queueStatus.queue?.processing ?? 0}</div>
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: '700' }}>COMPLETED</div>
            <div style={{ fontSize: '14px', fontWeight: '800', color: '#15803d' }}>{queueStatus.queue?.completed ?? 0}</div>
          </div>
          <div>
            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: '700' }}>DEAD LETTER</div>
            <div style={{ fontSize: '14px', fontWeight: '800', color: '#dc2626' }}>{queueStatus.queue?.deadLetter ?? 0}</div>
          </div>
        </div>
      )}

      {/* Event Toggles & Template Mapping Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px' }}>
        {/* Automatic Notification Settings */}
        <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px', background: '#f8fafc', display: 'grid', gap: '10px' }}>
          <strong style={{ fontSize: '12px', color: '#0f2d55' }}>Automatic Notification Switches</strong>
          {[
            { key: 'enabled', label: 'Master Enable: Hospital Auto-Notifications', note: 'Keep OFF until templates & consent policy are verified' },
            { key: 'autoOpConfirmation', label: 'OP Registration & Payment Confirmation (Verified Paid)', note: 'Queued atomically after DB commit' },
            { key: 'autoOpAttachReceipt', label: 'Attach OP Receipt PDF automatically', note: 'Uploads PDF via Meta Media API' },
            { key: 'autoLabReportReady', label: 'Lab Report Approved Notification', note: 'Only for Result ready / Completed reports' },
          ].map((item) => (
            <label key={item.key} style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer', fontSize: '12px', color: '#1e293b' }}>
              <input
                type="checkbox"
                checked={!!settings[item.key]}
                onChange={(e) => setSettings((prev) => ({ ...prev, [item.key]: e.target.checked }))}
                style={{ marginTop: '2px', accentColor: '#15803d' }}
              />
              <div>
                <div style={{ fontWeight: '700' }}>{item.label}</div>
                <div style={{ fontSize: '10px', color: '#64748b' }}>{item.note}</div>
              </div>
            </label>
          ))}
          <div style={{ fontSize: '10px', color: '#94a3b8', borderTop: '1px dashed #cbd5e1', paddingTop: '6px' }}>
            Planned (Not Yet Automated): Appointments, Follow-up Reminders, IP Admission, Discharge Summary, Pharmacy Invoice.
          </div>
        </div>

        {/* Template Mapping */}
        <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px', background: '#f8fafc', display: 'grid', gap: '10px' }}>
          <strong style={{ fontSize: '12px', color: '#0f2d55' }}>
            Approved Template Mapping ({approvedTemplates.length} Approved in Meta)
          </strong>
          {[
            { key: 'opConfirmation', label: 'OP Registration & Payment Template' },
            { key: 'opReceiptPdf', label: 'OP Receipt PDF Template (Document Header)' },
            { key: 'labReportReady', label: 'Lab Report Ready Template' },
            { key: 'labReportPdf', label: 'Lab Report PDF Template (Document Header)' },
          ].map((tpl) => (
            <div key={tpl.key} className="field">
              <span style={{ fontSize: '11px', fontWeight: '700', color: '#475569' }}>{tpl.label}</span>
              <select
                value={settings.templates?.[tpl.key] || ''}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    templates: { ...(prev.templates || {}), [tpl.key]: e.target.value },
                  }))
                }
                style={{ padding: '7px 10px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '12px', background: '#fff' }}
              >
                <option value="">-- Use Direct Message / Session Fallback --</option>
                {approvedTemplates.map((t) => (
                  <option key={t._id || t.name} value={t.name}>
                    {t.name} ({t.language} · {t.category}{t.headerType && t.headerType !== 'NONE' ? ` · ${t.headerType}` : ''})
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </div>

      {/* Transactional Message Delivery Logs */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <strong style={{ fontSize: '12px', color: '#0f2d55' }}>Transactional & Document Delivery Logs ({logs.length})</strong>
          <button type="button" className="secondary-button" onClick={loadAll} style={{ fontSize: '11px', padding: '4px 10px', gap: '4px' }}>
            <RefreshCw size={12} /> Refresh Logs
          </button>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Txn ID</th>
                <th>Module</th>
                <th>Recipient</th>
                <th>Template / Doc</th>
                <th>Status</th>
                <th>Timestamps</th>
                <th>Error / Action</th>
              </tr>
            </thead>
            <tbody>
              {loadingLogs ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', color: '#64748b' }}>Loading logs...</td></tr>
              ) : logs.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', color: '#94a3b8' }}>No WhatsApp message logs yet.</td></tr>
              ) : (
                logs.slice(0, 20).map((log) => {
                  const st = statusBadgeStyle(log.status);
                  return (
                    <tr key={log._id}>
                      <td><span className="muted-code">{log.transactionId || '—'}</span></td>
                      <td style={{ fontSize: '11px', fontWeight: '600' }}>{log.module || 'inbox'}</td>
                      <td style={{ fontSize: '11px' }}>{maskPhone(log.phone)}</td>
                      <td style={{ fontSize: '11px' }}>{log.templateName || log.documentRef || log.category || 'text'}</td>
                      <td>
                        <span style={{ fontSize: '10px', fontWeight: '800', padding: '2px 8px', borderRadius: '10px', background: st.bg, color: st.color, textTransform: 'uppercase' }}>
                          {log.status || 'sent'}
                        </span>
                      </td>
                      <td style={{ fontSize: '10px', color: '#475569' }}>
                        {new Date(log.createdAt).toLocaleString()}
                        {log.deliveredAt ? ` · Del: ${new Date(log.deliveredAt).toLocaleTimeString()}` : ''}
                        {log.readAt ? ` · Read: ${new Date(log.readAt).toLocaleTimeString()}` : ''}
                      </td>
                      <td>
                        {log.status === 'failed' ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '10px', color: '#dc2626', maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={log.failureReason}>
                              {log.failureReason || 'Failed'}
                            </span>
                            <button
                              type="button"
                              className="secondary-button"
                              disabled={retryingId === log._id}
                              onClick={() => handleRetryLog(log._id)}
                              style={{ padding: '3px 8px', fontSize: '10px', gap: '3px' }}
                            >
                              <RotateCcw size={11} /> {retryingId === log._id ? '...' : 'Retry'}
                            </button>
                          </div>
                        ) : (
                          <span style={{ fontSize: '10px', color: '#94a3b8' }}>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export default WhatsAppAdminControlPanel;
