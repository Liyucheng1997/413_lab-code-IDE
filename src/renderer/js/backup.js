// 未保存内容的备份与恢复：编辑停顿 1 秒后写一份备份，保存、放弃或撤销到已保存状态后删除。
// 正常退出时会先询问是否保存；这里兜底的是崩溃、断电和被强制结束。
import { ctx } from './state.js';
import { debounce } from './util.js';

const saved = new Set(); // 磁盘上已有备份的 id

const newId = () => crypto.randomUUID();

// 给文档挂上备份：返回 { touch（内容变了）, clear（不再需要备份） }
export function trackBackup(doc, id = newId()) {
  let live = true;
  const write = debounce(() => {
    if (!live || doc.model.isDisposed()) return;
    if (!doc.isDirty()) return drop();
    const root = ctx.root;
    saved.add(id);
    window.ide.backup
      .write(id, { root: root || '', path: doc.path, untitled: doc.untitled, language: doc.model.getLanguageId(), encoding: doc.encoding, mtime: doc.mtime, content: doc.model.getValue() })
      .catch((err) => window.ide.app.logError('备份失败：' + err.message));
  }, 1000);
  const drop = () => {
    if (saved.delete(id)) window.ide.backup.remove(id);
  };
  return {
    touch: write,
    clear: drop,
    dispose() {
      live = false;
      drop();
    },
  };
}

// 取出当前工作区遗留的备份
export async function leftovers() {
  const list = await window.ide.backup.list(ctx.root || '');
  for (const b of list) saved.add(b.id);
  return list;
}

export function discardBackup(id) {
  saved.delete(id);
  window.ide.backup.remove(id);
}
