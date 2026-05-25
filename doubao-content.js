(async function() {
  if (document.getElementById('ai-chat-folders-doubao')) return;

  function extractRealTitle(element) {
    const titleSelectors = ['[class*="title"]', '[class*="conversation-title"]', '[class*="session-title"]', 'span', 'div'];
    for (const sel of titleSelectors) {
      const el = element.querySelector(sel);
      if (el && el.textContent.trim() && el.textContent.trim() !== '豆包') {
        return el.textContent.trim().slice(0, 60);
      }
    }
    const fullText = element.textContent.replace(/豆包/g, '').trim();
    return fullText ? fullText.slice(0, 60) : '未命名对话';
  }

  const adapter = {
    async getConversations() {
      let sidebar = document.querySelector('aside, [class*="sidebar"], [class*="side"]');
      const root = sidebar || document;
      const links = root.querySelectorAll('a[href*="/chat/"], a[href*="conversation"], a[href*="session"]');
      const conversations = [];
      const seen = new Set();
      for (const a of links) {
        const href = a.getAttribute('href');
        if (!href || href === '/chat' || href === '/chat/' || href.endsWith('/chat')) continue;
        let id = null;
        const cidMatch = href.match(/[?&]cid=([^&]+)/);
        if (cidMatch) id = cidMatch[1];
        else {
          const pathMatch = href.match(/\/(chat|conversation|session)\/([a-zA-Z0-9_-]+)/);
          if (pathMatch) id = pathMatch[2];
        }
        if (!id || seen.has(id)) continue;
        seen.add(id);
        conversations.push({ id, title: extractRealTitle(a), platform: 'doubao', url: href });
      }
      console.log(`[AIChatFolders-Doubao] 获取到 ${conversations.length} 个对话`);
      return conversations;
    },
    createNewConversation() {
      // 优先查找并点击页面上的新建对话按钮
      const btnSelectors = [
        'button[aria-label="新建对话"]',
        'button[aria-label="New Chat"]',
        'button:has(> svg)',  // 豆包新对话按钮通常也有 svg
        '[class*="new-chat"]',
        '[data-testid="new-chat"]'
      ];
      for (const sel of btnSelectors) {
        const btn = document.querySelector(sel);
        if (btn && btn.offsetParent !== null) {
          btn.click();
          console.log('[AIChatFolders] 点击了豆包新对话按钮');
          return;
        }
      }

      // 备用：快捷键 Ctrl+K
      console.log('[AIChatFolders] 未找到按钮，使用快捷键 Ctrl+K');
      const event = new KeyboardEvent('keydown', {
        key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true
      });
      document.dispatchEvent(event);
    }
  };

  if (document.readyState === 'loading') {
    await new Promise(r => document.addEventListener('DOMContentLoaded', r));
  }
  setTimeout(async () => {
    const ui = new AIChatFolders.SidebarUI('doubao', adapter);
    await ui.init();
  }, 2000);
})();