import { OPRecord } from './op-record.model.js';
import { enqueueWhatsAppJob } from '../marketing/whatsapp.queue.js';

const buildBranchQuery = (branch) => {
  if (!branch || branch === 'All') return {};
  const escaped = branch.trim().replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
  return { branch: new RegExp(`^${escaped}$`, 'i') };
};

export const generateNextRegNo = async (branch) => {
  const branchQuery = buildBranchQuery(branch);
  const allRecords = await OPRecord.find(branchQuery, { regNo: 1 }).lean();
  let maxNum = 0;
  allRecords.forEach((r) => {
    const match = String(r.regNo || '').match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  });
  let candidate = `Reg-2026-${String(maxNum + 1).padStart(4, '0')}`;
  while (await OPRecord.exists({ ...branchQuery, regNo: new RegExp(`^${candidate}$`, 'i') })) {
    maxNum += 1;
    candidate = `Reg-2026-${String(maxNum + 1).padStart(4, '0')}`;
  }
  return candidate;
};

let opCreateQueue = Promise.resolve();
const runOpSerialized = (fn) => {
  const next = opCreateQueue.then(fn, fn);
  opCreateQueue = next.catch(() => {});
  return next;
};

export const createOPRecord = async (recordData) => runOpSerialized(async () => {
  const branchToUse = recordData.branch || '';
  const branchCodeToUse = recordData.branchCode || (branchToUse ? branchToUse.toUpperCase().replace(/\s+/g, '-').slice(0, 10) : '');
  const branchQuery = buildBranchQuery(branchToUse);

  let regNoToUse = (recordData.regNo || recordData.opNumber || recordData.id || '').trim();

  if (!regNoToUse || regNoToUse.length < 5 || regNoToUse.includes('OPD-')) {
    regNoToUse = await generateNextRegNo(branchToUse);
  } else {
    const escapedReg = regNoToUse.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const duplicateExists = await OPRecord.exists({ ...branchQuery, regNo: new RegExp(`^${escapedReg}$`, 'i') });
    if (duplicateExists) {
      regNoToUse = await generateNextRegNo(branchToUse);
    }
  }
  const grossChargesVal = parseFloat(String(recordData.grossCharges || recordData.charges || '200').replace(/[^0-9.]/g, '')) || 200;
  const rawDiscVal = parseFloat(String(recordData.discount || '0').replace(/[^0-9.]/g, '')) || 0;
  const rawDiscPctVal = parseFloat(String(recordData.discountPercent || '0').replace(/[^0-9.]/g, '')) || 0;
  const discountPctVal = rawDiscPctVal > 0
    ? rawDiscPctVal
    : (grossChargesVal > 0 && rawDiscVal > 0 ? Math.round(((rawDiscVal / grossChargesVal) * 100) * 100) / 100 : 0);
  const discountVal = rawDiscVal > 0
    ? rawDiscVal
    : (grossChargesVal > 0 && discountPctVal > 0 ? Math.round(((grossChargesVal * discountPctVal) / 100) * 100) / 100 : 0);
  const netVal = Math.max(0, Math.round((grossChargesVal - discountVal) * 100) / 100);
  const collectedVal = parseFloat(String(recordData.paidAmount ?? recordData.amountPaid ?? netVal).replace(/[^0-9.]/g, '')) || 0;
  const dueVal = Math.max(0, netVal - collectedVal);
  const statusToSet = recordData.paymentStatus || (dueVal <= 0 ? 'Paid' : collectedVal > 0 ? 'Partial' : 'Pending');
  const targetDate = recordData.regDate || recordData.date || new Date().toISOString().split('T')[0];
  const targetTime = recordData.regTime || recordData.time || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const newRecord = await OPRecord.create({
    regNo: regNoToUse,
    recordType: recordData.recordType || 'OP',
    ipCareDetails: recordData.ipCareDetails || '',
    surgeryName: recordData.surgeryName || '',
    regDate: targetDate,
    date: targetDate,
    regTime: targetTime,
    time: targetTime,
    patientName: recordData.patientName.trim(),
    gender: recordData.gender || 'Male',
    age: recordData.age || '30',
    dob: recordData.dob || '',
    address: recordData.address || '',
    phone: recordData.phone.trim(),
    whatsappConsent: recordData.whatsappConsent === true,
    whatsappConsentAt: recordData.whatsappConsent === true ? new Date() : null,
    whatsappConsentSource: recordData.whatsappConsent === true ? (recordData.whatsappConsentSource || 'OP Registration Form') : '',
    whatsappConsentBy: recordData.whatsappConsentBy || '',
    temp: recordData.temp || recordData.vitals?.temp || '98.6',
    weight: recordData.weight || recordData.vitals?.weight || '68',
    height: recordData.height || recordData.vitals?.height || '170',
    bloodGroup: recordData.bloodGroup !== undefined ? recordData.bloodGroup : (recordData.vitals?.bloodGroup !== undefined ? recordData.vitals?.bloodGroup : ''),
    bp: recordData.bp || recordData.vitals?.bp || '120/80',
    pr: recordData.pr || recordData.vitals?.pr || '72',
    spo2: recordData.spo2 || recordData.vitals?.spo2 || recordData.vitals?.spo || '98%',
    department: recordData.department || 'General Medicine',
    doctor: recordData.doctor || 'Dr. Unassigned',
    referralDoctor: recordData.referralDoctor || '',
    reference: recordData.reference || recordData.referralDoctor || '',
    visitValidity: recordData.visitValidity || '15',
    refCommPercent: recordData.refCommPercent || '0',
    charges: grossChargesVal.toString(),
    discount: discountVal,
    discountPercent: discountPctVal,
    netAmount: netVal,
    paymentMethod: recordData.paymentMethod || 'Cash',
    amountPaid: collectedVal.toString(),
    paidAmount: collectedVal,
    dueBalance: dueVal,
    amount: `₹ ${netVal}`,
    paymentStatus: statusToSet,
    upiTxnId: recordData.upiTxnId || '',
    receiptImage: recordData.receiptImage || '',
    branch: branchToUse,
    branchCode: branchCodeToUse,
  });

  // Non-blocking persistent outbox enqueue ONLY after verified Paid commit + explicit consent
  if (newRecord.whatsappConsent === true && String(newRecord.paymentStatus || '').toLowerCase() === 'paid') {
    enqueueWhatsAppJob({
      idempotencyKey: `op_reg_pay_${newRecord.regNo}`,
      jobType: 'op_registration_payment',
      module: 'op-records',
      recordId: newRecord._id,
      branch: newRecord.branch || '',
      triggeredBy: 'Auto OP Registration & Payment',
    }).catch(() => {});
  }

  return newRecord;
});

export const getAllOPRecords = async (branchFilter = null) => {
  const query = {};
  if (branchFilter && branchFilter !== 'All') {
    const escaped = branchFilter.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    query.$or = [
      { branch: { $regex: new RegExp(escaped, 'i') } },
      { branchCode: { $regex: new RegExp(escaped, 'i') } },
    ];
  }
  return await OPRecord.find(query).sort({ createdAt: -1 });
};

import mongoose from 'mongoose';

export const getOPRecordById = async (id) => {
  let record = null;
  if (mongoose.Types.ObjectId.isValid(id)) {
    record = await OPRecord.findById(id);
  }
  if (!record) {
    record = await OPRecord.findOne({ $or: [{ regNo: id }, { opNumber: id }] });
  }
  return record;
};

export const updateOPRecord = async (id, updateData) => {
  const payload = { ...updateData };
  if (updateData.regDate || updateData.date) {
    const d = updateData.regDate || updateData.date;
    payload.regDate = d;
    payload.date = d;
  }
  if (updateData.regTime || updateData.time) {
    const t = updateData.regTime || updateData.time;
    payload.regTime = t;
    payload.time = t;
  }
  let prevRecord = null;
  if (mongoose.Types.ObjectId.isValid(id)) {
    prevRecord = await OPRecord.findById(id).select('paymentStatus regNo whatsappConsent').lean();
  }
  if (!prevRecord) {
    prevRecord = await OPRecord.findOne({ $or: [{ regNo: id }, { opNumber: id }] }).select('paymentStatus regNo whatsappConsent').lean();
  }

  let record = null;
  if (mongoose.Types.ObjectId.isValid(id)) {
    record = await OPRecord.findByIdAndUpdate(id, payload, { new: true, runValidators: true });
  }
  if (!record) {
    record = await OPRecord.findOneAndUpdate({ $or: [{ regNo: id }, { opNumber: id }] }, payload, { new: true, runValidators: true });
  }

  // Trigger payment confirmation when payment transitions to Paid after registration
  const wasPaid = String(prevRecord?.paymentStatus || '').toLowerCase() === 'paid';
  const isNowPaid = String(record?.paymentStatus || '').toLowerCase() === 'paid';
  if (record && !wasPaid && isNowPaid && record.whatsappConsent === true) {
    enqueueWhatsAppJob({
      idempotencyKey: `op_pay_settled_${record.regNo}`,
      jobType: 'op_payment_success',
      module: 'op-records',
      recordId: record._id,
      branch: record.branch || '',
      triggeredBy: 'Auto OP Payment Settlement',
    }).catch(() => {});
  }

  return record;
};

export const deleteOPRecord = async (id) => {
  let record = null;
  if (mongoose.Types.ObjectId.isValid(id)) {
    record = await OPRecord.findByIdAndDelete(id);
  }
  if (!record) {
    record = await OPRecord.findOneAndDelete({ $or: [{ regNo: id }, { opNumber: id }] });
  }
  return record;
};
