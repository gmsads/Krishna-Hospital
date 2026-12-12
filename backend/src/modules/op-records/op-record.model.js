import mongoose from 'mongoose';

const opRecordSchema = new mongoose.Schema(
  {
    regNo: {
      type: String,
      required: true,
      trim: true,
    },
    recordType: {
      type: String,
      default: 'OP',
    },
    ipCareDetails: {
      type: String,
      default: '',
    },
    surgeryName: {
      type: String,
      default: '',
    },
    discount: {
      type: Number,
      default: 0,
    },
    discountPercent: {
      type: Number,
      default: 0,
    },
    netAmount: {
      type: Number,
      default: 0,
    },
    regDate: {
      type: String,
      default: () => new Date().toISOString().split('T')[0],
    },
    date: {
      type: String,
      default: () => new Date().toISOString().split('T')[0],
    },
    regTime: {
      type: String,
      default: () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
    time: {
      type: String,
      default: () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
    patientName: {
      type: String,
      required: [true, 'Patient name is required'],
      trim: true,
    },
    gender: {
      type: String,
      default: 'Male',
    },
    age: {
      type: String,
      default: '30',
    },
    dob: {
      type: String,
      default: '',
    },
    whatsappConsent: {
      type: Boolean,
      default: false,
    },
    whatsappConsentAt: {
      type: Date,
      default: null,
    },
    whatsappConsentSource: {
      type: String,
      default: '',
      trim: true,
    },
    whatsappConsentBy: {
      type: String,
      default: '',
      trim: true,
    },
    address: {
      type: String,
      default: '',
    },
    phone: {
      type: String,
      required: [true, 'Patient phone number is required'],
      trim: true,
    },
    // Vitals
    temp: { type: String, default: '98.6' },
    weight: { type: String, default: '68' },
    height: { type: String, default: '170' },
    bloodGroup: { type: String, default: '' },
    bp: { type: String, default: '120/80' },
    pr: { type: String, default: '72' },
    spo2: { type: String, default: '98%' },
    // Doctor & Department
    department: { type: String, default: 'General Medicine' },
    doctor: { type: String, default: 'Dr. Meera Nair' },
    referralDoctor: { type: String, default: '' },
    reference: { type: String, default: '', trim: true },
    visitValidity: { type: String, default: '15' },
    refCommPercent: { type: String, default: '0' },
    charges: { type: String, default: '200.00' },
    // Payment
    paymentMethod: { type: String, default: 'Cash' },
    amountPaid: { type: String, default: '200.00' },
    paidAmount: { type: Number, default: 200 },
    dueBalance: { type: Number, default: 0 },
    amount: { type: String, default: '₹ 200' },
    notes: { type: String, default: '' },
    clinicalNotes: { type: String, default: '' },
    vitals: { type: mongoose.Schema.Types.Mixed, default: {} },
    paymentStatus: { type: String, default: 'Paid' },
    isCancelled: { type: Boolean, default: false },
    status: { type: String, default: 'Active' },
    upiTxnId: { type: String, default: '' },
    receiptImage: { type: String, default: '' },
    // Multi-tenant Branch Scoping
    branch: { type: String, default: '' },
    branchCode: { type: String, default: '' },
  },
  {
    timestamps: true,
  }
);

export const OPRecord = mongoose.model('OPRecord', opRecordSchema);
