import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import bidiFactory from "bidi-js";
import { create, type Font } from "fontkit";
import type PDFDocument from "pdfkit";

const bidi = bidiFactory();
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const words = new Intl.Segmenter(undefined, { granularity: "word" });
const bodyFile = join(process.cwd(), "node_modules/@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf");
const boldFile = join(process.cwd(), "node_modules/@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf");
const arabicFile = join(process.cwd(), "node_modules/@expo-google-fonts/noto-sans-arabic/400Regular/NotoSansArabic_400Regular.ttf");
const hebrewFile = join(process.cwd(), "node_modules/@expo-google-fonts/noto-sans-hebrew/400Regular/NotoSansHebrew_400Regular.ttf");
const japaneseFile = join(process.cwd(), "node_modules/@expo-google-fonts/noto-sans-jp/400Regular/NotoSansJP_400Regular.ttf");
const bengaliFile = join(process.cwd(), "node_modules/@expo-google-fonts/noto-sans-bengali/400Regular/NotoSansBengali_400Regular.ttf");
const kannadaFile = join(process.cwd(), "node_modules/@expo-google-fonts/noto-sans-kannada/400Regular/NotoSansKannada_400Regular.ttf");
const tamilFile = join(process.cwd(), "node_modules/@expo-google-fonts/noto-sans-tamil/400Regular/NotoSansTamil_400Regular.ttf");
const teluguFile = join(process.cwd(), "node_modules/@expo-google-fonts/noto-sans-telugu/400Regular/NotoSansTelugu_400Regular.ttf");

type Face = { name: string; data: Buffer; font: Font };
type Cluster = { text: string; index: number; face: Face };
type Run = { text: string; face: Face; level: number; width: number };

let faces: Face[] | undefined;
let bold: Buffer | undefined;

function readFace(name: string, file: string): Face {
  const data = readFileSync(file);
  const font = create(data);
  if (!("hasGlyphForCodePoint" in font)) throw new Error(`Expected a single font face for ${name}.`);
  return { name, data, font };
}

export function printText(value: string) {
  return value.normalize("NFC").replace(/\s+/g, " ").trim();
}

export function reportText(doc: InstanceType<typeof PDFDocument>) {
  const fonts = faces ??= [
    readFace("Body", bodyFile),
    readFace("Arabic", arabicFile),
    readFace("Hebrew", hebrewFile),
    readFace("Japanese", japaneseFile),
    readFace("Bengali", bengaliFile),
    readFace("Kannada", kannadaFile),
    readFace("Tamil", tamilFile),
    readFace("Telugu", teluguFile),
  ];
  doc.registerFont("Bold", bold ??= readFileSync(boldFile));
  for (const face of fonts) doc.registerFont(face.name, face.data);

  function findFace(segment: string) {
    const glyphs = [...segment].filter(char => !/^\p{Default_Ignorable_Code_Point}$/u.test(char));
    return fonts.find(({ font }) => glyphs.every(char => font.hasGlyphForCodePoint(char.codePointAt(0)!)));
  }

  function prepare(value: string) {
    const missing: string[] = [];
    const text = Array.from(graphemes.segment(printText(value)), ({ segment }) => {
      if (findFace(segment)) return segment;
      const points = [...segment].map(char => `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`);
      missing.push(...points);
      return ` [${points.join(" ")}] `;
    }).join("");
    // Keep heavily affected fields within their table cells. The attachment
    // always carries the complete original and the full list of code points.
    return { text: missing.length > 4 ? "[See attached text]" : text, missing };
  }

  function layout(value: string, width: number, size: number) {
    const text = printText(value);
    if (!text) return [];
    const levels = bidi.getEmbeddingLevels(text);
    const mirrors = bidi.getMirroredCharactersMap(text, levels.levels);
    const clusters = Array.from(graphemes.segment(text), ({ segment, index }): Cluster => {
      const face = findFace(segment);
      if (!face) throw new Error("Text must be prepared before laying out an expense report.");
      return { text: segment, index, face };
    });
    const wordStarts = new Set(Array.from(words.segment(text), ({ index }) => index));

    function shape(start: number, end: number) {
      const line = clusters.slice(start, end);
      const logical: Run[] = [];
      const runByIndex = new Map<number, Run>();
      for (const cluster of line) {
        const level = levels.levels[cluster.index];
        let run = logical.at(-1);
        // Arabic-script digits have a left-to-right bidi level, but Fontkit
        // infers RTL from the script. Paint the digits in bidi order.
        const arabicNumber = cluster.face.name === "Arabic" && level % 2 === 0;
        if (!run || run.level !== level || run.face !== cluster.face || arabicNumber) {
          run = { text: "", face: cluster.face, level, width: 0 };
          logical.push(run);
        }
        // Fontkit mirrors paired punctuation within an Arabic glyph run.
        run.text += cluster.face.name === "Arabic" ? cluster.text : mirrors.get(cluster.index) ?? cluster.text;
        for (let offset = 0; offset < cluster.text.length; offset++) runByIndex.set(cluster.index + offset, run);
      }
      for (const run of logical) {
        run.width = doc.font(run.face.name).fontSize(size).widthOfString(run.text, { features: [] });
      }
      const last = line.at(-1)!;
      const visual = new Set<Run>();
      for (const index of bidi.getReorderedIndices(text, levels, line[0].index, last.index + last.text.length - 1)) {
        const run = runByIndex.get(index);
        if (run) visual.add(run);
      }
      return { runs: [...visual], width: logical.reduce((sum, run) => sum + run.width, 0) };
    }

    const lines = [];
    let start = 0;
    while (start < clusters.length) {
      if (clusters[start].text === " ") {
        start++;
        continue;
      }
      let end = start + 1;
      let best = shape(start, end);
      let wordBreak: { end: number; line: typeof best } | undefined;
      while (end < clusters.length) {
        const next = clusters[end];
        if (next.text === " " || (clusters[end - 1].text !== " " && wordStarts.has(next.index))) wordBreak = { end, line: best };
        const candidate = shape(start, end + 1);
        if (candidate.width > width) break;
        best = candidate;
        end++;
      }
      if (wordBreak && end < clusters.length) ({ end, line: best } = wordBreak);
      lines.push(best);
      start = end;
    }
    return lines;
  }

  return {
    prepare,
    height(value: string, width: number, size: number) {
      return layout(value, width, size).length * size * 1.45;
    },
    draw(value: string, x: number, top: number, width: number, size: number, color: string) {
      let baseline = top + size * 1.05;
      for (const line of layout(value, width, size)) {
        let cursor = x;
        for (const run of line.runs) {
          doc.font(run.face.name).fontSize(size).fillColor(color)
            .text(run.text, cursor, baseline, { lineBreak: false, baseline: "alphabetic", features: [] });
          cursor += run.width;
        }
        baseline += size * 1.45;
      }
    },
  };
}
