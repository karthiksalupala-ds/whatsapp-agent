import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import type { Order, Tenant } from './types';
import { buildUpiLink } from './utils';

export async function generateInvoicePdfBuffer(order: Order, tenant: Tenant): Promise<Buffer> {
  const upiLink = buildUpiLink({
    upiId: tenant.upiId,
    payeeName: tenant.upiName,
    amount: order.totalAmount,
    note: `Order ${order.orderNumber}`,
  });

  const qrPng = await QRCode.toBuffer(upiLink, {
    width: 140,
    margin: 1,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header bar
    doc.rect(48, 42, 499, 6).fill('#0E8A4D');

    doc.fillColor('#0F172A').fontSize(20).font('Helvetica-Bold').text(tenant.name, 48, 64);
    doc
      .fillColor('#475569')
      .fontSize(10)
      .font('Helvetica')
      .text(`${tenant.city} · Owner: ${tenant.ownerName} (${tenant.ownerPhone})`, 48, 90);
    if (tenant.gstin) {
      doc.text(`GSTIN: ${tenant.gstin}`, 48, 104);
    }

    doc
      .fillColor('#0E8A4D')
      .fontSize(11)
      .font('Helvetica-Bold')
      .text('ORDER BILL / INVOICE', 400, 66, { align: 'right', width: 147 });
    doc
      .fillColor('#0F172A')
      .fontSize(12)
      .text(`#${order.orderNumber}`, 400, 82, { align: 'right', width: 147 });
    doc
      .fillColor('#64748B')
      .fontSize(9)
      .font('Helvetica')
      .text(new Date(order.createdAt).toLocaleString('en-IN'), 400, 99, {
        align: 'right',
        width: 147,
      });

    // Divider
    doc.moveTo(48, 128).lineTo(547, 128).strokeColor('#E5EAF0').lineWidth(1).stroke();

    // Customer & Delivery info
    doc.fillColor('#64748B').fontSize(9).font('Helvetica-Bold').text('BILLED TO', 48, 144);
    doc.fillColor('#0F172A').fontSize(11).font('Helvetica-Bold').text(order.customerName, 48, 158);
    doc.fillColor('#475569').fontSize(10).font('Helvetica').text(order.customerPhone, 48, 174);
    if (order.deliveryArea || order.deliveryAddress) {
      doc.text(order.deliveryAddress || order.deliveryArea || '', 48, 189, { width: 260 });
    }

    doc.fillColor('#64748B').fontSize(9).font('Helvetica-Bold').text('ORDER STATUS', 360, 144);
    doc
      .fillColor('#0F172A')
      .fontSize(10)
      .font('Helvetica-Bold')
      .text(order.status.replace(/_/g, ' ').toUpperCase(), 360, 158);
    doc
      .fillColor('#475569')
      .font('Helvetica')
      .text(
        `Payment: ${order.paymentMethod.toUpperCase()} (${order.paymentStatus.toUpperCase()})`,
        360,
        174
      );

    // Table header
    const tableTop = 236;
    doc.rect(48, tableTop, 499, 26).fill('#F7F9FC');
    doc.fillColor('#475569').fontSize(9).font('Helvetica-Bold');
    doc.text('ITEM', 58, tableTop + 9);
    doc.text('TIER', 250, tableTop + 9);
    doc.text('QTY', 330, tableTop + 9, { width: 50, align: 'right' });
    doc.text('RATE (INR)', 390, tableTop + 9, { width: 70, align: 'right' });
    doc.text('AMOUNT', 465, tableTop + 9, { width: 72, align: 'right' });

    let y = tableTop + 34;
    doc.font('Helvetica').fontSize(10);
    for (const item of order.items) {
      doc.fillColor('#0F172A').text(`${item.productName} (${item.unitLabel})`, 58, y, {
        width: 185,
      });
      doc
        .fillColor(item.pricingTier === 'wholesale' ? '#0E8A4D' : '#64748B')
        .fontSize(9)
        .text(item.pricingTier.toUpperCase(), 250, y + 1);
      doc
        .fillColor('#0F172A')
        .fontSize(10)
        .text(String(item.qty), 330, y, { width: 50, align: 'right' });
      doc.text(`Rs. ${item.unitPrice.toLocaleString('en-IN')}`, 390, y, {
        width: 70,
        align: 'right',
      });
      doc.font('Helvetica-Bold').text(`Rs. ${item.lineTotal.toLocaleString('en-IN')}`, 465, y, {
        width: 72,
        align: 'right',
      });
      doc.font('Helvetica');
      y += 28;
      doc.moveTo(48, y - 6).lineTo(547, y - 6).strokeColor('#F1F5F9').lineWidth(1).stroke();
    }

    // Totals
    y += 10;
    const labelX = 360;
    const valX = 465;
    doc.fillColor('#475569').fontSize(10).text('Subtotal', labelX, y, { width: 100, align: 'right' });
    doc
      .fillColor('#0F172A')
      .text(`Rs. ${order.subtotal.toLocaleString('en-IN')}`, valX, y, { width: 72, align: 'right' });
    y += 18;
    doc
      .fillColor('#475569')
      .text('Delivery Fee', labelX, y, { width: 100, align: 'right' });
    doc
      .fillColor(order.deliveryFee === 0 ? '#0E8A4D' : '#0F172A')
      .text(
        order.deliveryFee === 0 ? 'FREE' : `Rs. ${order.deliveryFee.toLocaleString('en-IN')}`,
        valX,
        y,
        { width: 72, align: 'right' }
      );
    y += 24;
    doc.moveTo(350, y - 6).lineTo(547, y - 6).strokeColor('#0F172A').lineWidth(1.2).stroke();
    doc
      .fillColor('#0F172A')
      .fontSize(13)
      .font('Helvetica-Bold')
      .text('Total', labelX, y, { width: 100, align: 'right' });
    doc.text(`Rs. ${order.totalAmount.toLocaleString('en-IN')}`, valX - 10, y, {
      width: 82,
      align: 'right',
    });

    // UPI QR Section
    const qrTop = Math.max(y + 54, 420);
    doc.roundedRect(48, qrTop, 499, 130, 10).fillAndStroke('#F7F9FC', '#E5EAF0');
    doc.image(qrPng, 66, qrTop + 14, { width: 102, height: 102 });

    doc
      .fillColor('#0F172A')
      .fontSize(12)
      .font('Helvetica-Bold')
      .text('Pay via UPI (Scan QR)', 190, qrTop + 26);
    doc
      .fillColor('#475569')
      .fontSize(10)
      .font('Helvetica')
      .text(`UPI ID: ${tenant.upiId}`, 190, qrTop + 48);
    doc.text(`Amount: Rs. ${order.totalAmount.toLocaleString('en-IN')}`, 190, qrTop + 66);
    doc.text(`Reference: ${order.orderNumber}`, 190, qrTop + 84);
    doc
      .fillColor('#64748B')
      .fontSize(9)
      .text('Supports PhonePe, Google Pay, Paytm & BHIM.', 190, qrTop + 104);

    // Footer
    doc
      .fillColor('#64748B')
      .fontSize(9)
      .text(tenant.invoiceFooter, 48, 760, { align: 'center', width: 499 });
    doc
      .fontSize(8)
      .text('Generated by KaryaFlow WhatsApp Agents Platform', 48, 776, {
        align: 'center',
        width: 499,
      });

    doc.end();
  });
}
