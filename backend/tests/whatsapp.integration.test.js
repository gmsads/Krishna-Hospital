import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppAdapter } from '../src/modules/marketing/whatsapp.adapter.js';
import { generateLabReportPdfBuffer, generateOPReceiptPdfBuffer } from '../src/modules/marketing/whatsapp.pdf.service.js';
import { computeBackoffMs } from '../src/modules/marketing/whatsapp.queue.js';
import { sendLabReportDocument } from '../src/modules/marketing/whatsapp.notification.service.js';
import whatsappRoutes from '../src/modules/marketing/whatsapp.routes.js';

test('WhatsAppAdapter formats and validates 10-digit Indian phone numbers', () => {
  const adapter = new WhatsAppAdapter('https://graph.facebook.com/v22.0', 'tok', '123');
  assert.equal(adapter.validatePhoneNumber('9876543210'), true);
  assert.equal(adapter.validatePhoneNumber('12345'), false);
  assert.equal(adapter.formatPhoneNumber('9876543210'), '919876543210');
  assert.equal(adapter.formatPhoneNumber('91919876543210'), '919876543210');
});

test('WhatsAppAdapter builds privacy-minimized 2-parameter lab template with document header media_id', () => {
  const adapter = new WhatsAppAdapter('https://graph.facebook.com/v22.0', 'tok', '123');
  const payload = adapter.buildPayload({
    phoneNumber: '9876543210',
    messageType: 'template',
    templateName: 'kh_lab_report_pdf',
    templateLanguage: 'en_US',
    headerDocument: { id: 'MEDIA_999', filename: 'Lab_Report_LAB-0001.pdf' },
    templateParameters: ['Test Patient', 'LAB-0001'],
  });
  assert.equal(payload.messaging_product, 'whatsapp');
  assert.equal(payload.to, '919876543210');
  assert.equal(payload.template.components[0].type, 'header');
  assert.equal(payload.template.components[0].parameters[0].document.id, 'MEDIA_999');
  assert.equal(payload.template.components[1].type, 'body');
  assert.equal(payload.template.components[1].parameters.length, 2);
});

test('WhatsAppAdapter builds direct document payload using mediaId', () => {
  const adapter = new WhatsAppAdapter('https://graph.facebook.com/v22.0', 'tok', '123');
  const payload = adapter.buildPayload({
    phoneNumber: '9876543210',
    messageType: 'document',
    mediaId: 'MEDIA_123',
    mediaFilename: 'Receipt.pdf',
    mediaCaption: 'OP Receipt',
  });
  assert.equal(payload.document.id, 'MEDIA_123');
  assert.equal(payload.document.filename, 'Receipt.pdf');
});

test('WhatsAppAdapter rejects empty or oversized (>15MB) PDF buffers before network call', async () => {
  const adapter = new WhatsAppAdapter('https://graph.facebook.com/v22.0', 'tok', '123');
  const emptyRes = await adapter.uploadMedia(Buffer.alloc(0), 'application/pdf', 'empty.pdf');
  assert.equal(emptyRes.success, false);

  const hugeRes = await adapter.uploadMedia(Buffer.alloc(16 * 1024 * 1024), 'application/pdf', 'huge.pdf');
  assert.equal(hugeRes.success, false);
  assert.match(hugeRes.error, /15 MB/i);
});

test('Server PDF generator produces valid PDF buffers for synthetic Lab Report & OP Receipt', async () => {
  const labPdf = await generateLabReportPdfBuffer(
    {
      labOrderNo: 'LAB-TEST-001',
      opNumber: 'Reg-2026-0001',
      patientName: 'Synthetic Patient',
      age: '34',
      gender: 'Male',
      doctor: 'Dr. Test',
      branch: 'Central Campus',
      testName: 'Hemoglobin',
      method: 'Photometry',
      testRows: [{ name: 'Hemoglobin', result: '13.8 g/dL', normalRange: '13.0 - 17.0 g/dL' }],
      normalValues: 'Male: 13.0 - 17.0 g/dL',
    },
    { hospitalName: 'KRISHNA HOSPITALS TEST' }
  );
  assert.equal(Buffer.isBuffer(labPdf), true);
  assert.ok(labPdf.length > 500);
  assert.equal(labPdf.subarray(0, 5).toString('utf8'), '%PDF-');

  const opPdf = await generateOPReceiptPdfBuffer(
    {
      regNo: 'Reg-2026-0001',
      recordType: 'OP',
      patientName: 'Synthetic Patient',
      phone: '9876543210',
      doctor: 'Dr. Test',
      department: 'General Medicine',
      regDate: '2026-12-10',
      netAmount: 500,
      paidAmount: 500,
      dueBalance: 0,
      paymentStatus: 'Paid',
      paymentMethod: 'Cash',
    },
    { hospitalName: 'KRISHNA HOSPITALS TEST' }
  );
  assert.equal(Buffer.isBuffer(opPdf), true);
  assert.ok(opPdf.length > 500);
  assert.equal(opPdf.subarray(0, 5).toString('utf8'), '%PDF-');
});

test('Outbox queue exponential backoff schedule increases cleanly', () => {
  assert.equal(computeBackoffMs(1), 30000);
  assert.equal(computeBackoffMs(2), 120000);
  assert.equal(computeBackoffMs(3), 600000);
  assert.equal(computeBackoffMs(10), 600000);
});

test('Unapproved lab report and opted-out patient are strictly blocked before Meta API calls', async () => {
  const unapprovedRes = await sendLabReportDocument({
    labOrderNo: 'LAB-TEST-002',
    patientName: 'Synthetic Patient',
    phone: '9876543210',
    status: 'Sample collected',
    whatsappConsent: true,
  });
  assert.equal(unapprovedRes.success, false);
  assert.match(unapprovedRes.error, /approved|Result ready/i);

  const optedOutRes = await sendLabReportDocument({
    labOrderNo: 'LAB-TEST-003',
    patientName: 'Synthetic Patient',
    phone: '9876543210',
    status: 'Result ready',
    whatsappConsent: false,
  });
  assert.equal(optedOutRes.success, false);
  assert.match(optedOutRes.error, /opted out/i);
});

test('All private /marketing/* and /whatsapp/* routes require JWT protect middleware', () => {
  const publicWebhookPaths = new Set(['/whatsapp/receiver/message', '/marketing/webhook']);
  const routeLayers = whatsappRoutes.stack.filter((l) => l.route);
  assert.ok(routeLayers.length >= 25, 'Expected all WhatsApp & marketing routes registered');

  for (const layer of routeLayers) {
    const path = layer.route.path;
    const handlerNames = layer.route.stack.map((s) => s.name);
    if (publicWebhookPaths.has(path)) {
      assert.ok(!handlerNames.includes('protect'), `Webhook ${path} must remain public for Meta`);
    } else {
      assert.ok(
        handlerNames.includes('protect'),
        `Security violation: route ${path} is missing JWT protect middleware`
      );
    }
  }
});

test('OP registration template payload builds 6 body parameters cleanly', () => {
  const adapter = new WhatsAppAdapter('https://graph.facebook.com/v22.0', 'tok', '123');
  const payload = adapter.buildPayload({
    phoneNumber: '9876543210',
    messageType: 'template',
    templateName: 'kh_op_registration_payment',
    templateLanguage: 'en_US',
    templateParameters: ['Test Patient', 'Reg-2026-0001', 'Dr. Test', '2026-12-10', 'Rs. 500.00', 'Paid'],
  });
  assert.equal(payload.template.name, 'kh_op_registration_payment');
  assert.equal(payload.template.components[0].parameters.length, 6);
});

test('Payment success template payload builds 5 body parameters cleanly', () => {
  const adapter = new WhatsAppAdapter('https://graph.facebook.com/v22.0', 'tok', '123');
  const payload = adapter.buildPayload({
    phoneNumber: '9876543210',
    messageType: 'template',
    templateName: 'kh_payment_success',
    templateLanguage: 'en_US',
    templateParameters: ['Test Patient', 'Reg-2026-0001', 'Rs. 500.00', '2026-12-10', 'Paid'],
  });
  assert.equal(payload.template.name, 'kh_payment_success');
  assert.equal(payload.template.components[0].parameters.length, 5);
});

test('WhatsAppAdapter rejects invalid messageType and missing mediaId/mediaUrl', () => {
  const adapter = new WhatsAppAdapter('https://graph.facebook.com/v22.0', 'tok', '123');
  assert.throws(() => adapter.buildPayload({ phoneNumber: '9876543210', messageType: 'document' }), /mediaId or mediaUrl/);
  assert.throws(() => adapter.buildPayload({ phoneNumber: '9876543210', messageType: 'unknown_type' }), /Unsupported message type/);
});

test('Webhook HMAC-SHA256 rejects invalid or missing signatures when secret is configured', async () => {
  const { makeReceiverHandler } = await import('../src/modules/marketing/whatsapp.controller.js');
  const prevSecret = process.env.WHATSAPP_APP_SECRET;
  process.env.WHATSAPP_APP_SECRET = 'test_secret_value_123';
  try {
    let statusCode = 0;
    const res = {
      status(code) { statusCode = code; return this; },
      json() { return this; },
      end() { return this; },
    };
    await makeReceiverHandler(
      { rawBody: Buffer.from('{"entry":[]}'), body: { entry: [] }, headers: { 'x-hub-signature-256': 'sha256=deadbeef' } },
      res
    );
    assert.equal(statusCode, 401);
  } finally {
    if (prevSecret === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = prevSecret;
  }
});

test('Queue status route is registered and JWT protected', () => {
  const qLayer = whatsappRoutes.stack.find((l) => l.route && l.route.path === '/whatsapp/queue-status');
  assert.ok(qLayer, 'Expected /whatsapp/queue-status route');
  assert.ok(qLayer.route.stack.map((s) => s.name).includes('protect'));
});
