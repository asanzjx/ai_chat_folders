(async function() {
  if (document.getElementById('ai-chat-folders-deepseek')) return;

  let hasScrolledToLoad = false;

  function findScrollContainer() {
    const candidates = document.querySelectorAll('[class*="sidebar"], [class*="side"], [class*="list"]');
    for (const el of candidates) {
      const style = window.getComputedStyle(el);
      if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && el.scrollHeight > el.clientHeight) {
        return el;
      }
    }
    const firstLink = document.querySelector('a[href*="/a/chat/s/"]');
    if (firstLink) {
      let parent = firstLink.parentElement;
      while (parent && parent !== document.body) {
        const style = window.getComputedStyle(parent);
        if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight) {
          return parent;
        }
        parent = parent.parentElement;
      }
    }
    return document.documentElement;
  }

  async function scrollToLoadAll(container, maxScrolls = 30) {
    if (!container) return;
    const originalScrollTop = container.scrollTop;
    let prevCount = 0;
    for (let i = 0; i < maxScrolls; i++) {
      container.scrollTo(0, container.scrollHeight);
      container.dispatchEvent(new WheelEvent('wheel', { deltaY: 300, bubbles: true }));
      await new Promise(r => setTimeout(r, 500));
      const links = container.querySelectorAll('a[href*="/a/chat/s/"]');
      if (links.length === prevCount && i > 3) break;
      prevCount = links.length;
    }
    container.scrollTo(0, originalScrollTop);
  }

  const adapter = {
    async getConversations() {
      if (!hasScrolledToLoad) {
        const container = findScrollContainer();
        if (container && container !== document.documentElement) {
          await scrollToLoadAll(container);
        }
        hasScrolledToLoad = true;
        await new Promise(r => setTimeout(r, 300));
      }

      const links = document.querySelectorAll('a[href*="/a/chat/s/"]');
      const conversations = [];
      const seen = new Set();

      for (const a of links) {
        // 过滤隐藏元素
        if (a.offsetParent === null) continue;
        const style = window.getComputedStyle(a);
        if (style.display === 'none' || style.visibility === 'hidden') continue;

        const href = a.getAttribute('href');
        if (!href) continue;
        const match = href.match(/\/a\/chat\/s\/([a-zA-Z0-9-]+)/);
        const id = match ? match[1] : href;
        if (seen.has(id)) continue;
        seen.add(id);

        const titleEl = a.querySelector('.c08e6e93');
        const title = (titleEl?.textContent || a.textContent || '').trim().slice(0, 60);
        conversations.push({
          id,
          title: title || '未命名对话',
          platform: 'deepseek',
          url: href
        });
      }
      // console.log(`[AIChatFolders-DeepSeek] 获取到 ${conversations.length} 个对话`);
      return conversations;
    },

    createNewConversation() {
      const event = new KeyboardEvent('keydown', {
        key: 'j', code: 'KeyJ', ctrlKey: true, bubbles: true, cancelable: true
      });
      document.dispatchEvent(event);
    }
  };

  if (document.readyState === 'loading') {
    await new Promise(r => document.addEventListener('DOMContentLoaded', r));
  }
  setTimeout(async () => {
    const ui = new AIChatFolders.SidebarUI('deepseek', adapter);
    await ui.init();

    // 页面可见性变化时重新滚动加载并同步（用户切回标签页时触发）
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        hasScrolledToLoad = false; // 允许下次 getConversations 重新滚动加载
        ui.refreshConversations();
      }
    });
  }, 2000);
})();