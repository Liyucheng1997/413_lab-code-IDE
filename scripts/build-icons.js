// 由 build/icon.svg 生成 icon.png 和 icon.ico：npm run icons
// 用 Electron 自己渲染 SVG，不需要额外的图片处理依赖。
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const BUILD = path.join(__dirname, '..', 'build');
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

// ICO 容器：文件头 + 每个尺寸一条目录 + PNG 数据
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size % 256, e); // 256 记作 0
    head.writeUInt8(size % 256, e + 1);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(png.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...images.map((x) => x.png)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const render = async (file, size) => {
    const svg = fs.readFileSync(path.join(BUILD, file)).toString('base64');
    const url = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
      const img = new Image(${size}, ${size});
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = c.height = ${size};
        c.getContext('2d').drawImage(img, 0, 0, ${size}, ${size});
        resolve(c.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('SVG 无法加载'));
      img.src = 'data:image/svg+xml;base64,${svg}';
    })`);
    return Buffer.from(url.split(',')[1], 'base64');
  };
  fs.writeFileSync(path.join(BUILD, 'icon.png'), await render('icon.svg', 1024));
  const images = [];
  for (const size of ICO_SIZES) images.push({ size, png: await render(size <= 24 ? 'icon-small.svg' : 'icon.svg', size) });
  fs.writeFileSync(path.join(BUILD, 'icon.ico'), ico(images));
  console.log('已生成 icon.png、icon.ico（' + ICO_SIZES.join('/') + '）');
  app.exit(0);
}).catch((err) => {
  console.error(err);
  app.exit(1);
});
