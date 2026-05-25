(async function() {
  if (document.getElementById('ai-chat-folders-deepseek')) return;

  let hasScrolledToLoad = false;  // 标记是否已完成首次滚动加载

  // 查找可滚动的侧边栏容器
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

  // 模拟滚动加载所有对话，并恢复原位
  async function scrollToLoadAll(container, maxScrolls = 30) {
    if (!container) return;
    const originalScrollTop = container.scrollTop; // 记录原始位置

    let prevCount = 0;
    for (let i = 0; i < maxScrolls; i++) {
      container.scrollTo(0, container.scrollHeight);
      // 派发一次滚轮事件，帮助触发虚拟滚动（但降低频率）
      container.dispatchEvent(new WheelEvent('wheel', { deltaY: 300, bubbles: true }));
      await new Promise(r => setTimeout(r, 500));

      const links = container.querySelectorAll('a[href*="/a/chat/s/"]');
      if (links.length === prevCount && i > 3) break; // 连续多次无新增则停止
      prevCount = links.length;
    }

    // 恢复原始滚动位置
    container.scrollTo(0, originalScrollTop);
  }

  const adapter = {
    async getConversations() {
      // 仅在首次调用时滚动加载全部对话
      if (!hasScrolledToLoad) {
        const container = findScrollContainer();
        if (container && container !== document.documentElement) {
          await scrollToLoadAll(container);
        }
        hasScrolledToLoad = true;
        // 稍等渲染
        await new Promise(r => setTimeout(r, 300));
      }

      // 抓取所有对话链接
      const links = document.querySelectorAll('a[href*="/a/chat/s/"]');
      const conversations = [];
      const seen = new Set();

      for (const a of links) {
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
      console.log(`[AIChatFolders-DeepSeek] 获取到 ${conversations.length} 个对话`);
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
  }, 2000);
})();