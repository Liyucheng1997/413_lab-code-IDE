// 文本编码：识别、解码、编码。核心原则是“打开再保存，没改过的字节不能变”：
// 不是合法 UTF-8 的内容绝不按 UTF-8 解码（否则乱码会在保存时写回磁盘，原文就没了）。
const { isUtf8 } = require('buffer');
const iconv = require('iconv-lite');

// id → iconv 编码名。latin1 每个字节对应一个字符，任何内容都能无损往返，作最后的兜底
const ENCODINGS = {
  utf8: 'utf8',
  utf8bom: 'utf8',
  utf16le: 'utf-16le',
  utf16be: 'utf-16be',
  gb18030: 'gb18030',
  big5: 'big5',
  shiftjis: 'shiftjis',
  euckr: 'euc-kr',
  latin1: 'iso-8859-1',
};
const BOMS = [
  ['utf8bom', Buffer.from([0xef, 0xbb, 0xbf])],
  ['utf16le', Buffer.from([0xff, 0xfe])],
  ['utf16be', Buffer.from([0xfe, 0xff])],
];

function bomOf(buf) {
  for (const [id, bom] of BOMS) if (buf.length >= bom.length && buf.subarray(0, bom.length).equals(bom)) return { id, bom };
  return null;
}

function looksBinary(buf) {
  if (bomOf(buf)) return false; // UTF-16 里本来就有大量 0 字节
  return buf.subarray(0, 8000).includes(0);
}

function decodeAs(buf, encoding) {
  const name = ENCODINGS[encoding];
  if (!name) throw new Error('不支持的编码：' + encoding);
  const b = bomOf(buf);
  const body = b && b.id === encoding ? buf.subarray(b.bom.length) : buf;
  return iconv.decode(body, name, { stripBOM: false });
}

function encode(text, encoding = 'utf8') {
  const name = ENCODINGS[encoding];
  if (!name) throw new Error('不支持的编码：' + encoding);
  const body = iconv.encode(text, name, { addBOM: false });
  const b = BOMS.find(([id]) => id === encoding);
  return b ? Buffer.concat([b[1], body]) : body;
}

// 自动识别：BOM → 合法 UTF-8 → 后备编码（默认 GB18030，兼容 GBK/GB2312）→ latin1
function decode(buf, fallback = 'gb18030') {
  const b = bomOf(buf);
  if (b) return { text: decodeAs(buf, b.id), encoding: b.id };
  if (isUtf8(buf)) return { text: buf.toString('utf8'), encoding: 'utf8' };
  if (ENCODINGS[fallback] && !fallback.startsWith('utf')) {
    const text = decodeAs(buf, fallback);
    if (encode(text, fallback).equals(buf)) return { text, encoding: fallback };
  }
  return { text: decodeAs(buf, 'latin1'), encoding: 'latin1' };
}

// 文本里有目标编码表示不了的字符时会被写成“?”，保存前用它检查
function canEncode(text, encoding) {
  if (encoding.startsWith('utf')) return true;
  return decodeAs(encode(text, encoding), encoding) === text;
}

module.exports = { ENCODINGS, looksBinary, decode, decodeAs, encode, canEncode };
