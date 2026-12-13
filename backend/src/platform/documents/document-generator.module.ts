import { Global, Injectable, Module } from '@nestjs/common';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

@Injectable()
export class DocumentGeneratorService {
  async generateReceiptPdf(input: {
    institutionName: string;
    receiptNumber: string;
    studentName: string;
    admissionNumber: string;
    invoiceTitle: string;
    amountPaise: bigint;
    paymentMode: string;
    paidAt: Date;
    verificationUrl: string;
  }): Promise<Buffer> {
    const qrDataUrl = await QRCode.toDataURL(input.verificationUrl, { width: 110, margin: 1 });
    return this.renderPdfBuffer((doc) => {
      doc.rect(0, 0, doc.page.width, 84).fill('#0B1F3A');
      doc.fillColor('#FFFFFF').fontSize(18).text(input.institutionName, 40, 24);
      doc.fontSize(11).fillColor('#99F6E4').text('OFFICIAL FEE PAYMENT RECEIPT', 40, 50);

      doc.fillColor('#0F172A').fontSize(12);
      let y = 115;
      const rows: Array<[string, string]> = [
        ['Receipt Number', input.receiptNumber],
        ['Payment Date', input.paidAt.toISOString().slice(0, 10)],
        ['Student Name', input.studentName],
        ['Admission Number', input.admissionNumber],
        ['Fee Head / Invoice', input.invoiceTitle],
        ['Payment Mode', input.paymentMode],
        ['Amount Paid (INR)', `Rs. ${(Number(input.amountPaise) / 100).toFixed(2)}`],
      ];

      for (const [label, val] of rows) {
        doc.font('Helvetica-Bold').text(`${label}:`, 40, y, { width: 170 });
        doc.font('Helvetica').text(val, 220, y);
        y += 24;
      }

      doc.image(qrDataUrl, 440, 115, { width: 100 });
      doc.fontSize(9).fillColor('#64748B').text('Digitally generated receipt', 40, y + 30);
    });
  }

  async generateCertificatePdf(input: {
    institutionName: string;
    boardOrAffiliation?: string | null;
    certificateType: string;
    serialNumber: string;
    recipientName: string;
    recipientCode: string;
    programOrDesignation: string;
    purpose: string;
    issuedAt: Date;
    verificationUrl: string;
  }): Promise<Buffer> {
    const qrDataUrl = await QRCode.toDataURL(input.verificationUrl, { width: 110, margin: 1 });
    return this.renderPdfBuffer((doc) => {
      doc.rect(24, 24, doc.page.width - 48, doc.page.height - 48).lineWidth(2).stroke('#0B1F3A');
      doc.rect(24, 24, doc.page.width - 48, 76).fill('#0B1F3A');
      doc.fillColor('#FFFFFF').fontSize(18).text(input.institutionName, 44, 42, { align: 'center' });
      if (input.boardOrAffiliation) {
        doc.fontSize(10).fillColor('#CBD5E1').text(input.boardOrAffiliation, 44, 68, { align: 'center' });
      }

      doc.fillColor('#0D9488').fontSize(16).font('Helvetica-Bold')
        .text(`${input.certificateType.replace(/_/g, ' ')} CERTIFICATE`, 44, 130, { align: 'center' });

      doc.fillColor('#0F172A').font('Helvetica').fontSize(12);
      doc.text(`Serial No: ${input.serialNumber}`, 48, 175);
      doc.text(`Date of Issue: ${input.issuedAt.toISOString().slice(0, 10)}`, 360, 175);

      const body =
        `This is to certify that ${input.recipientName} (ID: ${input.recipientCode}), ` +
        `associated with ${input.programOrDesignation} at ${input.institutionName}, ` +
        `is an authorised bonafide member as per official institutional records. ` +
        `Issued for the stated purpose: ${input.purpose}.`;

      doc.fontSize(13).text(body, 48, 225, { width: doc.page.width - 96, lineGap: 6 });

      doc.image(qrDataUrl, 48, 360, { width: 95 });
      doc.fontSize(9).fillColor('#64748B').text('Scan QR to verify authenticity', 48, 462);
      doc.fontSize(11).fillColor('#0F172A').text('Authorised Signatory / Principal', 350, 430);
    });
  }

  async generateStudentRosterExcel(
    institutionName: string,
    students: Array<{
      admissionNumber: string;
      firstName: string;
      lastName: string;
      className: string;
      sectionName: string;
      status: string;
    }>,
  ): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'EduOps India';
    const ws = wb.addWorksheet('Students');
    ws.addRow([`${institutionName} - Student Roster`]);
    ws.addRow(['Admission No', 'First Name', 'Last Name', 'Program/Class', 'Section', 'Status']);
    for (const s of students) {
      ws.addRow([
        s.admissionNumber,
        s.firstName,
        s.lastName,
        s.className,
        s.sectionName,
        s.status,
      ]);
    }
    const arrayBuffer = await wb.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  private renderPdfBuffer(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      build(doc);
      doc.end();
    });
  }
}

@Global()
@Module({
  providers: [DocumentGeneratorService],
  exports: [DocumentGeneratorService],
})
export class DocumentGeneratorModule {}
