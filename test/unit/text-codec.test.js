const test = require('node:test');
const assert = require('node:assert');
const codec = require('../../src/main/lib/text-codec');

const GBK = Buffer.from('c4e3bac3a3accac0bde70d0a', 'hex'); // 你好，世界\r\n

test('GBK 文件能正确识别，原样保存后字节不变', () => {
  const r = codec.decode(GBK);
  assert.equal(r.text, '你好，世界\r\n');
  assert.equal(r.encoding, 'gb18030');
  assert.deepEqual(codec.encode(r.text, r.encoding), GBK);
});

test('UTF-8、BOM、UTF-16 都能往返', () => {
  for (const enc of ['utf8', 'utf8bom', 'utf16le', 'utf16be']) {
    const buf = codec.encode('你好 a😀\n', enc);
    const r = codec.decode(buf);
    assert.equal(r.encoding, enc);
    assert.equal(r.text, '你好 a😀\n');
    assert.deepEqual(codec.encode(r.text, r.encoding), buf);
  }
});

test('UTF-16 不会被当成二进制文件，真正的二进制会', () => {
  assert.equal(codec.looksBinary(codec.encode('abc', 'utf16le')), false);
  assert.equal(codec.looksBinary(Buffer.from([0x4d, 0x5a, 0, 1])), true);
});

test('任何字节序列都能无损往返', () => {
  const all = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
  for (const buf of [all, Buffer.from([0x80, 0xff, 0x41]), Buffer.from('caf\xe9', 'latin1')]) {
    const r = codec.decode(buf);
    assert.deepEqual(codec.encode(r.text, r.encoding), buf);
  }
});

test('发现目标编码表示不了的字符', () => {
  assert.equal(codec.canEncode('中文', 'latin1'), false);
  assert.equal(codec.canEncode('中文😀', 'gb18030'), true);
  assert.equal(codec.canEncode('中文😀', 'big5'), false);
});
