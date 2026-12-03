import React, { useState, useMemo } from 'react';
import { Calendar, ChevronDown, ClipboardList, History, Plus, UserCheck, UserPlus, WalletCards, Filter, FlaskConical, X, Upload, CheckCircle2, CreditCard, Printer, FileText, Trash2, Edit2 } from 'lucide-react';
import { StatCard } from '../common/StatCard';
import { initialOPRecords } from '../data/initialData';
import { HospitalInvoiceModal } from '../modals/HospitalInvoiceModal';
import { EditOPRecordModal } from '../modals/EditOPRecordModal';
import { uploadImageToCloudinary } from '../../lib/uploadHelper';
import { getNormalizedDateParts, formatDisplayDate } from '../../lib/dateUtils';

export function OPRecordsPage({
  records = initialOPRecords,
  upiHandles = ['krishnahospital@okicici', 'krishnalab@ybl', 'krishnaglobal@hdfcbank'],
  branding,
  isDoctor = false,
  initialRecordTypeFilter = 'all',
  onAddOP,
  onViewHistory,
  onRequestLabTest,
  onUpdateOPRecord,
  onDeleteOPRecord,
  onNotify,
}) {
  const [activeInvoiceRecord, setActiveInvoiceRecord] = useState(null);
  const [editingRecord, setEditingRecord] = useState(null);
  const now = new Date();
  const todayStr = now.toISOString().split('T')[0];
  const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const currentYearStr = now.getFullYear().toString();

  // Filter State (Date-wise, Monthly, Yearly, Payment Status & Record Type)
  const [filterMode, setFilterMode] = useState('all');
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [selectedMonth, setSelectedMonth] = useState(currentMonthStr);
  const [selectedYear, setSelectedYear] = useState(currentYearStr);
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [recordTypeFilter, setRecordTypeFilter] = useState(initialRecordTypeFilter);
  const [patientTypeFilter, setPatientTypeFilter] = useState('all'); // 'all', 'new', 'returning'
  const [referenceFilter, setReferenceFilter] = useState('all');

  // COLLECT PAYMENT SETTLEMENT MODAL STATE
  const [paymentModalRecord, setPaymentModalRecord] = useState(null);
  const [selectedSettlementMethods, setSelectedSettlementMethods] = useState({
    Cash: true,
    UPI: false,
    Card: false,
    Cheque: false,
    'Bank Transfer': false,
    Others: false,
  });
  const [settlementSplitAmounts, setSettlementSplitAmounts] = useState({
    Cash: '300',
    UPI: '0',
    Card: '0',
    Cheque: '0',
    'Bank Transfer': '0',
    Others: '0',
  });
  const [settlementUpiHandle, setSettlementUpiHandle] = useState(upiHandles[0] || 'krishnahospital@okicici');
  const [settlementTxnId, setSettlementTxnId] = useState('');
  const [settlementReceipt, setSettlementReceipt] = useState(null);
  const [settlementReceiptName, setSettlementReceiptName] = useState('');

  const handleOpenSettlementModal = (record) => {
    setPaymentModalRecord(record);
    const total = parseFloat((record.amount || '300').replace(/[^0-9.]/g, '')) || 300;
    const paid = parseFloat(record.paidAmount || (record.paymentStatus === 'Paid' ? total : 0)) || 0;
    const due = Math.max(0, total - paid);
    const initialDueStr = due > 0 ? due.toString() : total.toString();

    setSelectedSettlementMethods({
      Cash: true,
      UPI: false,
      Card: false,
      Cheque: false,
      'Bank Transfer': false,
      Free: false,
      Others: false,
    });
    setSettlementSplitAmounts({
      Cash: initialDueStr,
      UPI: '0',
      Card: '0',
      Cheque: '0',
      'Bank Transfer': '0',
      Free: '0',
      Others: '0',
    });
    setSettlementUpiHandle(upiHandles[0] || 'krishnahospital@okicici');
    setSettlementTxnId('');
    setSettlementReceipt(null);
    setSettlementReceiptName('');
  };

  const toggleSettlementMethod = (modeKey) => {
    setSelectedSettlementMethods((prev) => {
      const nextState = { ...prev, [modeKey]: !prev[modeKey] };
      const anyChecked = Object.keys(nextState).some((k) => nextState[k]);
      if (!anyChecked) nextState.Cash = true;
      return nextState;
    });
  };

  const handleSettlementSplitAmountChange = (modeKey, val) => {
    setSettlementSplitAmounts((prev) => ({
      ...prev,
      [modeKey]: val,
    }));
  };

  const handleQuickFillSettlement = (amountVal) => {
    const activeKeys = Object.keys(selectedSettlementMethods).filter((k) => selectedSettlementMethods[k]);
    const targetKey = activeKeys.length > 0 ? activeKeys[0] : 'Cash';
    setSettlementSplitAmounts((prev) => ({
      ...prev,
      [targetKey]: amountVal.toString(),
    }));
  };

  const activeSettlementModes = Object.keys(selectedSettlementMethods).filter((k) => selectedSettlementMethods[k]);

  const calculatedSettlementTotal = activeSettlementModes.reduce((sum, key) => {
    const val = parseFloat(String(settlementSplitAmounts[key] || '0').replace(/[^0-9.]/g, '')) || 0;
    return sum + val;
  }, 0);

  const settlementSummaryParts = activeSettlementModes
    .map((key) => {
      const amt = parseFloat(String(settlementSplitAmounts[key] || '0').replace(/[^0-9.]/g, '')) || 0;
      return amt > 0 ? `${key} (₹${amt})` : null;
    })
    .filter(Boolean);

  const settlementSummaryStr = settlementSummaryParts.join(' + ');

  const handleReceiptUpload = async (e) => {
    const file = e.target.files?.[0];
    if (file) {
      onNotify && onNotify('Uploading settlement receipt proof to Cloudinary...');
      const url = await uploadImageToCloudinary(file, 'receipts/settlements');
      setSettlementReceipt(url);
      setSettlementReceiptName(file.name);
      onNotify && onNotify(`Attached & uploaded payment receipt proof: ${file.name}`);
    }
  };

  const handleConfirmSettlementSubmit = (e) => {
    e.preventDefault();
    if (!paymentModalRecord) return;

    const payingNum = calculatedSettlementTotal;
    if (payingNum <= 0) {
      onNotify && onNotify('Please enter a valid amount being paid.');
      return;
    }

    const total = paymentModalRecord.netAmount !== undefined ? paymentModalRecord.netAmount : (parseFloat((paymentModalRecord.amount || '300').replace(/[^0-9.]/g, '')) || 300);
    const prevPaid = parseFloat(paymentModalRecord.paidAmount || (paymentModalRecord.paymentStatus === 'Paid' ? total : 0)) || 0;
    const newTotalPaid = prevPaid + payingNum;
    const newBalance = Math.max(0, total - newTotalPaid);

    let newStatus = 'Paid';
    if (newBalance > 0 && newTotalPaid > 0) {
      newStatus = 'Partial';
    } else if (newTotalPaid === 0) {
      newStatus = 'Pay Later (Pending)';
    }

    const finalMethod = settlementSummaryStr || activeSettlementModes.join(', ') || 'Cash';

    const splitBreakdown = {};
    activeSettlementModes.forEach((k) => {
      splitBreakdown[k] = parseFloat(String(settlementSplitAmounts[k] || '0').replace(/[^0-9.]/g, '')) || 0;
    });

    let combinedMethod = finalMethod;
    const prevMethod = paymentModalRecord.paymentMethod;
    if (prevMethod && prevMethod !== finalMethod && prevPaid > 0 && !prevMethod.toLowerCase().includes('pay later')) {
      combinedMethod = `${prevMethod} + ${finalMethod}`;
    }

    const now = new Date();
    const historyEntry = {
      date: now.toISOString(),
      dateStr: now.toISOString().split('T')[0],
      timeStr: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      amount: payingNum,
      method: finalMethod,
      breakdown: splitBreakdown,
      type: 'Settlement Payment',
    };

    const existingHistory = Array.isArray(paymentModalRecord.paymentHistory) && paymentModalRecord.paymentHistory.length > 0
      ? paymentModalRecord.paymentHistory
      : (prevPaid > 0 ? [{
          date: paymentModalRecord.date || now.toISOString(),
          dateStr: (paymentModalRecord.date || now.toISOString()).split('T')[0],
          timeStr: paymentModalRecord.time || 'Initial',
          amount: prevPaid,
          method: paymentModalRecord.paymentMethod || 'Cash',
          breakdown: paymentModalRecord.splitBreakdown || { [paymentModalRecord.paymentMethod || 'Cash']: prevPaid },
          type: 'Initial Registration Payment',
        }] : []);

    const updatedHistory = [...existingHistory, historyEntry];

    const updatedRecord = {
      ...paymentModalRecord,
      paidAmount: newTotalPaid,
      dueBalance: newBalance,
      paymentStatus: newStatus,
      paymentMethod: combinedMethod,
      paymentBreakdown: splitBreakdown,
      splitBreakdown: splitBreakdown,
      paymentHistory: updatedHistory,
      selectedUpiHandle: selectedSettlementMethods.UPI ? settlementUpiHandle : null,
      upiTxnId: selectedSettlementMethods.UPI ? settlementTxnId : null,
      receiptImage: settlementReceipt || paymentModalRecord.receiptImage || null,
    };

    if (onUpdateOPRecord) {
      onUpdateOPRecord(updatedRecord);
    }

    setPaymentModalRecord(null);
    setSettlementReceipt(null);
    setSettlementReceiptName('');

    if (newBalance <= 0) {
      onNotify && onNotify(`✓ Full Payment of ₹ ${payingNum} collected for ${paymentModalRecord.patient}! Status set to PAID.`);
    } else {
      onNotify && onNotify(`⚡ Partial Payment of ₹ ${payingNum} collected for ${paymentModalRecord.patient}! Remaining Balance: ₹ ${newBalance}`);
    }
  };

  // Map all records per patient chronologically to determine Fresh OP vs Returning Visits accurately
  const patientAllVisitsMap = useMemo(() => {
    const map = new Map();
    const sorted = [...(records || [])].sort((a, b) => {
      const da = new Date(a.date || a.regDate || a.createdAt || 0).getTime();
      const db = new Date(b.date || b.regDate || b.createdAt || 0).getTime();
      return da - db;
    });

    sorted.forEach((r) => {
      const nameKey = (r.patient || r.patientName || '').toLowerCase().trim();
      if (!nameKey) return;
      if (!map.has(nameKey)) {
        map.set(nameKey, []);
      }
      map.get(nameKey).push(r);
    });
    return map;
  }, [records]);

  const getPatientVisitInfo = (r) => {
    const nameKey = (r.patient || r.patientName || '').toLowerCase().trim();
    const allVisits = patientAllVisitsMap.get(nameKey) || [];
    const visitIndex = allVisits.findIndex(
      (v) => (v._id && r._id && v._id === r._id) || (v.id && r.id && v.id === r.id) || (v.regNo && r.regNo && v.regNo === r.regNo)
    );
    const visitNumber = visitIndex >= 0 ? visitIndex + 1 : 1;
    const isNew = visitNumber === 1;
    const isReturning = visitNumber > 1;
    return { visitNumber, isNew, isReturning };
  };

  // Single source of truth for payment, balance due, and pending status across counts, filters & table
  const getRecordPaymentInfo = (r) => {
    const isCancelled = r.paymentStatus === 'Cancelled' || r.isCancelled || r.status === 'Cancelled';
    if (isCancelled) {
      return { isCancelled: true, total: 0, paid: 0, due: 0, isDue: false };
    }

    const parsedNet = r.netAmount !== undefined && r.netAmount !== null && r.netAmount !== ''
      ? Number(r.netAmount)
      : NaN;
    const parsedAmt = parseFloat(String(r.amount ?? r.charges ?? '0').replace(/[^0-9.]/g, ''));
    const total = !isNaN(parsedNet) ? parsedNet : (!isNaN(parsedAmt) ? parsedAmt : 0);

    const parsedPaid = r.paidAmount !== undefined && r.paidAmount !== null && r.paidAmount !== ''
      ? Number(r.paidAmount)
      : (r.amountPaid !== undefined && r.amountPaid !== null && r.amountPaid !== ''
        ? parseFloat(String(r.amountPaid).replace(/[^0-9.]/g, ''))
        : NaN);
    const paid = !isNaN(parsedPaid) ? parsedPaid : (r.paymentStatus === 'Paid' ? total : 0);

    const due = Math.max(0, Math.round((total - paid) * 100) / 100);
    const isDue = due > 0 || (r.paymentStatus === 'Pay Later (Pending)' && total > 0 && paid < total);
    return { isCancelled: false, total, paid, due, isDue };
  };

  // Unique Reference options from records + standard referral sources
  const referenceOptions = useMemo(() => {
    const set = new Set(['Self', 'RMP Referral', 'Relative Reference']);
    records.forEach((r) => {
      const ref = (r.reference || r.referralDoctor || '').trim();
      if (ref) set.add(ref);
    });
    return Array.from(set);
  }, [records]);

  // Records matching Date, Record type, and Reference (before paymentFilter, so Pending Dues count stays consistent across payment tabs)
  const dateAndTypeRecords = useMemo(() => {
    return records.filter((r) => {
      const recDate = (r.regDate && r.regDate !== 'Today' ? r.regDate : '') || (r.date && r.date !== 'Today' ? r.date : '');
      const { year, month, fullDate } = getNormalizedDateParts(r);
      const effectiveFullDate = fullDate || recDate;
      let dateMatch = true;
      if (filterMode === 'date') {
        dateMatch = Boolean(effectiveFullDate && (effectiveFullDate === selectedDate || recDate === selectedDate));
      } else if (filterMode === 'today') {
        dateMatch = Boolean(effectiveFullDate && (effectiveFullDate === todayStr || recDate === todayStr));
      } else if (filterMode === 'monthly') {
        dateMatch = Boolean((month && month === selectedMonth) || (recDate && recDate.startsWith(selectedMonth)));
      } else if (filterMode === 'yearly') {
        dateMatch = Boolean((year && year === selectedYear) || (recDate && recDate.startsWith(selectedYear)));
      }

      let typeMatch = true;
      if (recordTypeFilter !== 'all') {
        typeMatch = (r.recordType || 'OP').toUpperCase().startsWith(recordTypeFilter.toUpperCase());
      }

      let refMatch = true;
      if (referenceFilter !== 'all') {
        const recRef = (r.reference || r.referralDoctor || '').trim().toLowerCase();
        refMatch = referenceFilter === 'none' ? !recRef : recRef === referenceFilter.toLowerCase();
      }

      return dateMatch && typeMatch && refMatch;
    });
  }, [records, filterMode, selectedDate, selectedMonth, selectedYear, recordTypeFilter, referenceFilter, todayStr]);

  // Base records matching Date, Payment status, and Record type
  const basePeriodRecords = useMemo(() => {
    if (paymentFilter === 'all') return dateAndTypeRecords;
    return dateAndTypeRecords.filter((r) => {
      const { isCancelled, isDue } = getRecordPaymentInfo(r);
      if (paymentFilter === 'paid') return !isDue && !isCancelled;
      if (paymentFilter === 'due') return isDue;
      return true;
    });
  }, [dateAndTypeRecords, paymentFilter]);

  // Real accurate database counts for Fresh OPs vs Returning Visits
  const newRegistrationsCount = useMemo(() => {
    return basePeriodRecords.filter((r) => getPatientVisitInfo(r).isNew).length;
  }, [basePeriodRecords, patientAllVisitsMap]);

  const returningVisitsCount = useMemo(() => {
    return basePeriodRecords.filter((r) => getPatientVisitInfo(r).isReturning).length;
  }, [basePeriodRecords, patientAllVisitsMap]);

  // Final records filtered by patientTypeFilter ('all', 'new', 'returning')
  const filteredRecords = useMemo(() => {
    if (patientTypeFilter === 'new') {
      return basePeriodRecords.filter((r) => getPatientVisitInfo(r).isNew);
    }
    if (patientTypeFilter === 'returning') {
      return basePeriodRecords.filter((r) => getPatientVisitInfo(r).isReturning);
    }
    return basePeriodRecords;
  }, [basePeriodRecords, patientTypeFilter, patientAllVisitsMap]);

  const totalOPsAttended = filteredRecords.length;
  const pendingDueCount = useMemo(() => {
    return dateAndTypeRecords.filter((r) => getRecordPaymentInfo(r).isDue).length;
  }, [dateAndTypeRecords]);

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">Hospital Patient Records Directory</div>
          <h1>All Records</h1>
          <p>Track all outpatient (OP), inpatient (IP with specifications), and emergency patient records across branches.</p>
        </div>
        <div className="heading-actions">
          <button className="primary-button" onClick={onAddOP}>
            <Plus size={17} /> Add Record
          </button>
        </div>
      </div>
      
      {/* Summary Cards */}
      <div className="stat-grid" style={{ gridTemplateColumns: isDoctor ? 'repeat(3, 1fr)' : 'repeat(4, 1fr)' }}>
        <StatCard
          label="Total Attended Records"
          value={basePeriodRecords.length.toString()}
          change="All Records"
          trend="up"
          detail={patientTypeFilter === 'all' ? (filterMode === 'all' ? 'All time patient records' : filterMode === 'today' ? `Today: ${todayStr}` : filterMode === 'date' ? `Date: ${selectedDate}` : filterMode === 'monthly' ? `Month: ${selectedMonth}` : `Year: ${selectedYear}`) : 'Showing filtered view · Click to show all'}
          icon={<ClipboardList />}
          tone={patientTypeFilter === 'all' ? 'blue' : 'slate'}
          onClick={() => setPatientTypeFilter('all')}
        />
        <StatCard
          label="New Registrations"
          value={newRegistrationsCount.toString()}
          change={basePeriodRecords.length > 0 ? `${Math.round((newRegistrationsCount / basePeriodRecords.length) * 100)}%` : '0%'}
          trend="up"
          detail={patientTypeFilter === 'new' ? 'Active: Showing Fresh OPs' : 'Click to show all fresh OPs'}
          icon={<UserPlus />}
          tone={patientTypeFilter === 'new' ? 'sky' : 'slate'}
          onClick={() => setPatientTypeFilter(patientTypeFilter === 'new' ? 'all' : 'new')}
        />
        <StatCard
          label="Returning Visits"
          value={returningVisitsCount.toString()}
          change={basePeriodRecords.length > 0 ? `${Math.round((returningVisitsCount / basePeriodRecords.length) * 100)}%` : '0%'}
          trend="up"
          detail={patientTypeFilter === 'returning' ? 'Active: Showing patients coming back' : 'Click to show who are coming back'}
          icon={<UserCheck />}
          tone={patientTypeFilter === 'returning' ? 'teal' : 'slate'}
          onClick={() => setPatientTypeFilter(patientTypeFilter === 'returning' ? 'all' : 'returning')}
        />
        {!isDoctor && (
          <StatCard
            label="Pending Fees Dues"
            value={pendingDueCount.toString()}
            change="Action Needed"
            trend="down"
            detail={paymentFilter === 'due' ? 'Active: Showing Pending Dues' : 'Click to show pending dues'}
            icon={<WalletCards />}
            tone={paymentFilter === 'due' ? 'amber' : 'slate'}
            onClick={() => {
              if (paymentFilter === 'due') {
                setPaymentFilter('all');
              } else {
                setPaymentFilter('due');
                setPatientTypeFilter('all');
              }
            }}
          />
        )}
      </div>

      {/* Record Type, Date-wise, Monthly, Yearly & Payment Due Filter Bar */}
      <section className="panel" style={{ background: '#f4f8fe', borderColor: '#d3e2f5', marginBottom: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Filter size={16} color="#1769d7" />
            <strong style={{ fontSize: '13px', color: '#1a3354' }}>Filter Patient Records</strong>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {/* Record Type Tabs: Strictly OP, IP, Emergency */}
            <div style={{ display: 'flex', background: '#fff', padding: '3px', borderRadius: '8px', border: '1px solid #cce0f5', flexWrap: 'wrap', gap: '2px' }}>
              {[
                { key: 'all', label: 'All Types' },
                { key: 'OP', label: '🔵 OP (Outpatient)' },
                { key: 'IP', label: '🟣 IP (Inpatient)' },
                { key: 'Surgery', label: '🔪 Surgery' },
                { key: 'Emergency', label: '⚡ Emergency' },
                { key: 'Treatment', label: '🩺 Treatment' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={`secondary-button ${recordTypeFilter === tab.key ? 'active' : ''}`}
                  style={{
                    padding: '5px 10px',
                    fontSize: '11px',
                    border: '0',
                    background: recordTypeFilter === tab.key ? '#0284c7' : 'transparent',
                    color: recordTypeFilter === tab.key ? '#fff' : '#4a5e7a',
                    fontWeight: '700',
                  }}
                  onClick={() => setRecordTypeFilter(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Payment Status Tabs: All, Paid, Due */}
            <div style={{ display: 'flex', background: '#fff', padding: '3px', borderRadius: '8px', border: '1px solid #cce0f5' }}>
              <button
                type="button"
                className={`secondary-button ${paymentFilter === 'all' ? 'active' : ''}`}
                style={{ padding: '5px 10px', fontSize: '11px', border: '0', background: paymentFilter === 'all' ? '#0f2d55' : 'transparent', color: paymentFilter === 'all' ? '#fff' : '#4a5e7a', fontWeight: '700' }}
                onClick={() => setPaymentFilter('all')}
              >
                All Payments
              </button>
              <button
                type="button"
                className={`secondary-button ${paymentFilter === 'paid' ? 'active' : ''}`}
                style={{ padding: '5px 10px', fontSize: '11px', border: '0', background: paymentFilter === 'paid' ? '#15803d' : 'transparent', color: paymentFilter === 'paid' ? '#fff' : '#4a5e7a', fontWeight: '700' }}
                onClick={() => setPaymentFilter('paid')}
              >
                ✓ Paid Only
              </button>
              <button
                type="button"
                className={`secondary-button ${paymentFilter === 'due' ? 'active' : ''}`}
                style={{ padding: '5px 10px', fontSize: '11px', border: '0', background: paymentFilter === 'due' ? '#b45309' : 'transparent', color: paymentFilter === 'due' ? '#fff' : '#4a5e7a', fontWeight: '700' }}
                onClick={() => setPaymentFilter('due')}
              >
                ⚠️ Due ({pendingDueCount})
              </button>
            </div>

            {/* Reference Filter Dropdown */}
            <select
              value={referenceFilter}
              onChange={(e) => setReferenceFilter(e.target.value)}
              style={{
                padding: '6px 10px',
                border: '1px solid #b8d5f7',
                borderRadius: '8px',
                fontSize: '11px',
                fontWeight: '700',
                background: referenceFilter !== 'all' ? '#eff6ff' : '#fff',
                color: referenceFilter !== 'all' ? '#1769d7' : '#4a5e7a',
              }}
              title="Filter records by Reference source"
            >
              <option value="all">🔗 All References</option>
              {referenceOptions.map((refOpt) => (
                <option key={refOpt} value={refOpt}>
                  Ref: {refOpt}
                </option>
              ))}
              <option value="none">No Reference</option>
            </select>

            <div style={{ display: 'flex', background: '#fff', padding: '3px', borderRadius: '8px', border: '1px solid #cce0f5', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`secondary-button ${filterMode === 'all' ? 'active' : ''}`}
                style={{ padding: '6px 12px', fontSize: '11px', border: '0', background: filterMode === 'all' ? '#1769d7' : 'transparent', color: filterMode === 'all' ? '#fff' : '#4a5e7a' }}
                onClick={() => setFilterMode('all')}
              >
                All Time
              </button>
              <button
                type="button"
                className={`secondary-button ${filterMode === 'today' ? 'active' : ''}`}
                style={{ padding: '6px 12px', fontSize: '11px', border: '0', background: filterMode === 'today' ? '#1769d7' : 'transparent', color: filterMode === 'today' ? '#fff' : '#4a5e7a' }}
                onClick={() => {
                  setFilterMode('today');
                  setSelectedDate(todayStr);
                }}
              >
                Today
              </button>
              <button
                type="button"
                className={`secondary-button ${filterMode === 'date' ? 'active' : ''}`}
                style={{ padding: '6px 12px', fontSize: '11px', border: '0', background: filterMode === 'date' ? '#1769d7' : 'transparent', color: filterMode === 'date' ? '#fff' : '#4a5e7a' }}
                onClick={() => setFilterMode('date')}
              >
                Date-wise
              </button>
              <button
                type="button"
                className={`secondary-button ${filterMode === 'monthly' ? 'active' : ''}`}
                style={{ padding: '6px 12px', fontSize: '11px', border: '0', background: filterMode === 'monthly' ? '#1769d7' : 'transparent', color: filterMode === 'monthly' ? '#fff' : '#4a5e7a' }}
                onClick={() => setFilterMode('monthly')}
              >
                Monthly
              </button>
              <button
                type="button"
                className={`secondary-button ${filterMode === 'yearly' ? 'active' : ''}`}
                style={{ padding: '6px 12px', fontSize: '11px', border: '0', background: filterMode === 'yearly' ? '#1769d7' : 'transparent', color: filterMode === 'yearly' ? '#fff' : '#4a5e7a' }}
                onClick={() => setFilterMode('yearly')}
              >
                Yearly
              </button>
            </div>

            {/* Date-wise Picker */}
            {filterMode === 'date' && (
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                style={{ padding: '6px 10px', border: '1px solid #b8d5f7', borderRadius: '7px', fontSize: '12px', background: '#fff' }}
              />
            )}

            {/* Monthly Picker */}
            {filterMode === 'monthly' && (
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                style={{ padding: '6px 10px', border: '1px solid #b8d5f7', borderRadius: '7px', fontSize: '12px', background: '#fff' }}
              />
            )}

            {/* Yearly Picker */}
            {filterMode === 'yearly' && (
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                style={{ padding: '6px 10px', border: '1px solid #b8d5f7', borderRadius: '7px', fontSize: '12px', background: '#fff' }}
              >
                <option value="2026">Year 2026</option>
                <option value="2025">Year 2025</option>
                <option value="2024">Year 2024</option>
              </select>
            )}
          </div>
        </div>
      </section>
      
      <section className="panel full-panel">
        <div className="list-toolbar">
          <div>
            <h2>
              Patient Registrations & Consultations ({totalOPsAttended})
              {patientTypeFilter === 'new' && (
                <span style={{ marginLeft: '10px', fontSize: '11px', color: '#0284c7', background: '#e0f2fe', border: '1px solid #bae6fd', padding: '3px 8px', borderRadius: '10px', fontWeight: '800' }}>
                  🌱 Fresh OPs Only
                </span>
              )}
              {patientTypeFilter === 'returning' && (
                <span style={{ marginLeft: '10px', fontSize: '11px', color: '#0d9488', background: '#ccfbf1', border: '1px solid #99f6e4', padding: '3px 8px', borderRadius: '10px', fontWeight: '800' }}>
                  🔄 Returning Patients Only
                </span>
              )}
            </h2>
            <p>
              {patientTypeFilter === 'new'
                ? "Showing all fresh OPs (first-time registered patients)"
                : patientTypeFilter === 'returning'
                ? "Showing patients who are coming back for follow-up consultations"
                : filterMode === 'all'
                ? "All time consultation and admission records"
                : filterMode === 'today'
                ? `Showing records for today (${todayStr})`
                : filterMode === 'date'
                ? `Showing records for date: ${selectedDate}`
                : filterMode === 'monthly'
                ? `Showing records for month: ${selectedMonth}`
                : `Showing records for year: ${selectedYear}`}
            </p>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th style={{ whiteSpace: 'nowrap' }}>Reg / OP No</th>
                <th style={{ whiteSpace: 'nowrap' }}>Type & Specifications</th>
                <th style={{ whiteSpace: 'nowrap' }}>Patient</th>
                <th style={{ whiteSpace: 'nowrap' }}>Doctor</th>
                <th style={{ whiteSpace: 'nowrap' }}>Reference</th>
                <th style={{ whiteSpace: 'nowrap' }}>Hospital Branch</th>
                <th style={{ whiteSpace: 'nowrap' }}>Payment Status</th>
                <th style={{ whiteSpace: 'nowrap' }}>Time / Date</th>
                {!isDoctor && <th style={{ whiteSpace: 'nowrap' }}>Balance Due</th>}
                <th style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecords.map((record, idx) => {
                const { isCancelled: isCancelledRecord, total, paid, due, isDue: hasDue } = getRecordPaymentInfo(record);
                const recType = (record.recordType || 'OP').trim();
                const visitInfo = getPatientVisitInfo(record);

                let badgeStyle;
                const recLower = recType.toLowerCase();

                if (recType.startsWith('Emergency') || recLower.includes('emergency')) {
                  badgeStyle = {
                    bg: '#fff1f2',
                    border: '#fda4af',
                    color: '#e11d48',
                    label: recType.includes('(') ? `⚡ ${recType}` : (recType === 'Emergency' ? '⚡ Emergency' : `⚡ ${recType}`),
                  };
                } else if (recType.startsWith('Surgery') || recLower.includes('surgery')) {
                  badgeStyle = {
                    bg: '#fff1f2',
                    border: '#fecdd3',
                    color: '#be123c',
                    label: recType.includes('(') ? `🔪 ${recType}` : (recType === 'Surgery' ? '🔪 Surgery' : `🔪 ${recType}`),
                  };
                } else if (recType.startsWith('IP') || recLower.startsWith('inpatient') || recLower.startsWith('in-patient')) {
                  badgeStyle = {
                    bg: '#f3e8ff',
                    border: '#e9d5ff',
                    color: '#7e22ce',
                    label: recType.includes('(') ? `🟣 ${recType}` : (recType === 'IP' ? '🟣 IP (Inpatient)' : `🟣 ${recType}`),
                  };
                } else if (recType.startsWith('Treatment') || recLower.includes('treatment')) {
                  badgeStyle = {
                    bg: '#ecfdf5',
                    border: '#a7f3d0',
                    color: '#059669',
                    label: recType.includes('(') ? `🩺 ${recType}` : (recType === 'Treatment' ? '🩺 Treatment' : `🩺 ${recType}`),
                  };
                } else if (recType === 'OP' || recType === 'OP (Outpatient)') {
                  badgeStyle = {
                    bg: '#f0f9ff',
                    border: '#bae6fd',
                    color: '#0284c7',
                    label: '🔵 OP (Outpatient)',
                  };
                } else if (recType.startsWith('OP')) {
                  badgeStyle = {
                    bg: '#f0f9ff',
                    border: '#bae6fd',
                    color: '#0284c7',
                    label: `🔵 ${recType}`,
                  };
                } else {
                  badgeStyle = {
                    bg: '#f0fdf4',
                    border: '#bbf7d0',
                    color: '#15803d',
                    label: `📋 ${recType}`,
                  };
                }

                const bCode = record.branchCode || (record.branch === 'City Extension' ? 'EXT-CITY' : record.branch === 'North Hospital' ? 'NORTH-MED' : 'HQ-CENTRAL');

                return (
                  <tr key={record._id || `${record.id || 'op'}-${idx}`}>
                    <td><span className="muted-code">{record.id}</span></td>
                    <td>
                      <span style={{ fontSize: '11px', fontWeight: '800', color: badgeStyle.color, background: badgeStyle.bg, border: `1px solid ${badgeStyle.border}`, padding: '2px 8px', borderRadius: '12px' }}>
                        {badgeStyle.label}
                      </span>
                    </td>
                    <td>
                      <strong>{record.patient}</strong>
                    </td>
                    <td>
                      {record.doctor === 'Self' ? (
                        <span style={{ fontSize: '11px', fontWeight: '700', color: '#059669', background: '#ecfdf5', border: '1px solid #a7f3d0', padding: '2px 8px', borderRadius: '12px', whiteSpace: 'nowrap' }}>
                          Self
                        </span>
                      ) : (
                        record.doctor
                      )}
                    </td>
                    <td>
                      {(record.reference || record.referralDoctor) ? (
                        <span style={{ fontSize: '11px', fontWeight: '700', color: '#7e22ce', background: '#faf5ff', border: '1px solid #e9d5ff', padding: '2px 8px', borderRadius: '12px', whiteSpace: 'nowrap' }}>
                          🔗 {record.reference || record.referralDoctor}
                        </span>
                      ) : (
                        <span style={{ fontSize: '11px', color: '#94a3b8' }}>—</span>
                      )}
                    </td>
                    <td>
                      <span style={{ fontSize: '11px', fontWeight: '700', color: '#0284c7', background: '#f0f9ff', border: '1px solid #bae6fd', padding: '2px 8px', borderRadius: '12px' }}>
                        🏥 {record.branch || 'Central Campus'} ({bCode})
                      </span>
                    </td>
                    <td>
                      {isCancelledRecord ? (
                        <span style={{ fontSize: '11px', fontWeight: '800', color: '#b91c1c', background: '#fef2f2', border: '1px solid #fca5a5', padding: '3px 9px', borderRadius: '12px' }}>
                          ❌ Cancelled
                        </span>
                      ) : due <= 0 && record.paymentStatus === 'Paid' ? (
                        <span style={{ fontSize: '11px', fontWeight: '800', color: '#15803d', background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '3px 9px', borderRadius: '12px' }}>
                          ✓ Paid ({record.paymentMethod || 'Cash'})
                        </span>
                      ) : paid > 0 && due > 0 ? (
                        <span style={{ fontSize: '11px', fontWeight: '800', color: '#d97706', background: '#fffbebf0', border: '1px solid #fcd34d', padding: '3px 9px', borderRadius: '12px' }}>
                          ⚡ Partial (Paid ₹{paid}, Due ₹{due})
                        </span>
                      ) : (
                        <span style={{ fontSize: '11px', fontWeight: '800', color: '#dc2626', background: '#fef2f2', border: '1px solid #fca5a5', padding: '3px 9px', borderRadius: '12px' }}>
                          ⏳ Payment Due (Due ₹{due})
                        </span>
                      )}
                    </td>
                    <td>{formatDisplayDate(record, record.regDate || record.date || 'Today')}, {record.time || record.regTime || ''}</td>
                    {!isDoctor && (
                      <td>
                        {isCancelledRecord ? (
                          <>
                            <strong style={{ fontSize: '13px', color: '#64748b', display: 'block' }}>₹ 0.00</strong>
                            <span style={{ fontSize: '10px', color: '#94a3b8', fontWeight: '600' }}>Cancelled (Void)</span>
                          </>
                        ) : due <= 0 ? (
                          <>
                            <strong style={{ fontSize: '13px', color: '#15803d', display: 'block' }}>₹ 0.00</strong>
                            <span style={{ fontSize: '10px', color: '#166534', fontWeight: '600' }}>Cleared (Fee ₹{total})</span>
                          </>
                        ) : (
                          <>
                            <strong style={{ fontSize: '14px', color: '#dc2626', fontWeight: '800', display: 'block' }}>₹ {due.toFixed(2)}</strong>
                            <span style={{ fontSize: '10px', color: '#64748b', display: 'block' }}>Fee: ₹{total} | Paid: ₹{paid}</span>
                          </>
                        )}
                      </td>
                    )}
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap', verticalAlign: 'middle' }}>
                      <div style={{ display: 'inline-flex', gap: '6px', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'nowrap' }}>
                      {isCancelledRecord ? (
                        <span style={{ fontSize: '11px', fontWeight: '700', color: '#ef4444', background: '#fef2f2', border: '1px solid #fecaca', padding: '5px 10px', borderRadius: '6px', minWidth: '114px', textAlign: 'center', display: 'inline-block', boxSizing: 'border-box', flexShrink: 0 }}>
                          Cancelled OP
                        </span>
                      ) : hasDue ? (
                        <button
                          type="button"
                          className="primary-button"
                          style={{
                            padding: '5px 12px',
                            fontSize: '11px',
                            gap: '5px',
                            minWidth: '114px',
                            flexShrink: 0,
                            background: '#ef4444',
                            borderColor: '#dc2626',
                            color: '#ffffff',
                            fontWeight: '800',
                            borderRadius: '6px',
                            boxShadow: '0 2px 6px rgba(239, 68, 68, 0.25)',
                          }}
                          onClick={() => handleOpenSettlementModal(record)}
                          title="Collect payment (Full or Partial)"
                        >
                          <WalletCards size={13} color="#fff" style={{ flexShrink: 0 }} /> Collect
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="primary-button"
                          style={{
                            padding: '5px 12px',
                            fontSize: '11px',
                            gap: '5px',
                            minWidth: '114px',
                            flexShrink: 0,
                            background: '#15803d',
                            borderColor: '#15803d',
                            color: '#ffffff',
                            fontWeight: '800',
                            borderRadius: '6px',
                          }}
                          onClick={() => setActiveInvoiceRecord(record)}
                          title="Create and Print Official Tax Invoice"
                        >
                          <Printer size={13} color="#fff" style={{ flexShrink: 0 }} /> Print Invoice
                        </button>
                      )}
                      <button
                        className="secondary-button"
                        style={{ padding: '5px 10px', fontSize: '11px', gap: '4px', flexShrink: 0, background: '#f4f8fe', borderColor: '#b8d5f7', color: '#1769d7', fontWeight: '700' }}
                        onClick={() => onRequestLabTest && onRequestLabTest({
                          name: record.patient || record.patientName,
                          patient: record.patient || record.patientName,
                          opNumber: record.regNo || record.id,
                          regNo: record.regNo || record.id,
                          phone: record.phone || '',
                          doctor: record.doctor || '',
                        })}
                        title="Order Lab Test for Patient"
                      >
                        <FlaskConical size={13} style={{ flexShrink: 0 }} /> Order Lab
                      </button>
                      <button
                        className="secondary-button"
                        style={{ padding: '5px 10px', fontSize: '11px', gap: '5px', flexShrink: 0 }}
                        onClick={() => {
                          const targetPatient = {
                            name: record.patient,
                            id: record.patientId || record.id || record.regNo,
                            phone: record.phone || '',
                            gender: record.gender || '',
                            age: record.age || '',
                            address: record.address || '',
                            bloodGroup: record.vitals?.bloodGroup || record.bloodGroup || '',
                            lastVisit: `${record.date || 'Today'}, ${record.time || ''}`,
                            doctor: record.doctor,
                          };
                          if (onViewHistory) {
                            onViewHistory(targetPatient);
                          } else if (onNotify) {
                            onNotify(`Opening medical history for ${record.patient}`);
                          }
                        }}
                        title="View complete patient multi-visit history"
                      >
                        <History size={14} color="#1769d7" style={{ flexShrink: 0 }} /> View History
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        style={{
                          padding: '5px 10px',
                          fontSize: '11px',
                          gap: '4px',
                          flexShrink: 0,
                          background: '#eff6ff',
                          borderColor: '#bfdbfe',
                          color: '#1d4ed8',
                          fontWeight: '700',
                          borderRadius: '6px',
                        }}
                        onClick={() => setEditingRecord(record)}
                        title="Edit OP Record Details"
                      >
                        <Edit2 size={13} color="#1d4ed8" style={{ flexShrink: 0 }} /> Edit
                      </button>
                      <button
                        className="icon-button"
                        style={{ width: '30px', height: '30px', flexShrink: 0, border: '1px solid #fecaca', background: '#fef2f2', borderRadius: '6px' }}
                        onClick={async () => {
                          const token = localStorage.getItem('kh_auth_token');
                          const recordMongoId = record._id || record.id;
                          if (recordMongoId && String(recordMongoId).length > 10) {
                            try {
                              await fetch(`/api/v1/op-records/${recordMongoId}`, {
                                method: 'DELETE',
                                headers: {
                                  ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
                                },
                              });
                            } catch (err) {
                              console.warn('Could not delete OP record from backend:', err.message);
                            }
                          }
                          if (onDeleteOPRecord) onDeleteOPRecord(record.id || record._id);
                          onNotify && onNotify(`Deleted record for ${record.patient}`);
                        }}
                        title="Delete Record from Database"
                      >
                        <Trash2 size={14} color="#dc2626" style={{ flexShrink: 0 }} />
                      </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* COLLECT PAYMENT SETTLEMENT MODAL */}
      {paymentModalRecord && (() => {
        const totalFee = paymentModalRecord.netAmount !== undefined ? paymentModalRecord.netAmount : (parseFloat((paymentModalRecord.amount || '300').replace(/[^0-9.]/g, '')) || 300);
        const paidSoFar = parseFloat(paymentModalRecord.paidAmount || (paymentModalRecord.paymentStatus === 'Paid' ? totalFee : 0)) || 0;
        const currentDue = Math.max(0, totalFee - paidSoFar);
        const payingNum = parseFloat(calculatedSettlementTotal) || 0;
        const remainingBal = Math.max(0, currentDue - payingNum);

        return (
          <div className="modal-overlay" style={{ position: 'fixed', inset: 0, zIndex: 120, background: 'rgba(15, 45, 85, 0.45)', display: 'grid', placeItems: 'center', padding: '16px', overflowY: 'auto' }}>
            <div className="modal" style={{ background: '#fff', borderRadius: '12px', padding: '24px', maxWidth: '480px', width: '100%', boxShadow: '0 20px 40px rgba(16, 45, 85, 0.2)', border: '1px solid #dbe6f5' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #edf2f8', paddingBottom: '12px', marginBottom: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <WalletCards size={20} color="#dc2626" />
                  <h3 style={{ margin: 0, fontSize: '16px', color: '#162d4a', fontWeight: '800' }}>Record Payment Settlement</h3>
                </div>
                <button className="icon-button" onClick={() => setPaymentModalRecord(null)} aria-label="Close modal">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleConfirmSettlementSubmit} style={{ display: 'grid', gap: '14px' }}>
                {/* Patient Summary Header */}
                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', padding: '12px', borderRadius: '8px', display: 'grid', gap: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '14px', color: '#0f2d55' }}>{paymentModalRecord.patient}</strong>
                    <span style={{ fontSize: '11px', color: '#4a5e7a', fontWeight: '700' }}>OP ID: {paymentModalRecord.id}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#64748b' }}>
                    <span>Total Consultation Fee: <strong>₹ {totalFee}</strong></span>
                    <span>Paid So Far: <strong style={{ color: '#15803d' }}>₹ {paidSoFar}</strong></span>
                  </div>
                </div>

                {/* Outstanding Due & Quick Fill Buttons Banner */}
                <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', padding: '10px 12px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <span style={{ fontSize: '10px', fontWeight: '800', color: '#dc2626', textTransform: 'uppercase' }}>OUTSTANDING BALANCE DUE</span>
                    <strong style={{ fontSize: '18px', color: '#dc2626', display: 'block' }}>₹ {currentDue}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={() => handleQuickFillSettlement(currentDue)}
                      style={{ border: '1px solid #b8d5f7', background: '#f4f8fe', color: '#1769d7', fontSize: '11px', padding: '5px 10px', borderRadius: '6px', cursor: 'pointer', fontWeight: '700' }}
                    >
                      ⚡ Full Due (₹{currentDue})
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickFillSettlement(Math.round(currentDue / 2))}
                      style={{ border: '1px solid #fed7aa', background: '#fff7ed', color: '#c2410c', fontSize: '11px', padding: '5px 10px', borderRadius: '6px', cursor: 'pointer', fontWeight: '700' }}
                    >
                      Half Due (₹{Math.round(currentDue / 2)})
                    </button>
                  </div>
                </div>

                {/* Live Remaining Balance Box */}
                <div
                  style={{
                    background: remainingBal <= 0 ? '#f0fdf4' : '#fffbeb',
                    border: `1px solid ${remainingBal <= 0 ? '#bbf7d0' : '#fde68a'}`,
                    padding: '10px 12px',
                    borderRadius: '8px',
                    display: 'flex',
                    justify: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span style={{ fontSize: '12px', fontWeight: '700', color: remainingBal <= 0 ? '#15803d' : '#b45309' }}>
                    {remainingBal <= 0 ? '✓ Settlement Result: FULLY PAID (Zero Balance)' : '⚠️ Settlement Result: PARTIAL PAYMENT'}
                  </span>
                  <strong style={{ fontSize: '15px', color: remainingBal <= 0 ? '#15803d' : '#b45309' }}>
                    Balance: ₹ {remainingBal}
                  </strong>
                </div>

                {/* MULTI-SELECT SETTLEMENT PAYMENT METHODS (TICKS) & SPLIT AMOUNTS */}
                <div className="field">
                  <span style={{ fontSize: '11px', fontWeight: '800', color: '#0f2d55', display: 'block', marginBottom: '6px' }}>
                    Settlement Payment Method *
                  </span>

                  {/* CHECKBOXES ROW */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', background: '#f8fafc', padding: '10px 12px', borderRadius: '8px', border: '1px solid #dde7f1', marginBottom: '10px' }}>
                    {[
                      { key: 'Cash', label: 'Cash' },
                      { key: 'UPI', label: 'UPI' },
                      { key: 'Card', label: 'Card' },
                      { key: 'Cheque', label: 'Cheque' },
                      { key: 'Bank Transfer', label: 'Bank Transfer' },
                      { key: 'Free', label: 'Free / Complimentary' },
                      { key: 'Others', label: 'Others / PO' },
                    ].map((m) => (
                      <label key={m.key} style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: '700', color: selectedSettlementMethods[m.key] ? '#1769d7' : '#475569' }}>
                        <input
                          type="checkbox"
                          checked={!!selectedSettlementMethods[m.key]}
                          onChange={() => toggleSettlementMethod(m.key)}
                          style={{ width: '16px', height: '16px', accentColor: '#1769d7', cursor: 'pointer' }}
                        />
                        <span>{m.label}</span>
                      </label>
                    ))}
                  </div>

                  {/* SPLIT AMOUNT INPUTS FOR CHECKED MODES */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '10px', borderRadius: '8px', marginBottom: '10px' }}>
                    {activeSettlementModes.map((modeKey) => (
                      <div key={modeKey} className="field">
                        <span style={{ color: '#15803d', fontSize: '10px', fontWeight: '800' }}>
                          {modeKey} Amount (₹) *
                        </span>
                        <input
                          type="number"
                          step="any"
                          value={settlementSplitAmounts[modeKey] || ''}
                          onChange={(e) => handleSettlementSplitAmountChange(modeKey, e.target.value)}
                          placeholder={`Enter ${modeKey} amount...`}
                          required
                          style={{ padding: '7px 10px', border: '1px solid #86efac', borderRadius: '6px', fontSize: '12px', fontWeight: '800', color: '#15803d', background: '#ffffff', width: '100%', boxSizing: 'border-box' }}
                        />
                      </div>
                    ))}
                  </div>

                  {/* SETTLEMENT TOTAL SUMMARY BANNER */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', background: '#e0f2fe', border: '1px solid #7dd3fc', padding: '8px 12px', borderRadius: '7px', fontSize: '11px', fontWeight: '800', color: '#0369a1' }}>
                    <span>Total Amount Paying Now: <strong>₹ {calculatedSettlementTotal.toLocaleString('en-IN')}</strong> {settlementSummaryStr ? `(${settlementSummaryStr})` : ''}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeSettlementModes.length === 1) {
                          setSettlementSplitAmounts((prev) => ({ ...prev, [activeSettlementModes[0]]: currentDue.toString() }));
                        }
                      }}
                      style={{ fontSize: '10px', background: '#0284c7', color: '#fff', border: 'none', padding: '3px 8px', borderRadius: '4px', cursor: 'pointer', fontWeight: '700' }}
                    >
                      ⚡ Auto-Set Full Remaining Due (₹ {currentDue})
                    </button>
                  </div>
                </div>

                {/* Live Remaining Balance Box */}
                {(() => {
                  const newBalancePreview = Math.max(0, currentDue - calculatedSettlementTotal);
                  return (
                    <div
                      style={{
                        background: newBalancePreview <= 0 ? '#f0fdf4' : '#fffbeb',
                        border: `1px solid ${newBalancePreview <= 0 ? '#bbf7d0' : '#fde68a'}`,
                        padding: '10px 12px',
                        borderRadius: '8px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginTop: '8px',
                        marginBottom: '8px',
                      }}
                    >
                      <span style={{ fontSize: '12px', fontWeight: '700', color: newBalancePreview <= 0 ? '#15803d' : '#b45309' }}>
                        {newBalancePreview <= 0 ? '✓ Settlement Result: FULLY PAID (Zero Balance)' : '⚠️ Settlement Result: PARTIAL PAYMENT'}
                      </span>
                      <strong style={{ fontSize: '15px', color: newBalancePreview <= 0 ? '#15803d' : '#b45309' }}>
                        Balance Due: ₹ {newBalancePreview}
                      </strong>
                    </div>
                  );
                })()}

                {/* CONDITIONAL UPI HANDLES DROPDOWN */}
                {selectedSettlementMethods.UPI && (
                  <>
                    <div className="field">
                      <span style={{ fontSize: '11px', fontWeight: '700', color: '#0284c7' }}>Hospital Available UPI Handle *</span>
                      <select
                        value={settlementUpiHandle}
                        onChange={(e) => setSettlementUpiHandle(e.target.value)}
                        required
                        style={{ padding: '10px 12px', border: '1px solid #93c5fd', borderRadius: '7px', fontSize: '13px', background: '#f0f9ff', fontWeight: '700', color: '#0284c7', width: '100%', boxSizing: 'border-box' }}
                      >
                        {upiHandles.map((h) => (
                          <option key={h} value={h}>💳 {h}</option>
                        ))}
                      </select>
                    </div>

                    <div className="field">
                      <span style={{ fontSize: '11px', fontWeight: '700', color: '#4a5e7a' }}>UPI Transaction Ref ID (Optional)</span>
                      <input
                        value={settlementTxnId}
                        onChange={(e) => setSettlementTxnId(e.target.value)}
                        placeholder="e.g. 402918239102"
                        style={{ padding: '10px 12px', border: '1px solid #dde7f1', borderRadius: '7px', fontSize: '13px', width: '100%', boxSizing: 'border-box' }}
                      />
                    </div>
                  </>
                )}

                {/* OPTIONAL RECEIPT PROOF PICTURE UPLOAD */}
                <div className="field">
                  <span style={{ fontSize: '11px', fontWeight: '700', color: '#4a5e7a' }}>Payment Receipt / Voucher Picture (Optional)</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '4px' }}>
                    <label className="secondary-button" style={{ padding: '6px 12px', fontSize: '11px', cursor: 'pointer', gap: '6px' }}>
                      <Upload size={14} /> Upload Receipt Picture (Optional)
                      <input type="file" accept="image/*" onChange={handleReceiptUpload} style={{ display: 'none' }} />
                    </label>
                    {settlementReceipt ? (
                      <span style={{ fontSize: '11px', color: '#15803d', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <CheckCircle2 size={14} /> {settlementReceiptName || 'Receipt Attached'}
                      </span>
                    ) : (
                      <span style={{ fontSize: '10px', color: '#64748b' }}>No receipt picture selected (Optional)</span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '10px' }}>
                  <button type="button" className="secondary-button" onClick={() => setPaymentModalRecord(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="primary-button" style={{ background: '#15803d', borderColor: '#15803d', gap: '6px' }}>
                    <CheckCircle2 size={16} /> Confirm Record Payment
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Hospital Tax Invoice Modal */}
      <HospitalInvoiceModal
        isOpen={!!activeInvoiceRecord}
        onClose={() => setActiveInvoiceRecord(null)}
        record={activeInvoiceRecord}
        type="record"
        branding={branding}
      />

      {/* Edit OP Registration Record Modal */}
      {editingRecord && (
        <EditOPRecordModal
          record={editingRecord}
          onClose={() => setEditingRecord(null)}
          onSave={(updated) => {
            if (onUpdateOPRecord) onUpdateOPRecord(updated);
            setEditingRecord(null);
          }}
          onNotify={onNotify}
        />
      )}
    </>
  );
}

export default OPRecordsPage;
