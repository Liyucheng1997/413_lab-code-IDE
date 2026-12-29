// 支持的文件编码（与主进程 lib/text-codec.js 一致）
export const ENCODINGS = [
  ['utf8', 'UTF-8'],
  ['utf8bom', 'UTF-8 with BOM'],
  ['gb18030', 'GB18030 (GBK)'],
  ['big5', 'Big5（繁体）'],
  ['utf16le', 'UTF-16 LE'],
  ['utf16be', 'UTF-16 BE'],
  ['shiftjis', 'Shift JIS（日文）'],
  ['euckr', 'EUC-KR（韩文）'],
  ['latin1', 'ISO 8859-1'],
];

export const encodingLabel = (id) => (ENCODINGS.find(([k]) => k === id) || [id, id])[1];
