import { tagTintHex, validTags } from './tags.js';

// Excel workbooks are ZIP archives of Open XML parts. Storing the parts
// uncompressed keeps export self-contained and available offline.
const encoder = new TextEncoder();
const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const mainNamespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRelationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships';

const sheets = [
  { status: 'active', name: 'Актуальные' },
  { status: 'open', name: 'Открытые' },
  { status: 'waiting', name: 'В ожидании' },
  { status: 'done', name: 'Выполненные' },
];

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return crc >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(parts) {
  const files = [];
  const directory = [];
  let fileLength = 0;
  let directoryLength = 0;

  for (const [path, xml] of parts) {
    const name = encoder.encode(path);
    const body = encoder.encode(xmlHeader + xml);
    const crc = crc32(body);
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(12, 0x0021, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, body.length, true);
    localView.setUint32(22, body.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);
    files.push(local, body);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(14, 0x0021, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, body.length, true);
    centralView.setUint32(24, body.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, fileLength, true);
    central.set(name, 46);
    directory.push(central);

    fileLength += local.length + body.length;
    directoryLength += central.length;
  }

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, directory.length, true);
  endView.setUint16(10, directory.length, true);
  endView.setUint32(12, directoryLength, true);
  endView.setUint32(16, fileLength, true);

  const archive = new Uint8Array(fileLength + directoryLength + end.length);
  let offset = 0;
  for (const entry of [...files, ...directory, end]) {
    archive.set(entry, offset);
    offset += entry.length;
  }
  return archive;
}

function xmlText(value) {
  return String(value)
    .replace(/_x(?=[\da-f]{4}_)/gi, '_x005F_x')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '�')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\r', '&#13;');
}

function textCell(address, value, style = 0) {
  return `<c r="${address}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
}

function dateCell(address, timestamp) {
  const date = new Date(timestamp || NaN);
  if (Number.isNaN(date.getTime())) return `<c r="${address}"/>`;
  // Preserve the local wall-clock time as a numeric Excel date.
  const localTime = date.getTime() - date.getTimezoneOffset() * 60000;
  const serial = localTime / 86400000 + 25569;
  return `<c r="${address}" s="2"><v>${serial}</v></c>`;
}

function worksheet(tasks, completed, tagStyles) {
  const headings = ['Задача', 'Заметка', 'Добавлена', 'В актуальных с'];
  if (completed) headings.push('Выполнена');
  headings.push('Теги');
  const tagColumn = completed ? 'F' : 'E';
  const tagIndex = headings.length;
  const head = headings.map((heading, index) => textCell(`${'ABCDEF'[index]}1`, heading, 1)).join('');
  const rows = tasks.map((task, index) => {
    const row = index + 2;
    const tags = validTags(task.tags);
    const tagsCell = textCell(`${tagColumn}${row}`, tags.map(tag => tag.name).join(', '), tagStyles.get(tags.at(-1)?.hue) ?? 0);
    return `<row r="${row}">${textCell(`A${row}`, task.title)}${textCell(`B${row}`, task.note ?? '')}${dateCell(`C${row}`, task.createdAt)}${dateCell(`D${row}`, task.activatedAt)}${completed ? dateCell(`E${row}`, task.completedAt) : ''}${tagsCell}</row>`;
  });
  const range = `A1:${tagColumn}${tasks.length + 1}`;
  return `<worksheet xmlns="${mainNamespace}"><dimension ref="${range}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="16"/><cols><col min="1" max="1" width="47" customWidth="1"/><col min="2" max="2" width="42" customWidth="1"/><col min="3" max="${tagIndex - 1}" width="22" customWidth="1"/><col min="${tagIndex}" max="${tagIndex}" width="30" customWidth="1"/></cols><sheetData><row r="1">${head}</row>${rows.join('')}</sheetData><autoFilter ref="${range}"/></worksheet>`;
}

function workbookStyles(tagStyles) {
  const tagFills = Array.from(tagStyles.keys(), hue => `<fill><patternFill patternType="solid"><fgColor rgb="FF${tagTintHex(hue)}"/><bgColor indexed="64"/></patternFill></fill>`).join('');
  const tagCells = Array.from(tagStyles.values(), fill => `<xf numFmtId="0" fontId="0" fillId="${fill}" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>`).join('');
  const styleCount = 3 + tagStyles.size;
  return `<styleSheet xmlns="${mainNamespace}">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="dd.mm.yyyy hh:mm"/></numFmts>
  <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
  <fills count="${styleCount}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF5D3DC6"/><bgColor indexed="64"/></patternFill></fill>${tagFills}</fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${styleCount}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>${tagCells}</cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

export function createWorkbook(tasks) {
  const tagStyles = new Map();
  for (const task of tasks) {
    const hue = validTags(task.tags).at(-1)?.hue;
    if (hue !== undefined && !tagStyles.has(hue)) tagStyles.set(hue, tagStyles.size + 3);
  }
  const contentBase = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const overrides = sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="${contentBase}.worksheet+xml"/>`).join('');
  const declarations = sheets.map((sheet, index) => `<sheet name="${sheet.name}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('');
  const links = sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${officeRelationships}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('');

  return zip([
    ['[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${contentBase}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${contentBase}.styles+xml"/>${overrides}</Types>`],
    ['_rels/.rels', `<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${officeRelationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<workbook xmlns="${mainNamespace}" xmlns:r="${officeRelationships}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${declarations}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="${packageRelationships}">${links}<Relationship Id="rId${sheets.length + 1}" Type="${officeRelationships}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', workbookStyles(tagStyles)],
    ...sheets.map((sheet, index) => [
      `xl/worksheets/sheet${index + 1}.xml`,
      worksheet(tasks.filter(task => task.status === sheet.status), sheet.status === 'done', tagStyles),
    ]),
  ]);
}
