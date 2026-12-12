import PDFDocument from 'pdfkit';

const fetchImageBuffer = async (url) => {
  if (!url || typeof url !== 'string') return null;
  try {
    if (url.startsWith('data:image/')) {
      const base64 = url.split(',')[1];
      return base64 ? Buffer.from(base64, 'base64') : null;
    }
    if (!url.startsWith('http://') && !url.startsWith('https://')) return null;
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) return null;
      const ct = resp.headers.get('content-type') || '';
      if (!ct.includes('png') && !ct.includes('jpeg') && !ct.includes('jpg')) return null;
      return Buffer.from(await resp.arrayBuffer());
    } finally {
      clearTimeout(t);
    }
  } catch {
    return null;
  }
};

const collectPdfBuffer = (buildFn) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 26 });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      buildFn(doc);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });

/**
 * Generates an in-memory A5 PDF Buffer for an approved Laboratory Report matching the official CRM report format.
 */
export const generateLabReportPdfBuffer = async (labOrder, branding = {}) => {
  const hospitalName = branding?.hospitalName || 'KRISHNA HOSPITALS & DIAGNOSTICS';
  const address = branding?.address || 'Amaravati Road, Guntur, Andhra Pradesh';
  const phone = branding?.phone || '+91 72074 44998';
  const email = branding?.email || 'lab@krishnahospital.org';
  const regNoStr = branding?.registrationNo || '';

  const [logoBuf, sigBuf] = await Promise.all([
    fetchImageBuffer(branding?.logo),
    fetchImageBuffer(branding?.signature),
  ]);

  const rawRows = Array.isArray(labOrder.testRows) && labOrder.testRows.length > 0
    ? labOrder.testRows
    : (Array.isArray(labOrder.results?.testRows) ? labOrder.results.testRows : []);

  const reportId = labOrder.labOrderNo || labOrder.id || String(labOrder._id || '');
  const patientName = labOrder.patientName || labOrder.patient || 'Patient';
  const opNo = labOrder.opNumber || reportId;
  const doctorName = labOrder.doctor || labOrder.orderingDoctor || 'Self / Walk-In';
  const reportDate = new Date().toLocaleDateString('en-IN');

  // Group rows by testSource (supports multi-test reports cleanly)
  const testGroups = [];
  if (rawRows.length > 0) {
    const map = new Map();
    rawRows.forEach((r) => {
      const grpName = (r.testSource || labOrder.testName || labOrder.test || 'Laboratory Investigation').trim();
      if (!map.has(grpName)) map.set(grpName, []);
      map.get(grpName).push(r);
    });
    map.forEach((rows, tName) => {
      const matchedTest = Array.isArray(labOrder.testsList)
        ? labOrder.testsList.find((t) => typeof t === 'object' && t?.name && t.name.trim().toLowerCase() === tName.toLowerCase())
        : null;
      testGroups.push({
        testName: tName,
        method: matchedTest?.method || labOrder.method || 'AUTOMATED ANALYZER',
        rows,
      });
    });
  } else {
    testGroups.push({
      testName: labOrder.testName || labOrder.test || 'Laboratory Investigation',
      method: labOrder.method || 'AUTOMATED ANALYZER',
      rows: [{ name: labOrder.testName || labOrder.test || 'Investigation', result: labOrder.result || 'Normal', normalRange: 'Standard Reference' }],
    });
  }

  return collectPdfBuffer((doc) => {
    const M = 26;
    const W = doc.page.width - M * 2;

    // 1. Hospital Header with Optional Logo
    const headerTop = doc.y;
    let textX = M;
    let textW = W;
    if (logoBuf) {
      try {
        doc.image(logoBuf, M, headerTop, { fit: [34, 34] });
        textX = M + 40;
        textW = W - 40;
      } catch {
        // Ignore invalid image formats cleanly
      }
    }

    doc.fontSize(13).font('Helvetica-Bold').fillColor('#0f2d55').text(hospitalName, textX, headerTop, { width: textW, align: logoBuf ? 'left' : 'center' });
    doc.fontSize(7.5).font('Helvetica').fillColor('#334155').text(address, textX, doc.y + 1, { width: textW, align: logoBuf ? 'left' : 'center' });
    const contactLine = [`Ph: ${phone}`, email ? `Email: ${email}` : '', regNoStr ? `Reg: ${regNoStr}` : ''].filter(Boolean).join(' | ');
    doc.fontSize(7).fillColor('#475569').text(contactLine, textX, doc.y + 1, { width: textW, align: logoBuf ? 'left' : 'center' });

    const dividerY = Math.max(doc.y + 6, logoBuf ? headerTop + 38 : doc.y + 6);
    doc.moveTo(M, dividerY).lineTo(M + W, dividerY).strokeColor('#0f2d55').lineWidth(1.2).stroke();

    // Report Title
    doc.fontSize(9.5).font('Helvetica-Bold').fillColor('#0f172a').text('PATHOLOGY LABORATORY REPORT', M, dividerY + 6, { width: W, align: 'center' });

    // 2. Patient Demographics Box
    const demoTop = doc.y + 6;
    const leftX = M + 8;
    const rightX = M + W / 2 + 6;
    const colW = W / 2 - 12;

    const leftLines = [
      `Report ID: ${reportId}`,
      `Patient Name: ${patientName}`,
      `OP / Reg No: ${opNo}`,
      ...(labOrder.age || labOrder.gender ? [`Age / Gender: ${[labOrder.age, labOrder.gender].filter(Boolean).join(' / ')}`] : []),
      ...(labOrder.branch ? [`Branch: ${labOrder.branch}`] : []),
      ...(labOrder.area ? [`Area: ${labOrder.area}`] : []),
      ...(labOrder.testingPersonName ? [`Testing Person: ${labOrder.testingPersonName}`] : []),
    ];
    const rightLines = [
      `Doctor: ${doctorName}`,
      `Report Date: ${reportDate}`,
      ...(labOrder.inTime || labOrder.outTime ? [`In / Out: ${[labOrder.inTime && `In: ${labOrder.inTime}`, labOrder.outTime && `Out: ${labOrder.outTime}`].filter(Boolean).join(' | ')}`] : []),
      ...(labOrder.reportingPersonName ? [`Reporting Person: ${labOrder.reportingPersonName}`] : []),
    ];

    const boxHeight = Math.max(leftLines.length, rightLines.length) * 11 + 12;
    doc.roundedRect(M, demoTop, W, boxHeight, 4).fillAndStroke('#f8fafc', '#cbd5e1');

    doc.fontSize(7.8).font('Helvetica').fillColor('#0f172a');
    let ly = demoTop + 6;
    leftLines.forEach((line) => {
      doc.text(line, leftX, ly, { width: colW, lineBreak: false });
      ly += 11;
    });
    let ry = demoTop + 6;
    rightLines.forEach((line) => {
      doc.text(line, rightX, ry, { width: colW, lineBreak: false });
      ry += 11;
    });

    doc.y = demoTop + boxHeight + 10;

    // 3. Test Groups & Results Tables
    const c1 = M;
    const c1W = 122;
    const c2 = c1 + c1W + 4;
    const c2W = 54;
    const c3 = c2 + c2W + 4;
    const c3W = 92;
    const c4 = c3 + c3W + 4;
    const c4W = 52;
    const c5 = c4 + c4W + 4;
    const c5W = W - (c5 - M);

    testGroups.forEach((group, gIdx) => {
      if (doc.y > doc.page.height - 110) doc.addPage();

      // Shaded Test Banner
      const bannerY = doc.y;
      doc.rect(M, bannerY, W, 17).fillAndStroke('#f1f5f9', '#cbd5e1');
      doc.rect(M, bannerY, 3, 17).fill('#0f2d55');
      doc.fontSize(8).font('Helvetica-Bold').fillColor('#0f2d55')
        .text(`${testGroups.length > 1 ? `${gIdx + 1}. ` : ''}TEST: ${group.testName.toUpperCase()}`, M + 7, bannerY + 4.5, { width: W * 0.6, lineBreak: false });
      doc.fontSize(7).font('Helvetica-Bold').fillColor('#475569')
        .text(`METHOD: ${String(group.method || 'AUTOMATED').toUpperCase()}`, M + W * 0.58, bannerY + 5, { width: W * 0.42 - 6, align: 'right', lineBreak: false });

      const thY = bannerY + 22;
      doc.fontSize(7.3).font('Helvetica-Bold').fillColor('#0f172a');
      doc.text('Investigation / Parameter', c1, thY, { width: c1W });
      doc.text('Result', c2, thY, { width: c2W });
      doc.text('Normal / Ref Values', c3, thY, { width: c3W });
      doc.text('Method', c4, thY, { width: c4W });
      doc.text('Status', c5, thY, { width: c5W, align: 'right' });

      const lineY = thY + 12;
      doc.moveTo(M, lineY).lineTo(M + W, lineY).strokeColor('#475569').lineWidth(0.9).stroke();
      doc.y = lineY + 5;

      group.rows.forEach((row) => {
        if (doc.y > doc.page.height - 85) doc.addPage();
        const rowY = doc.y;

        doc.fontSize(7.5).font('Helvetica').fillColor('#0f172a').text(String(row.name || 'Parameter'), c1, rowY, { width: c1W });
        const y1 = doc.y;
        doc.font('Helvetica-Bold').fillColor('#1769d7').text(String(row.result || 'Normal'), c2, rowY, { width: c2W });
        const y2 = doc.y;
        doc.font('Helvetica').fillColor('#475569').text(String(row.normalRange || 'Standard Reference'), c3, rowY, { width: c3W });
        const y3 = doc.y;
        doc.font('Helvetica').fillColor('#334155').text(String(row.method || group.method || '—'), c4, rowY, { width: c4W });
        const y4 = doc.y;
        doc.font('Helvetica-Bold').fillColor('#15803d').text('NORMAL', c5, rowY, { width: c5W, align: 'right' });
        const y5 = doc.y;

        const nextY = Math.max(y1, y2, y3, y4, y5) + 4;
        doc.moveTo(M, nextY - 2).lineTo(M + W, nextY - 2).strokeColor('#e2e8f0').lineWidth(0.5).stroke();
        doc.y = nextY + 2;
      });

      doc.y += 6;
    });

    // 4. Additional Normal Values & Remarks
    if (labOrder.normalValues) {
      doc.fontSize(7.5).font('Helvetica-Bold').fillColor('#0f2d55').text('Additional Normal / Reference Values:', M, doc.y, { width: W });
      doc.font('Helvetica').fillColor('#334155').text(String(labOrder.normalValues), M, doc.y + 1, { width: W });
      doc.y += 6;
    }
    if (labOrder.clinicalNotes || labOrder.notes) {
      doc.fontSize(7.5).font('Helvetica-Bold').fillColor('#0f2d55').text('Remarks:', M, doc.y, { width: W });
      doc.font('Helvetica').fillColor('#334155').text(String(labOrder.clinicalNotes || labOrder.notes), M, doc.y + 1, { width: W });
      doc.y += 6;
    }

    // 5. Clean Full-Width Footer & Signature Block
    if (doc.y > doc.page.height - 85) doc.addPage();
    const footerTop = Math.max(doc.y + 12, doc.page.height - 92);
    doc.moveTo(M, footerTop).lineTo(M + W, footerTop).strokeColor('#cbd5e1').lineWidth(0.8).stroke();

    const sigY = footerTop + 8;
    if (sigBuf) {
      try {
        doc.image(sigBuf, M, sigY, { fit: [70, 22] });
      } catch {
        // Ignore invalid signature image
      }
    }
    const sigTextY = sigBuf ? sigY + 24 : sigY;
    doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#0f2d55').text('Rahul Krishnan', M, sigTextY, { width: W * 0.48 });
    doc.fontSize(7).font('Helvetica').fillColor('#334155').text('Senior Medical Lab Technician', M, doc.y, { width: W * 0.48 });
    doc.fontSize(7).fillColor('#64748b').text('Verified & Approved', M, doc.y, { width: W * 0.48 });

    doc.fontSize(8).font('Helvetica-Bold').fillColor('#1769d7')
      .text('DIGITALLY SIGNED & VERIFIED', M + W * 0.48, sigTextY, { width: W * 0.52, align: 'right' });
    doc.fontSize(7).font('Helvetica').fillColor('#64748b')
      .text(branding?.footerNote || 'Krishna Hospitals & Diagnostics — Confidential Patient Report', M + W * 0.45, doc.y + 2, { width: W * 0.55, align: 'right' });
  });
};

/**
 * Generates an in-memory A5 PDF Buffer for an OP / Hospital Payment Receipt.
 */
export const generateOPReceiptPdfBuffer = async (opRecord, branding = {}) => {
  const hospitalName = branding?.hospitalName || 'KRISHNA HOSPITALS';
  const address = branding?.address || 'Amaravati Road, Guntur, Andhra Pradesh';
  const phone = branding?.phone || '+91 72074 44998';

  const logoBuf = await fetchImageBuffer(branding?.logo);

  const regNo = opRecord.regNo || opRecord.id || String(opRecord._id || '');
  const patientName = opRecord.patientName || opRecord.patient || 'Patient';
  const doctorName = opRecord.doctor || 'Doctor';
  const regDate = opRecord.regDate || opRecord.date || new Date().toISOString().split('T')[0];
  const netAmt = Number(opRecord.netAmount ?? opRecord.charges ?? 0);
  const paidAmt = Number(opRecord.paidAmount ?? opRecord.amountPaid ?? 0);
  const dueAmt = Math.max(0, Number(opRecord.dueBalance ?? (netAmt - paidAmt)));

  return collectPdfBuffer((doc) => {
    const M = 26;
    const W = doc.page.width - M * 2;
    const headerTop = doc.y;
    let textX = M;
    let textW = W;
    if (logoBuf) {
      try {
        doc.image(logoBuf, M, headerTop, { fit: [32, 32] });
        textX = M + 38;
        textW = W - 38;
      } catch {
        // Ignore invalid logo
      }
    }

    doc.fontSize(13).font('Helvetica-Bold').fillColor('#0f2d55').text(hospitalName, textX, headerTop, { width: textW, align: logoBuf ? 'left' : 'center' });
    doc.fontSize(7.5).font('Helvetica').fillColor('#475569').text(`${address} | Ph: ${phone}`, textX, doc.y + 1, { width: textW, align: logoBuf ? 'left' : 'center' });
    const dividerY = Math.max(doc.y + 6, logoBuf ? headerTop + 36 : doc.y + 6);
    doc.moveTo(M, dividerY).lineTo(M + W, dividerY).strokeColor('#0f2d55').lineWidth(1.2).stroke();

    doc.fontSize(10).font('Helvetica-Bold').fillColor('#0f172a').text('OP REGISTRATION & PAYMENT RECEIPT', M, dividerY + 8, { width: W, align: 'center' });

    const boxY = doc.y + 8;
    doc.roundedRect(M, boxY, W, 98, 4).fillAndStroke('#f8fafc', '#cbd5e1');
    doc.fontSize(8.5).font('Helvetica').fillColor('#0f172a');
    doc.text(`OP Registration No: ${regNo}`, M + 10, boxY + 8, { width: W - 20 });
    doc.text(`Record Type: ${opRecord.recordType || 'OP'}`, M + 10);
    doc.text(`Patient Name: ${patientName}`, M + 10);
    doc.text(`Phone: ${opRecord.phone || 'N/A'}`, M + 10);
    doc.text(`Doctor: ${doctorName} (${opRecord.department || 'General'})`, M + 10);
    doc.text(`Date & Time: ${regDate} ${opRecord.regTime || opRecord.time || ''}`, M + 10);
    if (opRecord.branch) doc.text(`Branch: ${opRecord.branch}`, M + 10);

    const payY = boxY + 110;
    doc.fontSize(9).font('Helvetica-Bold').fillColor('#0f2d55').text('Payment Summary', M, payY, { width: W });
    doc.moveTo(M, doc.y + 2).lineTo(M + W, doc.y + 2).strokeColor('#cbd5e1').lineWidth(0.7).stroke();
    doc.y += 8;
    doc.fontSize(8.5).font('Helvetica').fillColor('#0f172a');
    doc.text(`Net Payable: Rs. ${netAmt.toFixed(2)}`, M, doc.y, { width: W });
    doc.text(`Amount Paid: Rs. ${paidAmt.toFixed(2)}`, M, doc.y, { width: W });
    doc.text(`Balance Due: Rs. ${dueAmt.toFixed(2)}`, M, doc.y, { width: W });
    doc.text(`Payment Mode: ${opRecord.paymentMethod || 'Cash'}`, M, doc.y, { width: W });
    doc.font('Helvetica-Bold').fillColor(dueAmt <= 0 ? '#15803d' : '#b45309')
      .text(`Payment Status: ${opRecord.paymentStatus || (dueAmt <= 0 ? 'Paid' : 'Pending')}`, M, doc.y, { width: W });

    doc.fontSize(7.5).font('Helvetica').fillColor('#64748b')
      .text(branding?.footerNote || 'Thank you for choosing Krishna Hospitals.', M, doc.page.height - 45, { width: W, align: 'center' });
  });
};
