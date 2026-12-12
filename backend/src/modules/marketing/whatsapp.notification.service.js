import { WhatsAppAdapter } from './whatsapp.adapter.js';
import { sendWithRetry } from './whatsapp.retry.js';
import { WhatsAppConfig } from './marketing.model.js';
import { WhatsAppMessageLog } from './chat.model.js';
import { Setting } from '../settings/setting.model.js';
import { OPRecord } from '../op-records/op-record.model.js';
import { Laboratory } from '../laboratory/laboratory.model.js';
import { generateLabReportPdfBuffer, generateOPReceiptPdfBuffer } from './whatsapp.pdf.service.js';

const adapter = new WhatsAppAdapter();

const getBrandingForBranch = async (branchName = '') => {
  try {
    if (branchName && branchName !== 'All') {
      const escaped = branchName.trim().replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
      const branchSetting = await Setting.findOne({ branchKey: new RegExp(`^${escaped}$`, 'i') }).lean();
      if (branchSetting) return branchSetting;
    }
    const globalSetting = await Setting.findOne({ branchKey: 'Global' }).lean();
    return globalSetting || {};
  } catch {
    return {};
  }
};

export const getNotificationSettings = async () => {
  const dbConfig = await WhatsAppConfig.findOne({}).sort({ updatedAt: -1 }).lean();
  const defaults = {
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
  };
  return {
    ...defaults,
    ...(dbConfig?.notificationSettings || {}),
    templates: {
      ...defaults.templates,
      ...(dbConfig?.notificationSettings?.templates || {}),
    },
  };
};

/**
 * Post-commit OP Registration & Payment WhatsApp Confirmation.
 * Never throws so core OP registration/payment transactions are never interrupted.
 */
export const sendOPRegistrationConfirmation = async (opRecord, options = {}) => {
  const { isAuto = true, triggeredBy = 'System', recipientPhone = '', attachReceipt = false } = options;

  try {
    const settings = await getNotificationSettings();
    if (isAuto && (!settings.enabled || !settings.autoOpConfirmation)) {
      return { skipped: true, reason: 'Auto OP WhatsApp notifications disabled in settings' };
    }

    if (isAuto && opRecord.whatsappConsent !== true) {
      return { skipped: true, reason: 'Patient WhatsApp consent not recorded' };
    }
    if (!isAuto && opRecord.whatsappConsent === false) {
      return { success: false, error: 'Patient has not consented to WhatsApp notifications' };
    }

    const phoneToUse = recipientPhone || opRecord.phone || '';
    if (!phoneToUse || !adapter.validatePhoneNumber(phoneToUse)) {
      return { success: false, error: 'Valid 10-digit patient WhatsApp number is required' };
    }

    const regNo = opRecord.regNo || opRecord.id || String(opRecord._id || '');
    const idempotencyKey = isAuto ? `op_confirm_${regNo}` : '';
    if (idempotencyKey) {
      const existing = await WhatsAppMessageLog.findOne({ idempotencyKey, status: { $ne: 'failed' } }).lean();
      if (existing) {
        return { skipped: true, reason: 'Duplicate notification prevented', logId: existing._id };
      }
    }

    const formattedPhone = adapter.formatPhoneNumber(phoneToUse);
    const patientName = opRecord.patientName || opRecord.patient || 'Patient';
    const doctorName = opRecord.doctor || 'Doctor';
    const regDate = opRecord.regDate || opRecord.date || new Date().toISOString().split('T')[0];
    const paidAmount = `Rs. ${Number(opRecord.paidAmount ?? opRecord.amountPaid ?? 0).toFixed(2)}`;
    const paymentStatus = opRecord.paymentStatus || 'Paid';

    const shouldAttachReceipt = attachReceipt || (isAuto && settings.autoOpAttachReceipt);
    let mediaId = '';
    let mediaUrl = '';
    const filename = `OP_Receipt_${regNo.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

    if (shouldAttachReceipt) {
      const branding = await getBrandingForBranch(opRecord.branch);
      const pdfBuffer = await generateOPReceiptPdfBuffer(opRecord, branding);
      const uploadRes = await adapter.uploadMedia(pdfBuffer, 'application/pdf', filename);
      if (uploadRes.success) {
        if (uploadRes.mediaId) mediaId = uploadRes.mediaId;
        if (uploadRes.mediaUrl) mediaUrl = uploadRes.mediaUrl;
      }
    }

    const hasMedia = Boolean(mediaId || mediaUrl);
    const messageText = [
      `Dear ${patientName},`,
      '',
      'Thank you for visiting Krishna Hospitals.',
      'Your OP registration has been successfully completed.',
      '',
      `OP Registration Number: ${regNo}`,
      `Doctor: ${doctorName}`,
      `Registration Date: ${regDate}`,
      `Amount Paid: ${paidAmount}`,
      `Payment Status: ${paymentStatus}`,
      '',
      'Thank you for choosing Krishna Hospitals.',
    ].join('\n');

    let sendRequest;
    let usedTemplate = '';
    if (hasMedia && settings.templates.opReceiptPdf) {
      usedTemplate = settings.templates.opReceiptPdf;
      sendRequest = {
        phoneNumber: formattedPhone,
        messageType: 'template',
        templateName: usedTemplate,
        templateLanguage: settings.defaultLanguage || 'en_US',
        headerDocument: mediaId ? { id: mediaId, filename } : { link: mediaUrl, filename },
        templateParameters: [patientName, regNo, doctorName, regDate, paidAmount, paymentStatus],
      };
    } else if (hasMedia) {
      sendRequest = {
        phoneNumber: formattedPhone,
        messageType: 'document',
        ...(mediaId ? { mediaId } : { mediaUrl }),
        mediaFilename: filename,
        mediaCaption: messageText,
      };
    } else if (settings.templates.opConfirmation) {
      usedTemplate = settings.templates.opConfirmation;
      sendRequest = {
        phoneNumber: formattedPhone,
        messageType: 'template',
        templateName: usedTemplate,
        templateLanguage: settings.defaultLanguage || 'en_US',
        templateParameters: [patientName, regNo, doctorName, regDate, paidAmount, paymentStatus],
      };
    } else {
      sendRequest = {
        phoneNumber: formattedPhone,
        messageType: 'text',
        textContent: messageText,
      };
    }

    const result = await sendWithRetry(adapter, sendRequest, 3);
    const logDoc = await WhatsAppMessageLog.create({
      phone: formattedPhone,
      senderName: triggeredBy,
      direction: 'outbound',
      messageText,
      senderType: isAuto ? 'system' : 'staff',
      messageId: result.messageId || '',
      branch: opRecord.branch || 'All',
      status: result.success ? 'api_accepted' : 'failed',
      category: mediaId ? 'document' : 'transactional',
      module: 'op-records',
      transactionId: regNo,
      templateName: usedTemplate,
      documentRef: mediaId ? filename : '',
      mediaId,
      failureReason: result.success ? '' : (result.error || 'Send failed'),
      errorCode: result.errorCode ? String(result.errorCode) : '',
      triggeredBy,
      idempotencyKey,
      sentAt: result.success ? new Date() : null,
      failedAt: result.success ? null : new Date(),
    });

    return {
      success: result.success,
      messageId: result.messageId || '',
      status: logDoc.status,
      logId: logDoc._id,
      error: result.error,
    };
  } catch (err) {
    console.error('[WhatsApp OP Confirmation Error]', err.message);
    return { success: false, error: err.message };
  }
};

/**
 * Direct Approved Lab Report PDF WhatsApp Sharing.
 * Generates PDF on server -> uploads to Meta Media API -> sends via media_id -> logs audit trail.
 */
export const sendLabReportDocument = async (labOrder, options = {}) => {
  const { triggeredBy = 'Lab Staff', recipientPhone = '', manualStaffConfirmed = false } = options;

  const statusLower = String(labOrder.status || '').trim().toLowerCase();
  const isApproved = statusLower === 'result ready' || statusLower === 'completed' || statusLower === 'approved';
  if (!isApproved) {
    return {
      success: false,
      error: 'Only approved / Result ready lab reports can be shared on WhatsApp.',
    };
  }

  if (!manualStaffConfirmed && labOrder.whatsappConsent === false) {
    return { success: false, error: 'Patient has opted out of WhatsApp notifications.' };
  }

  const phoneToUse = recipientPhone || labOrder.phone || '';
  if (!phoneToUse || !adapter.validatePhoneNumber(phoneToUse)) {
    return { success: false, error: 'Valid 10-digit patient WhatsApp number is required.' };
  }

  const settings = await getNotificationSettings();
  const formattedPhone = adapter.formatPhoneNumber(phoneToUse);
  const reportId = labOrder.labOrderNo || labOrder.id || String(labOrder._id || '');
  const patientName = labOrder.patientName || labOrder.patient || 'Patient';
  const testName = labOrder.testName || labOrder.test || 'Laboratory Test';
  const filename = `Lab_Report_${reportId.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

  const branding = await getBrandingForBranch(labOrder.branch);
  const pdfBuffer = await generateLabReportPdfBuffer(labOrder, branding);

  const uploadRes = await adapter.uploadMedia(pdfBuffer, 'application/pdf', filename);
  if (!uploadRes.success || (!uploadRes.mediaId && !uploadRes.mediaUrl)) {
    await WhatsAppMessageLog.create({
      phone: formattedPhone,
      senderName: triggeredBy,
      direction: 'outbound',
      messageText: `Lab Report PDF (${reportId} - ${testName})`,
      senderType: 'staff',
      branch: labOrder.branch || 'All',
      status: 'failed',
      category: 'document',
      module: 'laboratory',
      transactionId: reportId,
      documentRef: filename,
      failureReason: uploadRes.error || 'WhatsApp PDF upload failed',
      errorCode: uploadRes.errorCode ? String(uploadRes.errorCode) : '',
      triggeredBy,
      failedAt: new Date(),
    });
    return { success: false, error: uploadRes.error || 'Failed to upload PDF for WhatsApp delivery' };
  }

  const caption = `Dear ${patientName}, please find attached your approved Laboratory Report (${reportId}) from Krishna Hospitals & Labs.`;
  const usedTemplate = settings.templates.labReportPdf || '';

  // Reconciled privacy-minimized 2-parameter mapping: {{1}} Patient Name, {{2}} Report Reference Number
  const sendRequest = usedTemplate
    ? {
        phoneNumber: formattedPhone,
        messageType: 'template',
        templateName: usedTemplate,
        templateLanguage: settings.defaultLanguage || 'en_US',
        headerDocument: uploadRes.mediaId
          ? { id: uploadRes.mediaId, filename }
          : { link: uploadRes.mediaUrl, filename },
        templateParameters: [patientName, reportId],
      }
    : {
        phoneNumber: formattedPhone,
        messageType: 'document',
        ...(uploadRes.mediaId ? { mediaId: uploadRes.mediaId } : { mediaUrl: uploadRes.mediaUrl }),
        mediaFilename: filename,
        mediaCaption: caption,
      };

  const result = await sendWithRetry(adapter, sendRequest, 3);
  const logDoc = await WhatsAppMessageLog.create({
    phone: formattedPhone,
    senderName: triggeredBy,
    direction: 'outbound',
    messageText: caption,
    senderType: 'staff',
    messageId: result.messageId || '',
    branch: labOrder.branch || 'All',
    status: result.success ? 'sent' : 'failed',
    category: 'document',
    module: 'laboratory',
    transactionId: reportId,
    templateName: usedTemplate,
    documentRef: filename,
    mediaId: uploadRes.mediaId,
    failureReason: result.success ? '' : (result.error || 'WhatsApp delivery failed'),
    errorCode: result.errorCode ? String(result.errorCode) : '',
    triggeredBy,
    sentAt: result.success ? new Date() : null,
    failedAt: result.success ? null : new Date(),
  });

  return {
    success: result.success,
    messageId: result.messageId || '',
    mediaId: uploadRes.mediaId,
    status: logDoc.status,
    logId: logDoc._id,
    error: result.error,
  };
};

/**
 * Retries a previously failed transactional/document WhatsApp message log.
 */
export const retryFailedMessage = async (logId, triggeredBy = 'Staff') => {
  const log = await WhatsAppMessageLog.findById(logId);
  if (!log) return { success: false, error: 'Message log not found' };
  if (log.status !== 'failed') {
    return { success: false, error: `Only failed messages can be retried (current status: ${log.status})` };
  }

  const request = log.mediaId
    ? {
        phoneNumber: log.phone,
        messageType: 'document',
        mediaId: log.mediaId,
        mediaFilename: log.documentRef || 'document.pdf',
        mediaCaption: log.messageText,
      }
    : {
        phoneNumber: log.phone,
        messageType: 'text',
        textContent: log.messageText,
      };

  const result = await sendWithRetry(adapter, request, 2);
  log.retryCount = (log.retryCount || 0) + 1;
  log.triggeredBy = triggeredBy;
  if (result.success) {
    log.status = 'api_accepted';
    log.messageId = result.messageId || log.messageId;
    log.sentAt = new Date();
    log.failureReason = '';
    log.errorCode = '';
  } else {
    log.failureReason = result.error || 'Retry failed';
    log.errorCode = result.errorCode ? String(result.errorCode) : '';
    log.failedAt = new Date();
  }
  await log.save();

  return { success: result.success, log, error: result.error };
};

/**
 * Executes a dequeued MongoDB Outbox Job (used by whatsapp.queue.js worker).
 */
export const executeOutboxJob = async (job) => {
  if (!job) return { skipped: true };

  if (job.jobType === 'op_registration_payment' || job.jobType === 'op_payment_success') {
    const opRecord = await OPRecord.findById(job.recordId).lean();
    if (!opRecord) return { skipped: true, reason: 'OP record no longer exists' };

    return sendOPRegistrationConfirmation(opRecord, {
      isAuto: true,
      triggeredBy: job.triggeredBy || 'Outbox Worker',
      attachReceipt: Boolean(job.payload?.attachReceipt),
    });
  }

  if (job.jobType === 'lab_report_pdf') {
    const labOrder = await Laboratory.findById(job.recordId).lean();
    if (!labOrder) return { skipped: true, reason: 'Lab order no longer exists' };

    return sendLabReportDocument(labOrder, {
      triggeredBy: job.triggeredBy || 'Outbox Worker',
      recipientPhone: job.payload?.phone || labOrder.phone,
    });
  }

  return { skipped: true, reason: `Unsupported jobType: ${job.jobType}` };
};
