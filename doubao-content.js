(async function() {
  if (document.getElementById('ai-chat-folders-doubao')) return;

  let hasScrolledToLoad = false;

  function findScrollContainer() {
    const candidates = document.querySelectorAll('aside, [class*="sidebar"], [class*="side"]');
    for (const el of candidates) {
      const style = window.getComputedStyle(el);
      if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && el.scrollHeight > el.clientHeight) {
        return el;
      }
    }
    return document.documentElement;
  }

  async function scrollToLoadAll(container, maxScrolls = 30) {
    if (!container || container === document.documentElement) return;
    const originalScrollTop = container.scrollTop;
    let prevCount = 0;
    for (let i = 0; i < maxScrolls; i++) {
      container.scrollTo(0, container.scrollHeight);
      container.dispatchEvent(new WheelEvent('wheel', { deltaY: 300, bubbles: true }));
      await new Promise(r => setTimeout(r, 500));
      const links = container.querySelectorAll('a[href*="/chat/"], a[href*="conversation"], a[href*="session"]');
      if (links.length === prevCount && i > 3) break;
      prevCount = links.length;
    }
    container.scrollTo(0, originalScrollTop);
  }

  function extractRealTitle(element) {
    function isNoise(text) {
      if (!text || text.length < 2) return true;
      if (text === '豆包' || text === '新对话' || text === '新会话') return true;
      if (text === '置顶' || text === '已置顶') return true;
      if (/^\d{1,2}:\d{2}/.test(text)) return true;
      if (/^[上中下]午/.test(text)) return true;
      if (/^\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}/.test(text)) return true;
      if (/^\d+$/.test(text)) return true;
      return false;
    }

    // 1. aria-label / title 属性
    const aria = element.getAttribute('aria-label') || element.getAttribute('title');
    if (aria && !isNoise(aria.trim())) return aria.trim().slice(0, 60);

    // 2. data-* 属性
    for (const attr of ['data-title', 'data-name', 'data-label', 'data-chat-title']) {
      const v = element.getAttribute(attr);
      if (v && !isNoise(v.trim())) return v.trim().slice(0, 60);
    }

    // 3. innerText 取首条有效行
    const inner = (element.innerText || '').trim();
    if (inner) {
      const lines = inner.split(/[\n\r]+/);
      for (const line of lines) {
        const t = line.trim();
        if (!isNoise(t)) return t.slice(0, 60);
      }
    }

    // 4. textContent 去噪
    const raw = (element.textContent || '').replace(/豆包/g, '').replace(/[上中下]午\s*\d{1,2}:\d{2}/g, '').replace(/置顶|已置顶/g, '').trim();
    const firstLine = raw.split(/[\n\r]+/)[0]?.trim();
    if (firstLine && !isNoise(firstLine)) return firstLine.slice(0, 60);

    // 5. TreeWalker 找最长有效文本节点
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let bestText = '';
    while (walker.nextNode()) {
      const t = walker.currentNode.textContent.trim();
      if (!isNoise(t) && t.length > bestText.length) bestText = t;
    }
    if (bestText) return bestText.slice(0, 60);

    return '未命名对话';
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

      const sidebar = document.querySelector('aside, [class*="sidebar"], [class*="side"], nav');
      const root = sidebar || document;
      const conversations = [];
      const seen = new Set();

      // 找到所有对话 <a> 链接，在父容器中找真正的标题文本
      const chatLinks = root.querySelectorAll('a[href*="/chat/"]');
      for (const a of chatLinks) {
        if (a.offsetParent === null) continue;
        const cs = window.getComputedStyle(a);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;

        const href = a.getAttribute('href');
        if (!href || href === '/chat' || href === '/chat/' || href.endsWith('/chat')) continue;

        let id = null;
        const cidMatch = href.match(/[?&]cid=([^&]+)/);
        if (cidMatch) id = cidMatch[1];
        else {
          const pathMatch = href.match(/\/chat\/([a-zA-Z0-9_-]+)/);
          if (pathMatch) id = pathMatch[1];
        }
        if (!id || seen.has(id)) continue;
        seen.add(id);

        // 找最近且只包含当前这一个对话链接的祖先容器，在其中提取标题
        let container = a.parentElement;
        let title = '';
        for (let i = 0; i < 5 && container && container !== root; i++) {
          // 只在该容器仅有当前这一个对话链接时才搜索标题
          const linksHere = container.querySelectorAll('a[href*="/chat/"]');
          const isOnlyThis = linksHere.length === 1 && linksHere[0] === a;
          if (isOnlyThis) {
            const leaves = container.querySelectorAll('*');
            let best = '';
            for (const el of leaves) {
              if (el.children.length === 0 && !el.closest('a')) {
                const t = el.textContent.trim();
                if (t && t.length > 2 && t !== '豆包' && t !== '新对话' && t !== '新会话'
                    && !/^\d{1,2}:\d{2}/.test(t) && !/^[上中下]午/.test(t)
                    && t !== '置顶' && t !== '已置顶' && t !== 'Ctrl K'
                    && t.length > best.length) {
                  best = t;
                }
              }
            }
            if (best) { title = best; break; }
          }
          container = container.parentElement;
        }
        // 即使标题为"未命名对话"也要加入列表，否则 waitForNewChat 无法检测新对话
        if (!title) title = extractRealTitle(a);
        // 对当前活跃对话优先使用 document.title（格式："标题 - 豆包"）
        if (a.getAttribute('aria-current') === 'page' && document.title) {
          const pageTitle = document.title.replace(/\s*[-–—|]\s*豆包\s*$/, '').trim();
          if (pageTitle && pageTitle.length >= 2 && pageTitle !== '豆包') {
            title = pageTitle;
          }
        }
        conversations.push({ id, title: title.slice(0, 60), platform: 'doubao', url: href });
      }
      // console.log(`[AIChatFolders-Doubao] 获取到 ${conversations.length} 个对话`);
      return conversations;
    },
    createNewConversation() {
      // 尝试多种方式触发豆包新建对话
      const btnSelectors = [
        'button[aria-label="新建对话"]',
        'button[aria-label="New Chat"]',
        '[class*="sidebar"] [class*="new-chat"]',
        '[data-testid="new-chat"]',
      ];
      for (const sel of btnSelectors) {
        const btn = document.querySelector(sel);
        if (btn && btn.offsetParent !== null) {
          btn.click();
          return;
        }
      }

      // 找到侧边栏中链接到 /chat 的 <a> 标签并点击（触发 SPA 路由）
      const newChatLink = document.querySelector('a[href="/chat"], a[href="/chat/"]');
      if (newChatLink && newChatLink.offsetParent !== null) {
        newChatLink.click();
        return;
      }

      // 最后备用：模拟 Ctrl+K 快捷键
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