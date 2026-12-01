import "server-only";
import PDFDocument from "pdfkit";
import { expenseCategories, type ExpenseCategory, type ExpenseLedgerKind } from "@/lib/expenses";
import { minorAmount } from "@/lib/money";
import { tripCalendar } from "@/lib/trip-calendar";
import type { readExpenseReport } from "./expenses";
import { printText, reportText } from "./expense-report-text";

type Report = Awaited<ReturnType<typeof readExpenseReport>>;
type Column = { label: string; width: number; align?: "right"; userText?: boolean };
const plum = "#49283E";
const ink = "#28212A";
const muted = "#6E626B";
const border = "#E8DFE4";
const tint = "#FAF6F8";
const margin = 42;
const padding = 9;
const dates = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});
export function renderExpenseReport({ trip, rows }: Report, kind: ExpenseLedgerKind, now = new Date()) {
  const group = kind === "group";
  const label = group ? "Group" : "Personal";
  const title = `${label} expense report`;
  const reportDate = dates.format(new Date(tripCalendar(now).date));
  const travelDates = dates.formatRange(new Date(trip.startDate), new Date(trip.endDate)).replace(/\s*[–—]\s*/g, " - ");
  const totals = new Map<ExpenseCategory, bigint>();
  let total = BigInt(0);
  for (const row of rows) {
    const amount = BigInt(row.amountMinor);
    total += amount;
    totals.set(row.category, (totals.get(row.category) ?? BigInt(0)) + amount);
  }
  const money = (amount: string | bigint) => minorAmount(String(amount), trip.currency);

  const doc = new PDFDocument({
    size: "A4", margin: 0, bufferPages: true,
    info: { Title: title, Author: "Tripnest", CreationDate: now },
  });
  const result = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", chunk => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    try {
      const userText = reportText(doc);
      const originals: { field: string; text: string; codePoints: string[] }[] = [];
      function prepare(value: string, field: string) {
        const { text, missing } = userText.prepare(value);
        if (missing.length) originals.push({ field, text: value, codePoints: missing });
        return text;
      }
      const tripName = prepare(trip.name, "Trip name");
      const entries = rows.map((row, index) => {
        const paymentNumber = index + 1;
        const previousCount = originals.length;
        const description = prepare(row.description, `Payment ${paymentNumber}: Description`);
        const payerDisplayName = group
          ? prepare(row.payerDisplayName ?? "Tripnest traveler", `Payment ${paymentNumber}: Paid by`)
          : undefined;
        return {
          ...row, description, payerDisplayName,
          attachmentLabel: originals.length > previousCount ? `Payment ${paymentNumber}` : undefined,
        };
      });
      if (originals.length) {
        doc.file(Buffer.from(JSON.stringify(originals, null, 2), "utf8"), {
          name: "ledger-text.json", type: "application/json", description: "Original ledger text and code points",
        });
      }
      const width = doc.page.width - margin * 2;
      const bottom = doc.page.height - 66;
      let y = margin;

      function text(value: string, x: number, top: number, cellWidth: number, size: number,
        { heavy = false, color = ink, align }: { heavy?: boolean; color?: string; align?: "right" } = {},
      ) {
        doc.font(heavy ? "Bold" : "Body").fontSize(size).fillColor(color)
          .text(printText(value), x, top, { width: cellWidth, align });
      }

      function height(value: string, cellWidth: number, size: number, heavy = false) {
        return doc.font(heavy ? "Bold" : "Body").fontSize(size)
          .heightOfString(printText(value), { width: cellWidth });
      }

      function line(top: number) {
        doc.strokeColor(border).lineWidth(0.6).moveTo(margin, top).lineTo(margin + width, top).stroke();
      }

      function cellSize(column: Column, value: string, header: boolean) {
        if (header) return 9;
        if (column.align !== "right") return 10;
        const naturalWidth = doc.font("Bold").fontSize(10).widthOfString(printText(value));
        return Math.max(7, Math.min(10, 10 * (column.width - padding * 2 - 1) / naturalWidth));
      }

      function tableRowHeight(columns: Column[], values: string[], header = false, attachmentLabel?: string) {
        return Math.max(...columns.map((column, index) => {
          const value = values[index];
          const cellWidth = column.width - padding * 2;
          const size = cellSize(column, value, header);
          const contentHeight = column.userText && !header ? userText.height(value, cellWidth, size)
            : height(value, cellWidth, size, header || column.align === "right");
          return index === 0 && attachmentLabel
            ? contentHeight + 3 + height(attachmentLabel, cellWidth, 8, true)
            : contentHeight;
        })) + 16;
      }

      function tableRow(columns: Column[], values: string[], header = false, attachmentLabel?: string) {
        const rowHeight = tableRowHeight(columns, values, header, attachmentLabel);
        if (header) doc.rect(margin, y, width, rowHeight).fill(tint);
        let x = margin;
        for (const [index, column] of columns.entries()) {
          const value = values[index];
          const cellWidth = column.width - padding * 2;
          const size = cellSize(column, value, header);
          if (column.userText && !header) userText.draw(value, x + padding, y + 8, cellWidth, size, ink);
          else text(value, x + padding, y + 8, cellWidth, size, {
            heavy: header || column.align === "right", color: header ? muted : ink, align: column.align,
          });
          if (index === 0 && attachmentLabel) {
            text(attachmentLabel, x + padding, y + 11 + height(value, cellWidth, size), cellWidth, 8, {
              heavy: true, color: muted,
            });
          }
          x += column.width;
        }
        y += rowHeight;
        line(y);
      }

      text("Tripnest", margin, y, width, 17, { heavy: true, color: plum });
      y += 34;
      text(title, margin, y, width, 25, { heavy: true });
      y += 40;
      text(group ? "Shared payments recorded for this trip." : "Only you can download this personal report.",
        margin, y, width, 10, { color: muted });
      y += 28;
      if (originals.length) {
        const note = "Some text is shown as Unicode codes or marked as attached. Open ledger-text.json in the PDF attachments for the originals.";
        text(note, margin, y, width, 9, { color: muted });
        y += height(note, width, 9) + 12;
      }
      line(y);
      y += 12;

      const metadata = [["Trip", tripName], ["Travel dates", travelDates], ["Currency", trip.currency], ["Report date", reportDate]];
      const metadataWidth = (width - 24) / 2;
      for (let index = 0; index < metadata.length; index += 2) {
        let valueHeight = 0;
        for (const [offset, [name, value]] of metadata.slice(index, index + 2).entries()) {
          const x = margin + offset * (metadataWidth + 24);
          text(name, x, y, metadataWidth, 9, { color: muted, heavy: true });
          if (name === "Trip") {
            userText.draw(value, x, y + 15, metadataWidth, 11, ink);
            valueHeight = Math.max(valueHeight, userText.height(value, metadataWidth, 11));
          } else {
            text(value, x, y + 15, metadataWidth, 11);
            valueHeight = Math.max(valueHeight, height(value, metadataWidth, 11));
          }
        }
        y += 25 + valueHeight;
      }

      const totalLabel = `Total ${label.toLowerCase()} spending`;
      const formattedTotal = money(total);
      const totalHeight = height(formattedTotal, width - 30, 24, true);
      doc.roundedRect(margin, y, width, totalHeight + 55, 7).fill(tint);
      text(totalLabel, margin + 15, y + 10, width - 30, 10, { heavy: true, color: muted });
      text(formattedTotal, margin + 15, y + 25, width - 30, 24, { heavy: true, color: plum });
      text(`${rows.length} ${rows.length === 1 ? "payment" : "payments"}`, margin + 15,
        y + 29 + totalHeight, width - 30, 9, { color: muted });
      y += totalHeight + 75;

      text("Category subtotals", margin, y, width, 13, { heavy: true });
      y += 22;
      if (totals.size) {
        const categories: Column[] = [
          { label: "Category", width: width - 230 }, { label: "Share", width: 70, align: "right" },
          { label: "Subtotal", width: 160, align: "right" },
        ];
        tableRow(categories, categories.map(column => column.label), true);
        for (const [category, amount] of [...totals].sort((a, b) => a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1] > b[1] ? -1 : 1)) {
          const tenths = total > BigInt(0) ? Number((amount * BigInt(1000) + total / BigInt(2)) / total) : 0;
          tableRow(categories, [expenseCategories[category], `${(tenths / 10).toFixed(1)}%`, money(amount)]);
        }
      } else {
        text("No payments recorded.", margin, y, width, 10, { color: muted });
        y += 14;
      }
      y += 23;

      const columns: Column[] = [
        { label: "Payment date", width: 90 },
        { label: "Category", width: 100 },
        ...(group ? [{ label: "Paid by", width: 78, userText: true }] : []),
        { label: "Amount", width: 128, align: "right" },
      ];
      columns.splice(1, 0, { label: "Description", userText: true, width: width - columns.reduce((used, column) => used + column.width, 0) });
      function itemizedHeader() {
        text("Itemized transactions", margin, y, width, 13, { heavy: true });
        text(`Amounts in ${trip.currency}`, margin, y + 3, width, 9, { color: muted, align: "right" });
        y += 22;
        if (rows.length) tableRow(columns, columns.map(column => column.label), true);
      }

      function nextPage() {
        doc.addPage();
        y = margin;
        text("Tripnest", margin, y, width, 12, { heavy: true, color: plum });
        text(title, margin, y + 2, width, 10, { color: muted, align: "right" });
        y += 24;
        line(y);
        y += 16;
        itemizedHeader();
      }

      if (y + 80 > bottom) nextPage();
      else itemizedHeader();
      const finalHeight = height(formattedTotal, width / 2, 12, true) + 20;
      for (const [index, row] of entries.entries()) {
        const values = [
          dates.format(new Date(row.paymentDate)), row.description, expenseCategories[row.category],
          ...(group ? [row.payerDisplayName ?? "Tripnest traveler"] : []), money(row.amountMinor),
        ];
        const minimumSpace = tableRowHeight(columns, values, false, row.attachmentLabel) + (index === rows.length - 1 ? finalHeight : 0);
        if (y + minimumSpace > bottom) nextPage();
        tableRow(columns, values, false, row.attachmentLabel);
      }
      if (!rows.length) {
        text("There are no transactions in this ledger.", margin, y, width, 10, { color: muted });
        y += 20;
      }

      if (y + finalHeight > bottom) nextPage();
      doc.rect(margin, y, width, finalHeight).fill(tint);
      text(totalLabel, margin + padding, y + 10, width / 2, 11, { heavy: true });
      text(formattedTotal, margin + width / 2 - padding, y + 9, width / 2, 12, { heavy: true, color: plum, align: "right" });

      const pages = doc.bufferedPageRange();
      for (let index = 0; index < pages.count; index++) {
        doc.switchToPage(pages.start + index);
        const top = doc.page.height - 49;
        line(top);
        text("Tripnest", margin, top + 10, width, 9, { heavy: true, color: plum });
        text(`Page ${index + 1} of ${pages.count}`, margin, top + 10, width, 9, { color: muted, align: "right" });
      }
      doc.end();
    } catch (error) {
      doc.destroy();
      reject(error);
    }
  });
  return result;
}
