import PDFDocument from 'pdfkit';
import { GrcReportService } from './grc-report.service.js';

// Deliberately a lightweight, pure-JS PDF library (no headless-browser
// runtime dependency added to the API server) — the posture pack is a
// structured data report, not brand chrome; pdfkit renders it directly
// without a Chromium process to manage in production.

const PAGE_MARGIN = 50;

function heading(doc: PDFKit.PDFDocument, text: string): void {
    doc.moveDown(0.5).fontSize(14).fillColor('#0a1020').text(text, { underline: false });
    doc.moveTo(doc.x, doc.y + 2).lineTo(doc.page.width - PAGE_MARGIN, doc.y + 2).strokeColor('#cccccc').stroke();
    doc.moveDown(0.5).fontSize(10).fillColor('#000000');
}

function row(doc: PDFKit.PDFDocument, label: string, value: string): void {
    doc.fontSize(10).fillColor('#444444').text(label, { continued: true }).fillColor('#000000').text(`  ${value}`);
}

export class GrcReportPdfService {
    static async posturePackPdf(orgId: string, orgName: string): Promise<Buffer> {
        const [pack, assuranceMap] = await Promise.all([
            GrcReportService.posturePack(orgId),
            GrcReportService.assuranceMap(orgId),
        ]);

        const doc = new PDFDocument({ margin: PAGE_MARGIN, size: 'A4', bufferPages: true });
        const chunks: Buffer[] = [];
        doc.on('data', (c: Buffer) => chunks.push(c));
        const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

        doc.fontSize(20).fillColor('#0a1020').text('Risk & Compliance Posture Pack', { align: 'left' });
        doc.fontSize(11).fillColor('#555555').text(orgName);
        doc.fontSize(9).fillColor('#888888').text(`Generated ${new Date(pack.generatedAt).toLocaleString()}`);

        heading(doc, 'Framework coverage');
        if (pack.frameworks.length === 0) {
            doc.text('No active frameworks.');
        }
        for (const fw of pack.frameworks as any[]) {
            doc.fontSize(11).fillColor('#000000').text(`${fw.name} (${fw.versionLabel})`);
            if (fw.total !== undefined) {
                row(doc, 'Covered:', `${fw.covered}/${fw.total}  (${fw.coveredIndependentlyTested} independently tested)`);
                row(doc, 'Partially covered:', String(fw.partiallyCovered));
                row(doc, 'Gaps:', String(fw.gaps));
            }
            doc.moveDown(0.3);
        }

        heading(doc, 'Controls');
        row(doc, 'Total:', String(pack.controls.total));
        row(doc, 'By status:', JSON.stringify(pack.controls.byStatus));
        row(doc, 'By assurance:', JSON.stringify(pack.controls.byAssurance));

        heading(doc, 'Risk register');
        row(doc, 'Open risks:', String(pack.risks.open));
        row(doc, 'By band:', JSON.stringify(pack.risks.byBand));
        if (pack.risks.aboveAppetite.length > 0) {
            doc.moveDown(0.3).fontSize(10).fillColor('#8a1c1c').text('Above appetite:');
            for (const r of pack.risks.aboveAppetite as any[]) {
                doc.fillColor('#000000').text(`  • ${r.title} — residual ${r.residualScore} (${r.category}), ${r.status}`);
            }
        }
        if (pack.risks.acceptancesInForce.length > 0) {
            doc.moveDown(0.3).fontSize(10).fillColor('#444444').text('Acceptances in force:');
            for (const a of pack.risks.acceptancesInForce as any[]) {
                const expiry = a.acceptedUntil ? new Date(a.acceptedUntil).toDateString() : 'no expiry recorded';
                doc.fillColor(a.expiringWithin90d ? '#8a1c1c' : '#000000')
                    .text(`  • ${a.title} — residual ${a.residualScore}, re-review by ${expiry}${a.expiringWithin90d ? ' (expiring soon)' : ''}`);
            }
        }

        heading(doc, 'Findings');
        row(doc, 'Open:', String(pack.findings.open));
        row(doc, 'By severity:', JSON.stringify(pack.findings.bySeverity));
        row(doc, 'Overdue remediation Missions:', String(pack.findings.overdueRemediations));

        heading(doc, 'Evidence');
        row(doc, 'Total:', String(pack.evidence.total));
        row(doc, 'By freshness:', JSON.stringify(pack.evidence.byState));

        heading(doc, 'Assurance map — who tested each control, and as whom');
        doc.fontSize(9);
        for (const entry of assuranceMap) {
            const last = entry.lastTest;
            const line = last
                ? `${entry.name}: ${last.testType} ${last.result} by ${last.testerName ?? last.testerId} [${last.provider}] on ${new Date(last.at).toDateString()}`
                : `${entry.name}: no test on record (${entry.assurance})`;
            doc.fillColor(last?.result === 'INEFFECTIVE' ? '#8a1c1c' : '#000000').text(line);
        }

        doc.end();
        return done;
    }
}
