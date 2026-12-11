/**
 * Zero-dependency OOXML (.xlsx) Workbook Builder
 * Generates standards-compliant multi-sheet Excel files using Node's built-in zlib.
 */
const zlib = require('zlib');

// ==========================================
// CRC32 & Minimal ZIP Archive Writer
// ==========================================
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  return { dosDate, dosTime };
}

function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const { dosDate, dosTime } = dosDateTime();

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const compressed = zlib.deflateRawSync(dataBuf, { level: 6 });
    const checksum = crc32(dataBuf);

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034B50, 0);   // signature
    localHeader.writeUInt16LE(20, 4);           // version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6);       // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8);            // compression: DEFLATE
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);           // extra length

    localParts.push(localHeader, nameBuf, compressed);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014B50, 0); // signature
    centralHeader.writeUInt16LE(20, 4);         // version made by
    centralHeader.writeUInt16LE(20, 6);         // version needed
    centralHeader.writeUInt16LE(0x0800, 8);     // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10);         // DEFLATE
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);         // extra length
    centralHeader.writeUInt16LE(0, 32);         // comment length
    centralHeader.writeUInt16LE(0, 34);         // disk number
    centralHeader.writeUInt16LE(0, 36);         // internal attrs
    centralHeader.writeUInt32LE(0, 38);         // external attrs
    centralHeader.writeUInt32LE(offset, 42);    // local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054B50, 0);            // EOCD signature
  eocd.writeUInt16LE(0, 4);                     // disk number
  eocd.writeUInt16LE(0, 6);                     // start disk
  eocd.writeUInt16LE(entries.length, 8);        // entries on disk
  eocd.writeUInt16LE(entries.length, 10);       // total entries
  eocd.writeUInt32LE(centralDir.length, 12);    // central dir size
  eocd.writeUInt32LE(offset, 16);               // central dir offset
  eocd.writeUInt16LE(0, 20);                    // comment length

  return Buffer.concat([...localParts, centralDir, eocd]);
}

// ==========================================
// XML & Excel Helpers
// ==========================================
function escapeXml(value) {
  return String(value == null ? '' : value)
    // Strip illegal XML 1.0 control characters
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeXmlFormula(value) {
  return String(value == null ? '' : value)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function colLetter(index) {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function sanitizeSheetName(raw, usedLowerSet, fallbackPrefix = 'Sayfa') {
  let base = String(raw || '')
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/[:\\/?*\[\]]/g, '-')
    .replace(/^'+|'+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!base) base = fallbackPrefix;
  if (base.length > 31) base = base.slice(0, 31).trim();

  let candidate = base;
  let counter = 2;
  while (usedLowerSet.has(candidate.toLocaleLowerCase('tr-TR'))) {
    const suffix = ` (${counter})`;
    candidate = base.slice(0, Math.max(1, 31 - suffix.length)).trim() + suffix;
    counter++;
  }
  usedLowerSet.add(candidate.toLocaleLowerCase('tr-TR'));
  return candidate;
}

function buildStylesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="7">
    <font><sz val="10.5"/><color rgb="FF1E293B"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FF1E293B"/><name val="Calibri"/></font>
    <font><sz val="9.5"/><color rgb="FF64748B"/><name val="Calibri"/></font>
    <font><b/><sz val="10.5"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><sz val="10.5"/><color rgb="FF065F46"/><name val="Calibri"/></font>
    <font><i/><sz val="10"/><color rgb="FF475569"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF312E81"/><name val="Calibri"/></font>
  </fonts>
  <fills count="8">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEEF2FF"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF4F46E5"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFD97706"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF4338CA"/></left>
      <right style="thin"><color rgb="FF4338CA"/></right>
      <top style="thin"><color rgb="FF4338CA"/></top>
      <bottom style="medium"><color rgb="FF312E81"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="14">
    <xf numFmtId="0" fontId="0" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="6" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="6" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;
}

function sheetFormulaPrefix(safeName) {
  return `'${String(safeName || '').replace(/'/g, "''")}'!`;
}

function buildStrRefXml(formula, values) {
  const pts = (values || [])
    .map((v, i) => `<c:pt idx="${i}"><c:v>${escapeXml(v == null ? '' : v)}</c:v></c:pt>`)
    .join('');
  return `<c:strRef><c:f>${escapeXmlFormula(formula)}</c:f><c:strCache><c:ptCount val="${values.length}"/>${pts}</c:strCache></c:strRef>`;
}

function buildNumRefXml(formula, values) {
  const pts = (values || [])
    .map((v, i) => `<c:pt idx="${i}"><c:v>${Number.isFinite(Number(v)) ? Number(v) : 0}</c:v></c:pt>`)
    .join('');
  return `<c:numRef><c:f>${escapeXmlFormula(formula)}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${values.length}"/>${pts}</c:numCache></c:numRef>`;
}

function buildChartXml(chart, safeSheetName, baseAxisId) {
  const prefix = sheetFormulaPrefix(safeSheetName);
  const catAxId = baseAxisId;
  const valAxId = baseAxisId + 1;
  const catFormula = `${prefix}${chart.categoriesRange}`;
  const catValues = chart.categories || [];

  const titleXml = chart.title
    ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1150" b="1"><a:solidFill><a:srgbClr val="1E293B"/></a:solidFill></a:defRPr></a:pPr><a:r><a:rPr lang="en-US" sz="1150" b="1"><a:solidFill><a:srgbClr val="1E293B"/></a:solidFill></a:rPr><a:t>${escapeXml(chart.title)}</a:t></a:r></a:p></c:rich></c:tx><c:layout/><c:overlay val="0"/></c:title>`
    : '';

  let plotInnerXml = '';

  if (chart.type === 'doughnut' || chart.type === 'pie') {
    const s = (chart.series && chart.series[0]) || { name: '', range: '', values: [], colors: [] };
    const defaultColors = ['10B981', 'F59E0B', '6366F1', 'EF4444', '06B6D4', '8B5CF6'];
    const palette = Array.isArray(s.colors) && s.colors.length ? s.colors : defaultColors;
    const dPtsXml = catValues
      .map((_, i) => `<c:dPt><c:idx val="${i}"/><c:spPr><a:solidFill><a:srgbClr val="${palette[i % palette.length]}"/></a:solidFill></c:spPr></c:dPt>`)
      .join('');
    const txXml = s.nameRange
      ? `<c:tx>${buildStrRefXml(`${prefix}${s.nameRange}`, [s.name || ''])}</c:tx>`
      : `<c:tx><c:v>${escapeXml(s.name || '')}</c:v></c:tx>`;
    const tag = chart.type === 'doughnut' ? 'doughnutChart' : 'pieChart';
    const holeXml = chart.type === 'doughnut' ? '<c:holeSize val="52"/>' : '';

    plotInnerXml = `
      <c:${tag}>
        <c:varyColors val="1"/>
        <c:ser>
          <c:idx val="0"/>
          <c:order val="0"/>
          ${txXml}
          ${dPtsXml}
          <c:dLbls>
            <c:showLegendKey val="0"/>
            <c:showVal val="1"/>
            <c:showCatName val="1"/>
            <c:showSerName val="0"/>
            <c:showPercent val="1"/>
            <c:showBubbleSize val="0"/>
          </c:dLbls>
          <c:cat>${buildStrRefXml(catFormula, catValues)}</c:cat>
          <c:val>${buildNumRefXml(`${prefix}${s.range}`, s.values || [])}</c:val>
        </c:ser>
        <c:firstSliceAng val="0"/>
        ${holeXml}
      </c:${tag}>
    `;
  } else {
    const isHorizontal = chart.type === 'bar';
    const grouping = chart.stacked ? 'stacked' : 'clustered';
    const overlapXml = chart.stacked ? '<c:overlap val="100"/>' : '';
    const defaultPalette = ['6366F1', '10B981', 'F59E0B', '06B6D4', 'EF4444'];

    const seriesXml = (chart.series || []).map((s, sIdx) => {
      const clr = s.color || defaultPalette[sIdx % defaultPalette.length];
      const txXml = s.nameRange
        ? `<c:tx>${buildStrRefXml(`${prefix}${s.nameRange}`, [s.name || ''])}</c:tx>`
        : `<c:tx><c:v>${escapeXml(s.name || '')}</c:v></c:tx>`;
      const dLblsXml = chart.showValues
        ? `<c:dLbls><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`
        : '';
      return `
        <c:ser>
          <c:idx val="${sIdx}"/>
          <c:order val="${sIdx}"/>
          ${txXml}
          <c:spPr><a:solidFill><a:srgbClr val="${clr}"/></a:solidFill></c:spPr>
          <c:invertIfNegative val="0"/>
          ${dLblsXml}
          <c:cat>${buildStrRefXml(catFormula, catValues)}</c:cat>
          <c:val>${buildNumRefXml(`${prefix}${s.range}`, s.values || [])}</c:val>
        </c:ser>
      `;
    }).join('');

    const catAxPos = isHorizontal ? 'l' : 'b';
    const valAxPos = isHorizontal ? 'b' : 'l';

    plotInnerXml = `
      <c:barChart>
        <c:barDir val="${isHorizontal ? 'bar' : 'col'}"/>
        <c:grouping val="${grouping}"/>
        <c:varyColors val="0"/>
        ${seriesXml}
        <c:gapWidth val="110"/>
        ${overlapXml}
        <c:axId val="${catAxId}"/>
        <c:axId val="${valAxId}"/>
      </c:barChart>
      <c:catAx>
        <c:axId val="${catAxId}"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="${catAxPos}"/>
        <c:numFmt formatCode="General" sourceLinked="1"/>
        <c:majorTickMark val="none"/>
        <c:minorTickMark val="none"/>
        <c:tickLblPos val="nextTo"/>
        <c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="850"><a:solidFill><a:srgbClr val="475569"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>
        <c:crossAx val="${valAxId}"/>
        <c:crosses val="autoZero"/>
        <c:auto val="1"/>
        <c:lblAlgn val="ctr"/>
        <c:lblOffset val="100"/>
      </c:catAx>
      <c:valAx>
        <c:axId val="${valAxId}"/>
        <c:scaling><c:orientation val="minMax"/><c:min val="0"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="${valAxPos}"/>
        <c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>
        <c:numFmt formatCode="0" sourceLinked="0"/>
        <c:majorTickMark val="none"/>
        <c:minorTickMark val="none"/>
        <c:tickLblPos val="nextTo"/>
        <c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="850"><a:solidFill><a:srgbClr val="475569"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>
        <c:crossAx val="${catAxId}"/>
        <c:crosses val="autoZero"/>
        <c:crossBetween val="between"/>
      </c:valAx>
    `;
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <c:date1904 val="0"/>
  <c:lang val="en-US"/>
  <c:roundedCorners val="1"/>
  <c:chart>
    ${titleXml}
    <c:autoTitleDeleted val="0"/>
    <c:plotArea>
      <c:layout/>
      ${plotInnerXml}
      <c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></c:spPr>
    </c:plotArea>
    <c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>
    <c:plotVisOnly val="1"/>
    <c:dispBlanksAs val="gap"/>
  </c:chart>
  <c:spPr>
    <a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>
    <a:ln w="9525"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln>
  </c:spPr>
</c:chartSpace>`;
}

function buildDrawingXml(chartEntries) {
  const anchorsXml = chartEntries.map((item, idx) => {
    const ch = item.chart;
    return `
  <xdr:twoCellAnchor editAs="oneCell">
    <xdr:from>
      <xdr:col>${ch.fromCol}</xdr:col><xdr:colOff>0</xdr:colOff>
      <xdr:row>${ch.fromRow}</xdr:row><xdr:rowOff>0</xdr:rowOff>
    </xdr:from>
    <xdr:to>
      <xdr:col>${ch.toCol}</xdr:col><xdr:colOff>0</xdr:colOff>
      <xdr:row>${ch.toRow}</xdr:row><xdr:rowOff>0</xdr:rowOff>
    </xdr:to>
    <xdr:graphicFrame macro="">
      <xdr:nvGraphicFramePr>
        <xdr:cNvPr id="${idx + 2}" name="${escapeXml(ch.title || `Chart ${idx + 1}`)}"/>
        <xdr:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></xdr:cNvGraphicFramePr>
      </xdr:nvGraphicFramePr>
      <xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
      <a:graphic>
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">
          <c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId${idx + 1}"/>
        </a:graphicData>
      </a:graphic>
    </xdr:graphicFrame>
    <xdr:clientData/>
  </xdr:twoCellAnchor>`;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anchorsXml}
</xdr:wsDr>`;
}

/**
 * Builds an .xlsx Buffer from an array of sheet descriptors.
 * @param {Array<{name: string, columns?: Array<{width: number}>, rows: Array<{height?: number, cells: Array<{v: any, t?: 's'|'n', s?: number}>}>, merges?: string[], freezeRow?: number, autoFilter?: string}>} sheets
 * @returns {Buffer}
 */
function buildWorkbookXlsx(sheets) {
  const sharedStrings = [];
  const sharedMap = new Map();
  let totalStringRefs = 0;

  function addSharedString(text) {
    const str = String(text == null ? '' : text);
    totalStringRefs++;
    if (sharedMap.has(str)) return sharedMap.get(str);
    const idx = sharedStrings.length;
    sharedStrings.push(str);
    sharedMap.set(str, idx);
    return idx;
  }

  const usedNames = new Set();
  const normalizedSheets = sheets.map((sheet, idx) => ({
    ...sheet,
    safeName: sanitizeSheetName(sheet.name, usedNames, `Sekme ${idx + 1}`)
  }));

  const zipEntries = [];
  const drawingOverrides = [];
  const chartOverrides = [];
  let drawingSeq = 0;
  let chartSeq = 0;

  // 1) Worksheets (+ optional Drawings & Charts)
  normalizedSheets.forEach((sheet, sheetIdx) => {
    const freezeXml = sheet.freezeRow && sheet.freezeRow > 0
      ? `<pane ySplit="${sheet.freezeRow}" topLeftCell="A${sheet.freezeRow + 1}" activePane="bottomLeft" state="frozen"/>`
      : '';

    const colsXml = Array.isArray(sheet.columns) && sheet.columns.length > 0
      ? `<cols>${sheet.columns.map((col, i) => `<col min="${i + 1}" max="${i + 1}" width="${col.width || 16}" customWidth="1"/>`).join('')}</cols>`
      : '';

    const rowsXml = (sheet.rows || []).map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const htAttr = row.height ? ` ht="${row.height}" customHeight="1"` : '';
      const cellsXml = (row.cells || []).map((cell, cIdx) => {
        if (!cell) return '';
        const ref = `${colLetter(cIdx)}${rowNum}`;
        const styleAttr = cell.s !== undefined ? ` s="${cell.s}"` : '';
        if (cell.v === null || cell.v === undefined || cell.v === '') {
          return `<c r="${ref}"${styleAttr}/>`;
        }
        if (cell.t === 'n' && Number.isFinite(Number(cell.v))) {
          return `<c r="${ref}"${styleAttr}><v>${Number(cell.v)}</v></c>`;
        }
        const sIdx = addSharedString(cell.v);
        return `<c r="${ref}"${styleAttr} t="s"><v>${sIdx}</v></c>`;
      }).join('');
      return `<row r="${rowNum}"${htAttr}>${cellsXml}</row>`;
    }).join('');

    const autoFilterXml = sheet.autoFilter
      ? `<autoFilter ref="${escapeXml(sheet.autoFilter)}"/>`
      : '';

    const mergesXml = Array.isArray(sheet.merges) && sheet.merges.length > 0
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map(m => `<mergeCell ref="${escapeXml(m)}"/>`).join('')}</mergeCells>`
      : '';

    let drawingXmlTag = '';
    if (Array.isArray(sheet.charts) && sheet.charts.length > 0) {
      drawingSeq++;
      const drawingFile = `xl/drawings/drawing${drawingSeq}.xml`;
      const chartEntries = sheet.charts.map(chart => {
        chartSeq++;
        const chartFile = `xl/charts/chart${chartSeq}.xml`;
        const chartXml = buildChartXml(chart, sheet.safeName, 1000 + chartSeq * 10);
        zipEntries.push({ name: chartFile, data: chartXml });
        chartOverrides.push(`<Override PartName="/${chartFile}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
        return { chart, chartFile, chartNum: chartSeq };
      });

      const drawingXml = buildDrawingXml(chartEntries);
      zipEntries.push({ name: drawingFile, data: drawingXml });
      drawingOverrides.push(`<Override PartName="/${drawingFile}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);

      const drawingRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${chartEntries.map((e, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${e.chartNum}.xml"/>`).join('')}
</Relationships>`;
      zipEntries.push({ name: `xl/drawings/_rels/drawing${drawingSeq}.xml.rels`, data: drawingRelsXml });

      const sheetRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${drawingSeq}.xml"/>
</Relationships>`;
      zipEntries.push({ name: `xl/worksheets/_rels/sheet${sheetIdx + 1}.xml.rels`, data: sheetRelsXml });

      drawingXmlTag = `<drawing r:id="rId1"/>`;
    }

    const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetViews><sheetView workbookViewId="0">${freezeXml}</sheetView></sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
  ${autoFilterXml}
  ${mergesXml}
  ${drawingXmlTag}
</worksheet>`;

    zipEntries.push({ name: `xl/worksheets/sheet${sheetIdx + 1}.xml`, data: sheetXml });
  });

  // 2) Shared Strings
  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${totalStringRefs}" uniqueCount="${sharedStrings.length}">
  ${sharedStrings.map(s => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join('')}
</sst>`;

  // 3) Workbook & Relationships
  const sheetsListXml = normalizedSheets
    .map((s, idx) => `<sheet name="${escapeXml(s.safeName)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
    .join('');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetsListXml}</sheets>
</workbook>`;

  const sheetRelsXml = normalizedSheets
    .map((_, idx) => `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`)
    .join('');

  const stylesRelId = `rId${normalizedSheets.length + 1}`;
  const stringsRelId = `rId${normalizedSheets.length + 2}`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetRelsXml}
  <Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="${stringsRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const sheetOverridesXml = normalizedSheets
    .map((_, idx) => `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join('');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
  ${sheetOverridesXml}
  ${drawingOverrides.join('\n  ')}
  ${chartOverrides.join('\n  ')}
</Types>`;

  return createZipBuffer([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
    { name: 'xl/styles.xml', data: buildStylesXml() },
    { name: 'xl/sharedStrings.xml', data: sharedStringsXml },
    ...zipEntries
  ]);
}

module.exports = { buildWorkbookXlsx, sanitizeSheetName };
