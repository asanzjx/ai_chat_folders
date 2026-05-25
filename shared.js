const AIChatFolders = (() => {
  const STORAGE_KEYS = { FOLDERS: 'ai_chat_folders', CHATS: 'ai_chat_chats' };

  function isContextValid() {
    try { return !!chrome.runtime?.id; } catch (e) { return false; }
  }

  async function safeGet(key, defaultValue) {
    if (!isContextValid()) return defaultValue;
    try { const res = await chrome.storage.local.get(key); return res[key] ?? defaultValue; } catch (e) { return defaultValue; }
  }

  async function safeSet(items) {
    if (!isContextValid()) return;
    try { await chrome.storage.local.set(items); } catch (e) {}
  }

  function uid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  const Storage = {
    async getFolders() { return await safeGet(STORAGE_KEYS.FOLDERS, []); },
    async saveFolders(folders) { await safeSet({ [STORAGE_KEYS.FOLDERS]: folders }); },
    async getChats() { return await safeGet(STORAGE_KEYS.CHATS, []); },
    async saveChats(chats) { await safeSet({ [STORAGE_KEYS.CHATS]: chats }); },
    async addFolder(name, color) {
      const folders = await this.getFolders();
      folders.push({ id: uid(), name, color: color || '#4f46e5', createdAt: Date.now() });
      await this.saveFolders(folders);
    },
    async deleteFolder(folderId) {
      let folders = await this.getFolders();
      folders = folders.filter(f => f.id !== folderId);
      await this.saveFolders(folders);
      const chats = await this.getChats();
      chats.forEach(c => { if (c.folderId === folderId) c.folderId = null; });
      await this.saveChats(chats);
    },
    async moveChatToFolder(chatId, folderId) {
      const chats = await this.getChats();
      let chat = chats.find(c => c.id === chatId);
      if (!chat) { chat = { id: chatId, platform: '', title: '' }; chats.push(chat); }
      chat.folderId = folderId;
      await this.saveChats(chats);
    },
    async removeChatFromFolder(chatId) {
      const chats = await this.getChats();
      const chat = chats.find(c => c.id === chatId);
      if (chat) { chat.folderId = null; await this.saveChats(chats); }
    },
    async upsertChat(data) {
      const chats = await this.getChats();
      const idx = chats.findIndex(c => c.id === data.id);
      if (idx >= 0) {
        // 禁止用"未命名对话"覆盖已有有效标题
        if (data.title === '未命名对话' && chats[idx].title && chats[idx].title !== '未命名对话') {
          data = { ...data, title: chats[idx].title };
        }
        chats[idx] = { ...chats[idx], ...data };
      } else {
        chats.push(data);
      }
      await this.saveChats(chats);
    },
    async deleteChat(chatId) {
      let chats = await this.getChats();
      chats = chats.filter(c => c.id !== chatId);
      await this.saveChats(chats);
      return chats;
    }
  };

  class SidebarUI {
    constructor(platform, adapter) {
      this.platform = platform;
      this.adapter = adapter;
      this.container = null;
      this.toggleBtn = null;
      this.folders = [];
      this.chats = [];
      this.uncategorizedExpanded = false;    // 未分类默认折叠
      this.expandedFolders = new Set();
      this.searchKeyword = '';
      this.contextLost = false;
    }

    checkContext() {
      if (!isContextValid()) {
        this.contextLost = true;
        if (this.container) {
          this.container.innerHTML = '<div style="padding:20px; text-align:center; color:#ef4444;"><p>⚠️ 扩展上下文已失效</p><p style="font-size:13px;">请<strong>刷新页面</strong>恢复正常使用</p></div>';
        }
        if (this._refreshInterval) clearInterval(this._refreshInterval);
        return false;
      }
      return true;
    }

    async init() {
      if (!this.checkContext()) return;
      this.folders = await Storage.getFolders();
      this.chats = await Storage.getChats();
      this.injectSidebar();
      this.bindGlobalEvents();
      this.startAutoRefresh();
      await this.refreshConversations();
      this.observePageMutations();
    }

    injectSidebar() {
      if (document.getElementById(`ai-chat-folders-${this.platform}`)) return;
      this.container = document.createElement('div');
      this.container.id = `ai-chat-folders-${this.platform}`;
      this.container.innerHTML = `
        <div class="af-header">
          <h3>📂 文件夹</h3>
          <div class="af-header-buttons">
            <button id="af-new-chat">+ 新对话</button>
            <button id="af-add-folder">+ 文件夹</button>
          </div>
        </div>
        <div class="af-search">
          <input id="af-search-input" type="text" placeholder="搜索对话...">
        </div>
        <div class="af-folders" id="af-folders-container"></div>
      `;
      this.applyStyles();
      document.body.appendChild(this.container);
      this.createToggleButton();
      this.renderFolderList();
    }

    applyStyles() {
      Object.assign(this.container.style, {
        position: 'fixed', top: '0', right: '0', width: 'min(320px, 30vw)', height: '100vh',
        background: '#ffffff', boxShadow: '-2px 0 10px rgba(0,0,0,0.1)', zIndex: '999999',
        display: 'flex', flexDirection: 'column', fontFamily: 'system-ui, sans-serif',
        fontSize: '14px', color: '#333', transition: 'transform 0.3s', transform: 'translateX(0)',
        boxSizing: 'border-box',
      });
      const style = document.createElement('style');
      style.textContent = `
        .af-header { padding:12px 16px; border-bottom:1px solid #eee; display:flex; justify-content:space-between; align-items:center; }
        .af-header h3 { margin:0; font-size:16px; }
        .af-header-buttons { display:flex; gap:4px; }
        .af-header-buttons button { border:none; border-radius:4px; padding:4px 8px; cursor:pointer; font-size:13px; color:white; }
        #af-new-chat { background:#10b981; }
        #af-add-folder { background:#4f46e5; }
        .af-search { padding:8px 16px; }
        .af-search input { width:100%; padding:6px; border:1px solid #ddd; border-radius:4px; }
        .af-folders { flex:1; overflow-y:auto; padding:8px 16px; }
        .af-folder-header, .af-uncategorized-header { padding:6px 0; font-weight:bold; display:flex; align-items:center; cursor:pointer; }
        .af-toggle-icon { margin-right:4px; transition: transform 0.2s; display:inline-block; }
        .af-chat-item { display:flex; align-items:center; padding:4px 0; font-size:13px; gap:4px; }
        .af-chat-item a { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#1a56db; text-decoration:none; }
        .af-chat-item button { background:none; border:none; cursor:pointer; padding:2px; }
        .af-delete-folder, .af-delete-chat { color:#f44; }
      `;
      this.container.appendChild(style);
    }

    createToggleButton() {
      this.toggleBtn = document.createElement('div');
      this.toggleBtn.id = 'af-toggle-btn';
      this.toggleBtn.textContent = '📁';
      Object.assign(this.toggleBtn.style, {
        position: 'fixed', right: 'min(320px, 30vw)', top: '80px', background: '#4f46e5', color: 'white',
        width: '36px', height: '36px', borderRadius: '50%', display: 'flex', alignItems: 'center',
        justifyContent: 'center', cursor: 'pointer', zIndex: '1000000', boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
        fontSize: '18px', transition: 'right 0.3s',
      });
      this.toggleBtn.addEventListener('click', () => this.toggleSidebar());
      document.body.appendChild(this.toggleBtn);
    }

    renderFolderList() {
      if (!this.checkContext()) return;
      const container = document.getElementById('af-folders-container');
      if (!container) return;

      const filter = (chat) => {
        if (!this.searchKeyword) return true;
        return (chat.title || '').toLowerCase().includes(this.searchKeyword.toLowerCase());
      };

      const uncategorized = this.chats.filter(c => !c.folderId && c.platform === this.platform && filter(c));
      const isUncExp = this.uncategorizedExpanded;

      let html = `
        <div class="af-folder">
          <div class="af-uncategorized-header">
            <span class="af-toggle-icon" style="transform:rotate(${isUncExp ? 90 : 0}deg)">▶</span>
            <span>📄 未分类 (${uncategorized.length})</span>
          </div>
          <div class="af-uncategorized-chats" style="display:${isUncExp ? 'block' : 'none'}; padding-left:12px;">
            ${uncategorized.map(c => this.chatItemHTML(c)).join('')}
          </div>
        </div>`;

      this.folders.forEach(f => {
        const chats = this.chats.filter(c => c.folderId === f.id && c.platform === this.platform && filter(c));
        const isExp = this.expandedFolders.has(f.id);
        html += `
          <div class="af-folder" data-folder-id="${f.id}">
            <div class="af-folder-header" data-folder-id="${f.id}">
              <div style="display:flex; align-items:center;">
                <span class="af-toggle-icon" style="transform:rotate(${isExp ? 90 : 0}deg)">▶</span>
                <span style="background:${f.color}; width:10px; height:10px; border-radius:50%; margin-right:6px;"></span>
                ${this.escape(f.name)} <span style="color:#888; font-size:12px; margin-left:4px;">(${chats.length})</span>
              </div>
              <button class="af-delete-folder" data-folder-id="${f.id}" title="删除文件夹">🗑</button>
            </div>
            <div class="af-folder-chats" style="display:${isExp ? 'block' : 'none'}; padding-left:12px;">
              ${chats.map(c => this.chatItemHTML(c)).join('')}
            </div>
          </div>`;
      });
      container.innerHTML = html;
      this.bindItemEvents(container);
    }

    chatItemHTML(chat) {
      let url = chat.url || this.getChatUrl(chat);
      // 只允许 https:// 或 / 开头的合法 URL
      if (!/^(https:\/\/|\/)/.test(url)) {
        url = this.getChatUrl(chat);
      }
      const title = chat.title || '未命名对话';
      return `
        <div class="af-chat-item">
          <a href="${url.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer" title="${this.escape(title)}">${this.escape(title)}</a>
          <button class="af-delete-chat" data-chat-id="${chat.id}" title="删除记录">🗑️</button>
          <button class="af-move-chat" data-chat-id="${chat.id}" title="移动到...">📂</button>
        </div>`;
    }

    getChatUrl(chat) {
      return this.platform === 'deepseek'
        ? `https://chat.deepseek.com/chat/${chat.id}`
        : `https://www.doubao.com/chat/${chat.id}`;
    }

    bindItemEvents(container) {
      container.querySelector('.af-uncategorized-header')?.addEventListener('click', () => {
        this.uncategorizedExpanded = !this.uncategorizedExpanded;
        const icon = container.querySelector('.af-uncategorized-header .af-toggle-icon');
        const chatsDiv = container.querySelector('.af-uncategorized-chats');
        if (icon) icon.style.transform = `rotate(${this.uncategorizedExpanded ? 90 : 0}deg)`;
        if (chatsDiv) chatsDiv.style.display = this.uncategorizedExpanded ? 'block' : 'none';
      });

      container.querySelectorAll('.af-folder-header').forEach(header => {
        header.addEventListener('click', (e) => {
          if (e.target.classList.contains('af-delete-folder')) return;
          const folderId = header.dataset.folderId;
          if (this.expandedFolders.has(folderId)) {
            this.expandedFolders.delete(folderId);
          } else {
            this.expandedFolders.add(folderId);
          }
          const folderDiv = container.querySelector(`.af-folder[data-folder-id="${folderId}"]`);
          if (folderDiv) {
            const icon = folderDiv.querySelector('.af-toggle-icon');
            const chatsDiv = folderDiv.querySelector('.af-folder-chats');
            const isExp = this.expandedFolders.has(folderId);
            if (icon) icon.style.transform = `rotate(${isExp ? 90 : 0}deg)`;
            if (chatsDiv) chatsDiv.style.display = isExp ? 'block' : 'none';
          }
        });
      });

      container.querySelectorAll('.af-delete-folder').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (!this.checkContext()) { alert('扩展已失效，请刷新页面后再操作'); return; }
          if (confirm('确定删除文件夹？内部对话将变为未分类。')) {
            await Storage.deleteFolder(btn.dataset.folderId);
            this.folders = await Storage.getFolders();
            this.chats = await Storage.getChats();
            this.renderFolderList();
          }
        });
      });

      container.querySelectorAll('.af-delete-chat').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (!this.checkContext()) { alert('扩展已失效，请刷新页面后再操作'); return; }
          if (confirm('从插件记录中删除该对话？（不影响平台原始数据）')) {
            this.chats = await Storage.deleteChat(btn.dataset.chatId);
            this.renderFolderList();
          }
        });
      });

      container.querySelectorAll('.af-move-chat').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (!this.checkContext()) { alert('扩展已失效，请刷新页面后再操作'); return; }
          this.showMoveMenu(btn.dataset.chatId, e.target);
        });
      });
    }

    showMoveMenu(chatId, anchor) {
      const old = document.getElementById('af-move-menu');
      if (old) old.remove();
      const menu = document.createElement('div');
      menu.id = 'af-move-menu';
      menu.style.cssText = 'position:fixed; background:white; border:1px solid #ccc; border-radius:4px; box-shadow:0 2px 10px rgba(0,0,0,0.2); z-index:1000001; padding:4px 0; min-width:150px;';
      menu.innerHTML = `<div style="padding:4px 12px; color:#888; font-size:12px;">移动到...</div>
        <div class="af-move-option" data-folder-id="" style="padding:8px 12px; cursor:pointer;">📄 未分类</div>`;
      this.folders.forEach(f => {
        menu.innerHTML += `<div class="af-move-option" data-folder-id="${f.id}" style="padding:8px 12px; cursor:pointer; display:flex; align-items:center;">
          <span style="width:10px; height:10px; border-radius:50%; background:${f.color}; margin-right:6px;"></span>${this.escape(f.name)}
        </div>`;
      });
      document.body.appendChild(menu);
      const rect = anchor.getBoundingClientRect();
      menu.style.left = Math.min(rect.left, window.innerWidth - 170) + 'px';
      menu.style.top = (rect.bottom + 4) + 'px';
      const close = (e) => {
        if (!menu.contains(e.target)) {
          menu.remove();
          document.removeEventListener('click', close);
        }
      };
      setTimeout(() => document.addEventListener('click', close), 0);
      menu.querySelectorAll('.af-move-option').forEach(opt => {
        opt.addEventListener('click', async () => {
          const folderId = opt.dataset.folderId || null;
          folderId ? await Storage.moveChatToFolder(chatId, folderId) : await Storage.removeChatFromFolder(chatId);
          this.chats = await Storage.getChats();
          this.renderFolderList();
          menu.remove();
          document.removeEventListener('click', close);
        });
      });
    }

    async refreshConversations() {
      if (!this.checkContext()) return;
      try {
        const convs = await this.adapter.getConversations();
        const currentIds = new Set(convs.map(c => c.id));
        for (const c of convs) {
          await Storage.upsertChat({ id: c.id, title: c.title, platform: c.platform, url: c.url });
        }
        // 处理待定分配：新建对话时平台可能延迟分配 ID（如豆包），在此补分配
        if (this._pendingAssignment) {
          const { folderId, startTime, beforeIds } = this._pendingAssignment;
          const allStored = await Storage.getChats();
          const fresh = allStored.filter(c => c.platform === this.platform && !beforeIds.has(c.id));
          for (const chat of fresh) {
            await Storage.moveChatToFolder(chat.id, folderId);
          }
          if (fresh.length > 0 || Date.now() - startTime > 30000) {
            this._pendingAssignment = null;
          }
        }
        // 同步删除：移除平台已不存在的对话记录
        // 动态安全阈值：追踪上次 DOM 数量，仅当突然暴跌（>30%）时跳过，防止虚拟列表误删
        const allChats = await Storage.getChats();
        const platformChats = allChats.filter(c => c.platform === this.platform);
        const storedCount = platformChats.length;
        const domCount = currentIds.size;
        const prevDom = this._prevDomCount || domCount;
        this._prevDomCount = domCount;
        const domDropped = prevDom > 0 && domCount < prevDom * 0.7; // 比上次暴跌超过30%
        const coverageLow = storedCount > 0 && domCount < storedCount * 0.3; // 覆盖率低于30%

        if (!domDropped && !coverageLow) {
          const removedIds = [];
          for (const chat of platformChats) {
            if (!currentIds.has(chat.id)) {
              removedIds.push(chat.id);
            }
          }
          if (removedIds.length > 0 && removedIds.length <= Math.max(storedCount * 0.3, 2)) {
            for (const id of removedIds) {
              await Storage.deleteChat(id);
            }
          } else if (removedIds.length > Math.max(storedCount * 0.3, 2)) {
            console.warn(`[AIChatFolders] 同步删除已跳过：待删除 ${removedIds.length} 个超过安全阈值`);
          }
        }
        this.chats = await Storage.getChats();
        this.renderFolderList();
      } catch (e) {
        console.warn('[AIChatFolders] 对话刷新失败', e);
      }
    }

    toggleSidebar() {
      this.isVisible = !this.isVisible;
      const w = this.container.offsetWidth;
      this.container.style.transform = this.isVisible ? 'translateX(0)' : `translateX(${w}px)`;
      this.toggleBtn.style.right = this.isVisible ? `${w}px` : '0px';
    }

    startAutoRefresh() {
      this._refreshInterval = setInterval(() => {
        if (!this.checkContext()) {
          clearInterval(this._refreshInterval);
          return;
        }
        this.refreshConversations();
      }, 4000);
    }

    observePageMutations() {
      const observer = new MutationObserver(() => {
        if (!document.getElementById(this.container.id) && this.container) {
          document.body.appendChild(this.container);
          if (this.toggleBtn && !document.body.contains(this.toggleBtn)) {
            document.body.appendChild(this.toggleBtn);
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }

    async handleNewChat() {
      if (!this.checkContext()) { alert('扩展已失效，请刷新页面'); return; }
      const folderId = await this.showFolderSelectionDialog();
      if (folderId === undefined) return;
      const beforeIds = new Set(this.chats.filter(c => c.platform === this.platform).map(c => c.id));
      this.adapter.createNewConversation();
      const newChat = await this.waitForNewChat(beforeIds, 5000, folderId);
      if (newChat) {
        this.chats = await Storage.getChats();
        this.renderFolderList();
      } else {
        await this.refreshConversations();
        const afterChats = await Storage.getChats();
        const latest = afterChats.filter(c => c.platform === this.platform && !beforeIds.has(c.id)).pop();
        if (latest) {
          await Storage.moveChatToFolder(latest.id, folderId);
          this.chats = await Storage.getChats();
          this.renderFolderList();
        } else {
          // 仍未找到新对话（如豆包尚未分配 ID），存储待定分配由后续自动刷新处理
          this._pendingAssignment = { folderId, startTime: Date.now(), beforeIds };
        }
      }
    }

    showFolderSelectionDialog() {
      return new Promise((resolve) => {
        const modal = document.createElement('div');
        modal.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.5); z-index:1000002; display:flex; align-items:center; justify-content:center;';
        let html = `
          <div style="background:white; border-radius:8px; padding:20px; min-width:280px; box-shadow:0 4px 20px rgba(0,0,0,0.2);">
            <h3 style="margin:0 0 12px 0;">为新对话选择文件夹</h3>
            <div style="max-height:200px; overflow-y:auto; margin-bottom:12px;">
              <div class="af-folder-option" data-folder-id="" style="padding:8px; cursor:pointer; border-radius:4px;">📄 未分类</div>`;
        this.folders.forEach(f => {
          html += `<div class="af-folder-option" data-folder-id="${f.id}" style="padding:8px; cursor:pointer; border-radius:4px; display:flex; align-items:center;">
            <span style="background:${f.color}; width:10px; height:10px; border-radius:50%; margin-right:8px;"></span>${this.escape(f.name)}
          </div>`;
        });
        html += `</div>
            <button id="af-new-folder-btn" style="width:100%; background:#10b981; color:white; border:none; border-radius:4px; padding:8px; margin-bottom:8px; cursor:pointer;">+ 新建文件夹</button>
            <button id="af-cancel-btn" style="width:100%; background:#eee; border:none; border-radius:4px; padding:8px; cursor:pointer;">取消</button>
          </div>`;
        modal.innerHTML = html;
        document.body.appendChild(modal);

        const close = (result) => { modal.remove(); resolve(result); };
        modal.querySelector('#af-cancel-btn').addEventListener('click', () => close(undefined));
        modal.querySelectorAll('.af-folder-option').forEach(opt => {
          opt.addEventListener('click', () => {
            const fid = opt.dataset.folderId || null;
            close(fid);
          });
        });
        modal.querySelector('#af-new-folder-btn').addEventListener('click', async () => {
          const name = prompt('输入新文件夹名称：');
          if (name?.trim()) {
            const color = '#' + Math.floor(Math.random() * 16777215).toString(16).padStart(6, '0');
            await Storage.addFolder(name.trim(), color);
            this.folders = await Storage.getFolders();
            modal.remove();
            resolve(await this.showFolderSelectionDialog());
          }
        });
      });
    }

    async waitForNewChat(beforeIds, timeout, folderId) {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        const chats = await Storage.getChats();
        const newChats = chats.filter(c => c.platform === this.platform && !beforeIds.has(c.id));
        if (newChats.length > 0) {
          // 确保已有记录的 folderId 正确
          const chat = newChats[0];
          if (folderId !== undefined && chat.folderId !== folderId) {
            await Storage.moveChatToFolder(chat.id, folderId);
            chat.folderId = folderId;
          }
          return chat;
        }
        try {
          const convs = await this.adapter.getConversations();
          for (const c of convs) {
            if (!beforeIds.has(c.id)) {
              await Storage.upsertChat({ ...c, folderId });
              return { ...c, folderId };
            }
          }
        } catch (e) {}
        await new Promise(r => setTimeout(r, 500));
      }
      return null;
    }

    bindGlobalEvents() {
      document.getElementById('af-new-chat')?.addEventListener('click', () => this.handleNewChat());
      document.getElementById('af-add-folder')?.addEventListener('click', async () => {
        if (!this.checkContext()) { alert('扩展已失效，请刷新页面'); return; }
        const name = prompt('输入文件夹名称：');
        if (name?.trim()) {
          const color = '#' + Math.floor(Math.random() * 16777215).toString(16).padStart(6, '0');
          await Storage.addFolder(name.trim(), color);
          this.folders = await Storage.getFolders();
          this.renderFolderList();
        }
      });
      const searchInput = document.getElementById('af-search-input');
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          this.searchKeyword = e.target.value;
          this.renderFolderList();
        });
      }
    }

    escape(text) {
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
    }
  }

  return { Storage, SidebarUI };
})();