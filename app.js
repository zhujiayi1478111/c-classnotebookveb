(function() {
  /* ============================================================
   * ⚠️ 配置区：填入你的 Supabase 信息
   * ============================================================ */
  const SUPABASE_URL = 'https://qtrboqjdfesrhkxectez.supabase.co';
  const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF0cmJvcWpkZmVzcmhreGVjdGV6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzODkxNjAsImV4cCI6MjExMTk2NTE2MH0.pTLqXQlbJf2cLjMblFrexS-oNvZC34rTMIt534tVRHo';
  
  // 你的超级管理员邮箱（必须和 SQL 里的一致）
  const SUPER_ADMIN_EMAIL = 'zhujiayi1478@outlook.com';

  let adminList = []; 
  const noteGrid = document.getElementById('noteGrid');
  const toast = document.getElementById('toast');
  let toastTimer = null;
  let supabaseClient = null;
  let currentUser = null;

  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2000);
  }

  function setStatus(state, text) {
    document.getElementById('statusDot').className = 'status-dot ' + state;
    document.getElementById('statusText').textContent = text;
  }

  // ================= 读取数据库中的 admins 表 =================
  async function loadAdminList() {
    try {
      const { data, error } = await supabaseClient.from('admins').select('email');
      if (error) throw error;
      adminList = data.map(item => item.email);
    } catch (err) {
      console.warn('读取管理员列表失败:', err);
    }
  }

  // ================= 登录与权限 =================
  async function checkSession() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (session) handleLogin(session.user);
  }

  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' && session) {
      handleLogin(session.user);
    } else if (event === 'SIGNED_OUT') {
      location.reload();
    }
  });

  function handleLogin(user) {
    document.getElementById('loginOverlay').style.display = 'none';
    document.getElementById('logoutBtn').style.display = 'inline-flex';
    
    // 判断是不是管理员
    const isAdmin = adminList.includes(user.email);
    currentUser = { email: user.email, isAdmin };

    const badge = document.getElementById('userBadge');
    badge.textContent = isAdmin ? '👑 管理员' : `👤 ${user.email}`;
    
    // 只有超级管理员才能看到“添加用户”按钮，普通管理员可以看历史
    document.getElementById('addUserBtn').style.display = (user.email === SUPER_ADMIN_EMAIL) ? 'inline-flex' : 'none';
    document.getElementById('historyBtn').style.display = isAdmin ? 'inline-flex' : 'none';
    document.getElementById('addArea').style.display = 'flex';

    loadCardsFromCloud();
    subscribeToChanges();
  }

  document.getElementById('loginBtn').addEventListener('click', async () => {
    const email = document.getElementById('loginEmail').value;
    const password = document.getElementById('loginPassword').value;
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) showToast('❌ 登录失败: ' + error.message);
  });

  document.getElementById('loginAnonBtn').addEventListener('click', () => {
    document.getElementById('loginOverlay').style.display = 'none';
    currentUser = { email: 'guest', isAdmin: false, isGuest: true };
    document.getElementById('userBadge').textContent = '👁️ 访客 (只读)';
    document.getElementById('addArea').style.display = 'none';
    loadCardsFromCloud();
    subscribeToChanges();
  });

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    location.reload();
  });

  // ================= 超级管理员: 添加用户 (通过 RPC) =================
  document.getElementById('addUserBtn').addEventListener('click', () => {
    document.getElementById('addUserModal').style.display = 'flex';
  });
  document.getElementById('closeAddUserBtn').addEventListener('click', () => {
    document.getElementById('addUserModal').style.display = 'none';
  });

  document.getElementById('submitNewUserBtn').addEventListener('click', async (e) => {
    const email = document.getElementById('newUserEmail').value;
    const password = document.getElementById('newUserPassword').value;
    if (!email || !password) return showToast('请填写完整信息');
    
    const btn = e.target;
    btn.disabled = true;
    btn.textContent = '创建中...';

    try {
      // 调用数据库函数直接创建
      const { error } = await supabaseClient.rpc('create_new_user', {
        new_email: email,
        new_password: password,
        requester_email: currentUser.email
      });
      if (error) throw new Error(error.message);

      showToast('✅ 用户创建成功');
      document.getElementById('addUserModal').style.display = 'none';
      document.getElementById('newUserEmail').value = '';
      document.getElementById('newUserPassword').value = '';
    } catch (err) {
      showToast('❌ ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '创建账号';
    }
  });

  // ================= 数据交互 =================
  async function loadCardsFromCloud() {
    setStatus('connecting', '加载中…');
    const { data, error } = await supabaseClient.from('cards').select('*').eq('is_deleted', false).order('updated_at', { ascending: true });
    if (error) { showToast('❌ 加载失败'); return; }
    noteGrid.querySelectorAll('.card.dynamic').forEach(c => c.remove());
    data.forEach(cardData => { const card = createDynamicCardElement(cardData); noteGrid.appendChild(card); });
    bindAllCopyElements();
  }

  async function upsertCardToCloud(cardData) {
    if (!currentUser || currentUser.isGuest) return;
    const { error } = await supabaseClient.from('cards').upsert({
      id: cardData.id, title: cardData.title, content: cardData.content, updated_by: currentUser.email, updated_at: new Date().toISOString()
    }, { onConflict: 'id' });
    if (error) showToast('⚠️ 保存失败: ' + error.message);
  }

  async function deleteCardFromCloud(cardId) {
    if (!currentUser || currentUser.isGuest) return;
    const { error } = await supabaseClient.from('cards').update({ is_deleted: true }).eq('id', cardId);
    if (error) showToast('⚠️ 删除失败');
  }

  function createDynamicCardElement(cardData) {
    const isReadOnly = !currentUser || currentUser.isGuest;
    const card = document.createElement('div');
    card.className = 'card dynamic';
    card.dataset.cardId = cardData.id;
    card.innerHTML = `
      <h2 style="display: flex; align-items: center; justify-content: space-between;">
        <span style="display: flex; align-items: center; gap: 0.4rem; flex: 1; min-width: 0;">
          <span class="icon" style="font-size: 1rem; opacity: 0.7;">📌</span>
          <span class="card-title-editable" ${isReadOnly ? '' : 'contenteditable="true"'} data-placeholder="点击编辑标题" style="font-size: 1.1rem; font-weight: 600; outline: none; flex: 1; border-bottom: 1px dashed transparent; transition: border-color 0.2s;"></span>
        </span>
        ${isReadOnly ? '' : '<button class="remove-card" title="删除此卡片">✕</button>'}
      </h2>
      <div class="card-content" style="display: flex; flex-direction: column; gap: 0.6rem;">
        <div class="editable-content" ${isReadOnly ? '' : 'contenteditable="true"'} data-placeholder="暂无内容"></div>
        <div class="hint" style="font-size:0.75rem; margin-top:0.2rem;">最后修改人: ${cardData.updated_by || '未知'}</div>
      </div>
    `;
    const contentEl = card.querySelector('.editable-content');
    const headerTitleEl = card.querySelector('.card-title-editable');
    contentEl.innerHTML = cardData.content || '';
    headerTitleEl.innerHTML = cardData.title || '无标题';
    if (!isReadOnly) {
      let saveTimer = null;
      const scheduleSave = () => {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { upsertCardToCloud({ id: cardData.id, title: headerTitleEl.innerHTML, content: contentEl.innerHTML }); }, 500);
      };
      headerTitleEl.addEventListener('input', scheduleSave);
      contentEl.addEventListener('input', scheduleSave);
      const removeBtn = card.querySelector('.remove-card');
      removeBtn?.addEventListener('click', (e) => { e.stopPropagation(); deleteCardFromCloud(cardData.id); });
    }
    return card;
  }

  // ================= 实时订阅 =================
  let realtimeChannel = null;
  function subscribeToChanges() {
    if (realtimeChannel) supabaseClient.removeChannel(realtimeChannel);
    setStatus('connecting', '连接中…');
        realtimeChannel = supabaseClient.channel('cards-realtime').on('postgres_changes', { event: '*', schema: 'public', table: 'cards' }, (payload) => {
      const { eventType, new: newRow } = payload;
      
      // 👇 新增：如果收到更新，并且发现是软删除状态，直接把前端的卡片滑出并移除
      if (eventType === 'UPDATE' && newRow.is_deleted) {
        const cardToRemove = document.querySelector(`[data-card-id="${newRow.id}"]`);
        if (cardToRemove) {
          cardToRemove.style.transition = 'opacity 0.15s ease, transform 0.15s ease';
          cardToRemove.style.opacity = '0';
          cardToRemove.style.transform = 'scale(0.98)';
          setTimeout(() => cardToRemove.remove(), 150);
        }
        return; // 结束
      }

      if (newRow && newRow.is_deleted) return;
      if (eventType === 'DELETE') return; 

      let existingCard = document.querySelector(`[data-card-id="${newRow.id}"]`);
      if (existingCard) {
        const contentEl = existingCard.querySelector('.editable-content');
        const headerTitleEl = existingCard.querySelector('.card-title-editable');
        const hintEl = existingCard.querySelector('.hint');
        if (headerTitleEl && document.activeElement !== headerTitleEl) headerTitleEl.innerHTML = newRow.title || '无标题';
        if (contentEl && document.activeElement !== contentEl) contentEl.innerHTML = newRow.content || '';
        if (hintEl) hintEl.textContent = `最后修改人: ${newRow.updated_by || '未知'}`;
      } else {
        const newCard = createDynamicCardElement({ id: newRow.id, title: newRow.title, content: newRow.content, updated_by: newRow.updated_by });
        noteGrid.appendChild(newCard);
        bindAllCopyElements();
      }
    }).subscribe((status) => {
      if (status === 'SUBSCRIBED') setStatus('connected', '已同步');
      else if (status === 'CHANNEL_ERROR') setStatus('error', '连接中断');
    });
  }

  // ================= 历史记录 =================
  document.getElementById('historyBtn').addEventListener('click', async () => {
    if (!currentUser || !currentUser.isAdmin) return;
    const modal = document.getElementById('historyModal');
    const list = document.getElementById('historyList');
    modal.style.display = 'flex';
    list.innerHTML = '加载中...';
    const { data, error } = await supabaseClient.from('card_history').select('*').order('changed_at', { ascending: false }).limit(100);
    if (error) { list.innerHTML = '❌ 获取历史失败（请检查 SQL 策略）'; return; }
    list.innerHTML = data.map(item => `
      <div class="history-item">
        <div class="meta">${new Date(item.changed_at).toLocaleString()} | 操作人: ${item.changed_by || '未知'} | 动作: ${item.action}</div>
        <strong>${item.title || '无标题'}</strong>
        <div style="color:var(--text-muted); margin-top:0.5rem; white-space:pre-wrap;">${item.content || '空内容'}</div>
      </div>
    `).join('');
  });
  document.getElementById('closeHistoryBtn').addEventListener('click', () => { document.getElementById('historyModal').style.display = 'none'; });

  // ================= 添加卡片 =================
  document.getElementById('addCardBtn').addEventListener('click', async () => {
    if (!currentUser || currentUser.isGuest) return;
    const newId = 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    await upsertCardToCloud({ id: newId, title: '新笔记', content: '' });
  });

  // ================= 复制功能 & 主题 =================
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    const textarea = document.createElement('textarea');
    textarea.value = text; textarea.style.position = 'fixed'; document.body.appendChild(textarea);
    textarea.select(); const success = document.execCommand('copy'); document.body.removeChild(textarea);
    return success;
  }

  function bindAllCopyElements() {
    document.querySelectorAll('code, .mono, pre').forEach(el => {
      if (el.dataset.bound) return; el.dataset.bound = 'true';
      el.addEventListener('click', async () => {
        const selection = window.getSelection();
        if (selection && selection.toString().length > 0) return;
        const text = (el.textContent || el.innerText).trim();
        if (!text) return;
        if (await copyText(text)) {
          el.classList.add('copied');
          showToast('✅ 已复制');
          setTimeout(() => el.classList.remove('copied'), 1200);
        }
      });
    });
  }

  document.getElementById('themeToggle').addEventListener('click', () => {
    const isDark = document.body.classList.toggle('dark');
    document.getElementById('themeIcon').textContent = isDark ? '☀️' : '🌙';
    document.getElementById('themeText').textContent = isDark ? '日间' : '夜间';
  });

  // ================= 启动 =================
  async function init() {
    await loadAdminList(); 
    checkSession();        
    bindAllCopyElements();
  }
  
  init();

})();