import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, ExternalLink, X } from 'lucide-react';

const READ_KEY = 'zhenti_read_notice_id';

const NOTICES = [
  {
    id: 1,
    level: 'update' as const,
    title: '浙大真题库上线',
    body: '真题数据来自公开渠道整理，支持按课程、考试类型与学年检索。发现遗漏或错误欢迎反馈。',
  },
];

export function markAnnouncementRead(id: number) {
  try {
    localStorage.setItem(READ_KEY, String(id));
  } catch {}
}

export function isAnnouncementUnread(id: number | undefined): boolean {
  if (!id) return false;
  try {
    return Number(localStorage.getItem(READ_KEY) || '0') < id;
  } catch {
    return true;
  }
}

export function useLatestAnnouncement() {
  return NOTICES[0];
}

export function AnnouncementSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.div
            className="modal-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="全站最新通知"
            style={{ maxWidth: 520 }}
            initial={{ opacity: 0, y: 16, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.985 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Bell size={16} style={{ color: 'var(--accent)' }} /> 全站最新通知
              </h2>
              <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={onClose} aria-label="关闭">
                <X size={15} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {NOTICES.map((item) => (
                <article
                  key={item.id}
                  style={{
                    padding: '13px 15px',
                    borderRadius: 12,
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                    <span className="badge badge-accent">{item.level === 'update' ? '更新动态' : '通知'}</span>
                    <a href="https://github.com/macanine/chalaoshi" target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: 'var(--ink-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      参考样式 <ExternalLink size={11} />
                    </a>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: 14.5, lineHeight: 1.45 }}>{item.title}</div>
                  <p style={{ margin: '6px 0 0', fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.6 }}>{item.body}</p>
                </article>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
