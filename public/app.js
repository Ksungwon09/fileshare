(() => {
  const state = {
    items: [],
    filter: 'all',
    search: '',
    config: { maxFileSizeMb: 200, maxFilesPerItem: 20 },
    createFiles: [],
    unlockTarget: null,
    activeItem: null,
    unlockToken: null,
    isEditing: false,
    isMono: false,
    editRemoveIds: new Set(),
    editNewFiles: [],
  };

  const $ = (id) => document.getElementById(id);

  // Elements
  const itemsListEl = $('items-list');
  const itemCountEl = $('item-count-label');
  const listErrorEl = $('list-error');
  const emptyStateEl = $('empty-state');
  const emptyTitleEl = $('empty-title');
  const emptyDescEl = $('empty-desc');
  const searchInput = $('search-input');
  const btnRefresh = $('btn-refresh');
  const btnOpenCreate = $('btn-open-create');
  const btnEmptyCreate = $('btn-empty-create');

  // Create modal
  const modalCreate = $('modal-create');
  const createForm = $('create-form');
  const createTitleInput = $('create-title');
  const createContentInput = $('create-content');
  const createPasswordInput = $('create-password');
  const createDropzone = $('create-dropzone');
  const createFilesInput = $('create-files-input');
  const createFileList = $('create-file-list');
  const createFileLimit = $('create-file-limit');
  const createError = $('create-error');
  const createProgress = $('create-progress');
  const createProgressLabel = $('create-progress-label');
  const createProgressPct = $('create-progress-pct');
  const createProgressFill = $('create-progress-fill');
  const btnCreateSubmit = $('btn-create-submit');

  // Unlock modal
  const modalUnlock = $('modal-unlock');
  const unlockPanel = $('unlock-panel');
  const unlockForm = $('unlock-form');
  const unlockItemTitle = $('unlock-item-title');
  const unlockPasswordInput = $('unlock-password');
  const unlockError = $('unlock-error');
  const btnUnlockSubmit = $('btn-unlock-submit');

  // Detail modal
  const modalDetail = $('modal-detail');
  const detailModeLabel = $('detail-mode-label');
  const detailTitle = $('detail-title');
  const detailMeta = $('detail-meta');
  const detailViewMode = $('detail-view-mode');
  const detailError = $('detail-error');
  const detailTextSection = $('detail-text-section');
  const detailTextBody = $('detail-text-body');
  const detailFilesSection = $('detail-files-section');
  const detailFilesHeading = $('detail-files-heading');
  const detailImageStrip = $('detail-image-strip');
  const detailFileList = $('detail-file-list');
  const btnToggleMono = $('btn-toggle-mono');
  const btnCopyText = $('btn-copy-text');
  const btnEnterEdit = $('btn-enter-edit');
  const btnAskDelete = $('btn-ask-delete');
  const deleteConfirmBanner = $('delete-confirm-banner');
  const btnCancelDelete = $('btn-cancel-delete');
  const btnConfirmDelete = $('btn-confirm-delete');

  // Edit form
  const detailEditForm = $('detail-edit-form');
  const editTitleInput = $('edit-title');
  const editContentInput = $('edit-content');
  const editExistingWrap = $('edit-existing-files-wrap');
  const editExistingList = $('edit-existing-files');
  const editDropzone = $('edit-dropzone');
  const editFilesInput = $('edit-files-input');
  const editNewFileList = $('edit-new-file-list');
  const editNewPasswordInput = $('edit-new-password');
  const editError = $('edit-error');
  const editProgress = $('edit-progress');
  const editProgressLabel = $('edit-progress-label');
  const editProgressPct = $('edit-progress-pct');
  const editProgressFill = $('edit-progress-fill');
  const btnCancelEdit = $('btn-cancel-edit');
  const btnSaveEdit = $('btn-save-edit');

  // Preview modal
  const modalPreview = $('modal-preview');
  const previewFilename = $('preview-filename');
  const previewMeta = $('preview-meta');
  const previewDownloadLink = $('preview-download-link');
  const previewStage = $('preview-stage');

  const toastContainer = $('toast-container');

  // Utilities
  function showToast(message) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 2400);
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB'];
    let value = n / 1024;
    let idx = 0;
    while (value >= 1024 && idx < units.length - 1) {
      value /= 1024;
      idx += 1;
    }
    return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
  }

  function formatRelativeTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diffSec < 60) return '방금 전';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}분 전`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}시간 전`;
    if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}일 전`;
    const pad = (v) => String(v).padStart(2, '0');
    return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
  }

  function formatDateTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (v) => String(v).padStart(2, '0');
    return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function getFileExt(name) {
    const idx = String(name || '').lastIndexOf('.');
    if (idx <= 0 || idx === name.length - 1) return 'FILE';
    return name.slice(idx + 1).slice(0, 5).toUpperCase();
  }

  function getItemKind(item) {
    if (item.hasText && item.fileCount > 0) return 'mixed';
    if (item.fileCount > 0) return 'file';
    return 'text';
  }

  function showAlert(el, msg) {
    if (!msg) {
      el.textContent = '';
      el.classList.add('hidden');
      return;
    }
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function fileUrl(itemId, fileId, preview = false) {
    const params = new URLSearchParams({ token: state.unlockToken || '' });
    if (preview) params.set('preview', '1');
    return `/api/items/${encodeURIComponent(itemId)}/files/${encodeURIComponent(fileId)}?${params.toString()}`;
  }

  function renderTextWithLinks(container, text) {
    container.innerHTML = '';
    const urlRegex = /(https?:\/\/[^\s<>"']+)/g;
    let lastIndex = 0;
    let match;
    while ((match = urlRegex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        container.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }
      const url = match[0];
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = url;
      container.appendChild(a);
      lastIndex = match.index + url.length;
    }
    if (lastIndex < text.length) {
      container.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
  }

  // Modal helpers
  function openModal(modal) {
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
    if (modal === modalDetail) {
      state.activeItem = null;
      state.unlockToken = null;
      state.isEditing = false;
      state.editRemoveIds.clear();
      state.editNewFiles = [];
      deleteConfirmBanner.classList.add('hidden');
    }
    if (modal === modalPreview) {
      previewStage.innerHTML = '';
    }
    const anyOpen = [modalCreate, modalUnlock, modalDetail, modalPreview].some(
      (m) => !m.classList.contains('hidden')
    );
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  // Fetch config & items
  async function loadConfig() {
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        state.config = await res.json();
        createFileLimit.textContent = `(선택 · 개당 최대 ${state.config.maxFileSizeMb}MB, 최대 ${state.config.maxFilesPerItem}개)`;
      }
    } catch {
      // keep defaults
    }
  }

  async function loadItems() {
    showAlert(listErrorEl, '');
    try {
      const res = await fetch('/api/items', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '목록을 불러오지 못했습니다.');
      state.items = Array.isArray(data.items) ? data.items : [];
      renderItemsList();
    } catch (err) {
      showAlert(listErrorEl, err.message || '목록을 불러오는 중 오류가 발생했습니다.');
      itemCountEl.textContent = '불러오기 실패';
    }
  }

  function renderItemsList() {
    const query = state.search.trim().toLowerCase();
    const filtered = state.items.filter((item) => {
      if (state.filter !== 'all' && getItemKind(item) !== state.filter) return false;
      if (query && !item.title.toLowerCase().includes(query)) return false;
      return true;
    });

    itemCountEl.textContent =
      filtered.length === state.items.length
        ? `전체 ${state.items.length}개`
        : `${filtered.length}개 표시 (전체 ${state.items.length}개)`;

    itemsListEl.innerHTML = '';

    if (filtered.length === 0) {
      emptyStateEl.classList.remove('hidden');
      if (state.items.length === 0) {
        emptyTitleEl.textContent = '아직 올라온 공유 항목이 없습니다';
        emptyDescEl.textContent = '파일이나 텍스트를 올리고 비밀번호를 설정하면 목록에 바로 표시됩니다.';
        btnEmptyCreate.classList.remove('hidden');
      } else {
        emptyTitleEl.textContent = '조건에 맞는 항목이 없습니다';
        emptyDescEl.textContent = '검색어나 필터를 변경해 보세요.';
        btnEmptyCreate.classList.add('hidden');
      }
      return;
    }

    emptyStateEl.classList.add('hidden');

    const frag = document.createDocumentFragment();
    for (const item of filtered) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'item-row';
      btn.dataset.itemId = item.id;

      const kind = getItemKind(item);
      let badgeText = '텍스트';
      if (kind === 'file') badgeText = `파일 ${item.fileCount}개`;
      if (kind === 'mixed') badgeText = `텍스트 · 파일 ${item.fileCount}개`;

      const mainDiv = document.createElement('div');
      mainDiv.className = 'item-row-main';

      const lockDiv = document.createElement('div');
      lockDiv.className = 'item-lock-badge';
      lockDiv.setAttribute('aria-hidden', 'true');
      lockDiv.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>';

      const textCol = document.createElement('div');
      textCol.className = 'item-text-col';

      const titleDiv = document.createElement('div');
      titleDiv.className = 'item-title';
      titleDiv.textContent = item.title;

      const subDiv = document.createElement('div');
      subDiv.className = 'item-sub';

      const chip = document.createElement('span');
      chip.className = `type-chip${item.fileCount > 0 ? ' has-file' : ''}`;
      chip.textContent = badgeText;
      subDiv.appendChild(chip);

      if (item.totalSize > 0) {
        const sizeSpan = document.createElement('span');
        sizeSpan.className = 'mono';
        sizeSpan.textContent = formatBytes(item.totalSize);
        subDiv.appendChild(sizeSpan);
      }

      const relSpan = document.createElement('span');
      relSpan.textContent = formatRelativeTime(item.updatedAt || item.createdAt);
      subDiv.appendChild(relSpan);

      textCol.appendChild(titleDiv);
      textCol.appendChild(subDiv);
      mainDiv.appendChild(lockDiv);
      mainDiv.appendChild(textCol);

      const rightDiv = document.createElement('div');
      rightDiv.className = 'item-row-right';

      const timeSpan = document.createElement('span');
      timeSpan.className = 'item-time';
      timeSpan.textContent = formatDateTime(item.updatedAt || item.createdAt);
      rightDiv.appendChild(timeSpan);

      const chevron = document.createElement('span');
      chevron.className = 'item-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      chevron.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>';
      rightDiv.appendChild(chevron);

      btn.appendChild(mainDiv);
      btn.appendChild(rightDiv);

      btn.addEventListener('click', () => openUnlockModal(item));
      frag.appendChild(btn);
    }

    itemsListEl.appendChild(frag);
  }

  // Upload with progress via XHR
  function uploadFormData(method, url, formData, headers, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      Object.entries(headers || {}).forEach(([k, v]) => {
        if (v) xhr.setRequestHeader(k, v);
      });

      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable && typeof onProgress === 'function') {
          const pct = Math.min(100, Math.round((e.loaded / e.total) * 100));
          onProgress(pct, e.loaded, e.total);
        }
      });

      xhr.addEventListener('load', () => {
        let data = {};
        try {
          data = JSON.parse(xhr.responseText || '{}');
        } catch {
          data = {};
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          reject(new Error(data.error || `요청 처리에 실패했습니다. (HTTP ${xhr.status})`));
        }
      });

      xhr.addEventListener('error', () => {
        reject(new Error('네트워크 오류가 발생했습니다.'));
      });

      xhr.send(formData);
    });
  }

  // Queued files helper
  function renderQueuedFiles(listEl, filesArr, onRemove) {
    listEl.innerHTML = '';
    filesArr.forEach((file, index) => {
      const li = document.createElement('li');
      li.className = 'queued-file-item';

      const info = document.createElement('div');
      info.className = 'file-row-info';

      const badge = document.createElement('span');
      badge.className = 'ext-badge';
      badge.textContent = getFileExt(file.name);

      const wrap = document.createElement('div');
      wrap.className = 'file-name-wrap';

      const name = document.createElement('div');
      name.className = 'file-name';
      name.textContent = file.name;

      const size = document.createElement('div');
      size.className = 'file-size';
      size.textContent = formatBytes(file.size);

      wrap.appendChild(name);
      wrap.appendChild(size);
      info.appendChild(badge);
      info.appendChild(wrap);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-ghost btn-sm';
      removeBtn.textContent = '제거';
      removeBtn.addEventListener('click', () => onRemove(index));

      li.appendChild(info);
      li.appendChild(removeBtn);
      listEl.appendChild(li);
    });
  }

  function addFilesToQueue(targetArr, incomingFiles, maxCount, errorEl) {
    showAlert(errorEl, '');
    const maxBytes = state.config.maxFileSizeMb * 1024 * 1024;
    for (const file of Array.from(incomingFiles || [])) {
      if (targetArr.length >= maxCount) {
        showAlert(errorEl, `파일은 최대 ${maxCount}개까지 첨부할 수 있습니다.`);
        break;
      }
      if (file.size > maxBytes) {
        showAlert(errorEl, `'${file.name}' 파일이 최대 크기(${state.config.maxFileSizeMb}MB)를 초과합니다.`);
        continue;
      }
      targetArr.push(file);
    }
  }

  function setupDropzone(dropzoneEl, inputEl, onFilesAdded) {
    dropzoneEl.addEventListener('click', () => inputEl.click());
    dropzoneEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        inputEl.click();
      }
    });
    inputEl.addEventListener('change', () => {
      if (inputEl.files?.length) {
        onFilesAdded(inputEl.files);
        inputEl.value = '';
      }
    });

    ['dragenter', 'dragover'].forEach((evt) => {
      dropzoneEl.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzoneEl.classList.add('dragover');
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      dropzoneEl.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzoneEl.classList.remove('dragover');
      });
    });

    dropzoneEl.addEventListener('drop', (e) => {
      if (e.dataTransfer?.files?.length) {
        onFilesAdded(e.dataTransfer.files);
      }
    });
  }

  // Create Modal
  function openCreateModal() {
    createForm.reset();
    state.createFiles = [];
    renderCreateFiles();
    showAlert(createError, '');
    createProgress.classList.add('hidden');
    btnCreateSubmit.disabled = false;
    btnCreateSubmit.textContent = '올리기';
    createPasswordInput.type = 'password';
    openModal(modalCreate);
    setTimeout(() => createTitleInput.focus(), 40);
  }

  function renderCreateFiles() {
    renderQueuedFiles(createFileList, state.createFiles, (idx) => {
      state.createFiles.splice(idx, 1);
      renderCreateFiles();
    });
  }

  setupDropzone(createDropzone, createFilesInput, (files) => {
    addFilesToQueue(state.createFiles, files, state.config.maxFilesPerItem, createError);
    renderCreateFiles();
  });

  // Paste files/images when create or edit modal is open
  document.addEventListener('paste', (e) => {
    const pastedFiles = e.clipboardData?.files;
    if (!pastedFiles || pastedFiles.length === 0) return;

    if (!modalCreate.classList.contains('hidden')) {
      addFilesToQueue(state.createFiles, pastedFiles, state.config.maxFilesPerItem, createError);
      renderCreateFiles();
      showToast(`클립보드 파일 ${pastedFiles.length}개를 추가했습니다.`);
    } else if (!modalDetail.classList.contains('hidden') && state.isEditing) {
      const existingKept = (state.activeItem?.files || []).filter(
        (f) => !state.editRemoveIds.has(f.id)
      ).length;
      const room = Math.max(0, state.config.maxFilesPerItem - existingKept);
      addFilesToQueue(state.editNewFiles, pastedFiles, room, editError);
      renderEditNewFiles();
      showToast(`클립보드 파일 ${pastedFiles.length}개를 추가했습니다.`);
    }
  });

  createForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAlert(createError, '');

    const title = createTitleInput.value.trim();
    const content = createContentInput.value;
    const password = createPasswordInput.value;

    if (!content.trim() && state.createFiles.length === 0) {
      showAlert(createError, '텍스트 또는 파일을 하나 이상 입력해 주세요.');
      return;
    }
    if (!password) {
      showAlert(createError, '비밀번호를 입력해 주세요.');
      createPasswordInput.focus();
      return;
    }

    const fd = new FormData();
    fd.append('title', title);
    fd.append('content', content);
    fd.append('password', password);
    state.createFiles.forEach((file) => fd.append('files', file, file.name));

    btnCreateSubmit.disabled = true;
    btnCreateSubmit.textContent = '올리는 중...';
    createProgress.classList.remove('hidden');
    createProgressFill.style.width = '0%';
    createProgressPct.textContent = '0%';
    createProgressLabel.textContent = state.createFiles.length > 0 ? '파일 업로드 중...' : '저장 중...';

    try {
      await uploadFormData('POST', '/api/items', fd, {}, (pct) => {
        createProgressFill.style.width = `${pct}%`;
        createProgressPct.textContent = `${pct}%`;
        if (pct >= 100) createProgressLabel.textContent = '서버에서 처리 중...';
      });

      closeModal(modalCreate);
      showToast('새 공유 항목이 등록되었습니다.');
      await loadItems();
    } catch (err) {
      showAlert(createError, err.message);
    } finally {
      btnCreateSubmit.disabled = false;
      btnCreateSubmit.textContent = '올리기';
      createProgress.classList.add('hidden');
    }
  });

  // Unlock Modal
  function openUnlockModal(item) {
    state.unlockTarget = item;
    unlockItemTitle.textContent = item.title;
    unlockPasswordInput.value = '';
    unlockPasswordInput.type = 'password';
    showAlert(unlockError, '');
    btnUnlockSubmit.disabled = false;
    btnUnlockSubmit.textContent = '열기';
    openModal(modalUnlock);
    setTimeout(() => unlockPasswordInput.focus(), 40);
  }

  unlockForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.unlockTarget) return;
    showAlert(unlockError, '');

    const password = unlockPasswordInput.value;
    if (!password) {
      showAlert(unlockError, '비밀번호를 입력해 주세요.');
      unlockPasswordInput.focus();
      return;
    }

    btnUnlockSubmit.disabled = true;
    btnUnlockSubmit.textContent = '확인 중...';

    try {
      const res = await fetch(`/api/items/${encodeURIComponent(state.unlockTarget.id)}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        unlockPanel.classList.remove('shake');
        void unlockPanel.offsetWidth;
        unlockPanel.classList.add('shake');
        showAlert(unlockError, data.error || '비밀번호가 일치하지 않습니다.');
        unlockPasswordInput.select();
        return;
      }

      closeModal(modalUnlock);
      openDetailModal(data.item, data.unlockToken);
    } catch {
      showAlert(unlockError, '서버와 통신할 수 없습니다.');
    } finally {
      btnUnlockSubmit.disabled = false;
      btnUnlockSubmit.textContent = '열기';
    }
  });

  // Detail Modal (View + Edit + Delete)
  function openDetailModal(item, unlockToken) {
    state.activeItem = item;
    state.unlockToken = unlockToken;
    state.isEditing = false;
    state.editRemoveIds.clear();
    state.editNewFiles = [];
    renderDetailView();
    openModal(modalDetail);
  }

  function renderDetailView() {
    const item = state.activeItem;
    if (!item) return;

    state.isEditing = false;
    detailModeLabel.textContent = '잠금 해제됨';
    detailTitle.textContent = item.title;
    const updatedPart =
      item.updatedAt && item.updatedAt !== item.createdAt
        ? ` · 수정 ${formatDateTime(item.updatedAt)}`
        : '';
    detailMeta.textContent = `등록 ${formatDateTime(item.createdAt)}${updatedPart}`;

    detailViewMode.classList.remove('hidden');
    detailEditForm.classList.add('hidden');
    deleteConfirmBanner.classList.add('hidden');
    showAlert(detailError, '');

    // Text section
    if (item.content && item.content.trim().length > 0) {
      detailTextSection.classList.remove('hidden');
      detailTextBody.classList.toggle('is-mono', state.isMono);
      btnToggleMono.classList.toggle('active', state.isMono);
      renderTextWithLinks(detailTextBody, item.content);
    } else {
      detailTextSection.classList.add('hidden');
    }

    // Files section
    const files = Array.isArray(item.files) ? item.files : [];
    if (files.length > 0) {
      detailFilesSection.classList.remove('hidden');
      detailFilesHeading.textContent = `첨부 파일 (${files.length}개 · ${formatBytes(item.totalSize)})`;

      // Image thumbnail strip
      const images = files.filter((f) => f.previewable && String(f.mimeType).startsWith('image/'));
      detailImageStrip.innerHTML = '';
      if (images.length > 0) {
        detailImageStrip.classList.remove('hidden');
        images.forEach((imgFile) => {
          const thumbBtn = document.createElement('button');
          thumbBtn.type = 'button';
          thumbBtn.className = 'image-thumb-btn';
          thumbBtn.title = `${imgFile.name} 미리보기`;
          const img = document.createElement('img');
          img.src = fileUrl(item.id, imgFile.id, true);
          img.alt = imgFile.name;
          img.loading = 'lazy';
          thumbBtn.appendChild(img);
          thumbBtn.addEventListener('click', () => openPreviewModal(item.id, imgFile));
          detailImageStrip.appendChild(thumbBtn);
        });
      } else {
        detailImageStrip.classList.add('hidden');
      }

      // File rows
      detailFileList.innerHTML = '';
      files.forEach((file) => {
        const li = document.createElement('li');
        li.className = 'file-row';

        const info = document.createElement('div');
        info.className = 'file-row-info';

        const badge = document.createElement('span');
        badge.className = 'ext-badge';
        badge.textContent = getFileExt(file.name);

        const wrap = document.createElement('div');
        wrap.className = 'file-name-wrap';

        const name = document.createElement('div');
        name.className = 'file-name';
        name.textContent = file.name;
        name.title = file.name;

        const size = document.createElement('div');
        size.className = 'file-size';
        size.textContent = formatBytes(file.size);

        wrap.appendChild(name);
        wrap.appendChild(size);
        info.appendChild(badge);
        info.appendChild(wrap);

        const actions = document.createElement('div');
        actions.className = 'file-row-actions';

        if (file.previewable) {
          const prevBtn = document.createElement('button');
          prevBtn.type = 'button';
          prevBtn.className = 'btn btn-ghost btn-sm';
          prevBtn.textContent = '미리보기';
          prevBtn.addEventListener('click', () => openPreviewModal(item.id, file));
          actions.appendChild(prevBtn);
        }

        const dlLink = document.createElement('a');
        dlLink.className = 'btn btn-secondary btn-sm';
        dlLink.href = fileUrl(item.id, file.id, false);
        dlLink.download = file.name;
        dlLink.textContent = '다운로드';
        actions.appendChild(dlLink);

        li.appendChild(info);
        li.appendChild(actions);
        detailFileList.appendChild(li);
      });
    } else {
      detailFilesSection.classList.add('hidden');
    }
  }

  btnToggleMono.addEventListener('click', () => {
    state.isMono = !state.isMono;
    detailTextBody.classList.toggle('is-mono', state.isMono);
    btnToggleMono.classList.toggle('active', state.isMono);
  });

  btnCopyText.addEventListener('click', async () => {
    const text = state.activeItem?.content || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast('텍스트를 클립보드에 복사했습니다.');
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
      showToast('텍스트를 클립보드에 복사했습니다.');
    }
  });

  // Delete flow
  btnAskDelete.addEventListener('click', () => {
    deleteConfirmBanner.classList.remove('hidden');
  });

  btnCancelDelete.addEventListener('click', () => {
    deleteConfirmBanner.classList.add('hidden');
  });

  btnConfirmDelete.addEventListener('click', async () => {
    if (!state.activeItem) return;
    btnConfirmDelete.disabled = true;
    btnConfirmDelete.textContent = '삭제 중...';
    showAlert(detailError, '');

    try {
      const res = await fetch(`/api/items/${encodeURIComponent(state.activeItem.id)}`, {
        method: 'DELETE',
        headers: { 'X-Unlock-Token': state.unlockToken || '' },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '삭제에 실패했습니다.');

      closeModal(modalDetail);
      showToast('항목과 첨부 파일을 삭제했습니다.');
      await loadItems();
    } catch (err) {
      showAlert(detailError, err.message);
    } finally {
      btnConfirmDelete.disabled = false;
      btnConfirmDelete.textContent = '영구 삭제';
    }
  });

  // Edit flow
  function enterEditMode() {
    const item = state.activeItem;
    if (!item) return;

    state.isEditing = true;
    state.editRemoveIds.clear();
    state.editNewFiles = [];

    detailModeLabel.textContent = '수정 중';
    detailViewMode.classList.add('hidden');
    detailEditForm.classList.remove('hidden');
    showAlert(editError, '');
    editProgress.classList.add('hidden');

    editTitleInput.value = item.title || '';
    editContentInput.value = item.content || '';
    editNewPasswordInput.value = '';
    editNewPasswordInput.type = 'password';

    renderEditExistingFiles();
    renderEditNewFiles();
    setTimeout(() => editTitleInput.focus(), 30);
  }

  function renderEditExistingFiles() {
    const files = state.activeItem?.files || [];
    editExistingList.innerHTML = '';
    if (files.length === 0) {
      editExistingWrap.classList.add('hidden');
      return;
    }
    editExistingWrap.classList.remove('hidden');

    files.forEach((file) => {
      const marked = state.editRemoveIds.has(file.id);
      const li = document.createElement('li');
      li.className = `edit-file-row${marked ? ' marked-remove' : ''}`;

      const info = document.createElement('div');
      info.className = 'file-row-info';

      const badge = document.createElement('span');
      badge.className = 'ext-badge';
      badge.textContent = getFileExt(file.name);

      const wrap = document.createElement('div');
      wrap.className = 'file-name-wrap';

      const name = document.createElement('div');
      name.className = 'file-name';
      name.textContent = file.name;

      const size = document.createElement('div');
      size.className = 'file-size';
      size.textContent = marked ? `${formatBytes(file.size)} · 저장 시 삭제됨` : formatBytes(file.size);

      wrap.appendChild(name);
      wrap.appendChild(size);
      info.appendChild(badge);
      info.appendChild(wrap);

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = marked ? 'btn btn-secondary btn-sm' : 'btn btn-danger-ghost btn-sm';
      toggleBtn.textContent = marked ? '복구' : '삭제';
      toggleBtn.addEventListener('click', () => {
        if (state.editRemoveIds.has(file.id)) state.editRemoveIds.delete(file.id);
        else state.editRemoveIds.add(file.id);
        renderEditExistingFiles();
      });

      li.appendChild(info);
      li.appendChild(toggleBtn);
      editExistingList.appendChild(li);
    });
  }

  function renderEditNewFiles() {
    renderQueuedFiles(editNewFileList, state.editNewFiles, (idx) => {
      state.editNewFiles.splice(idx, 1);
      renderEditNewFiles();
    });
  }

  setupDropzone(editDropzone, editFilesInput, (files) => {
    const existingKept = (state.activeItem?.files || []).filter(
      (f) => !state.editRemoveIds.has(f.id)
    ).length;
    const room = Math.max(0, state.config.maxFilesPerItem - existingKept);
    addFilesToQueue(state.editNewFiles, files, room, editError);
    renderEditNewFiles();
  });

  btnEnterEdit.addEventListener('click', enterEditMode);
  btnCancelEdit.addEventListener('click', renderDetailView);

  detailEditForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.activeItem) return;
    showAlert(editError, '');

    const title = editTitleInput.value.trim();
    const content = editContentInput.value;
    const newPassword = editNewPasswordInput.value;
    const remainingFilesCount =
      (state.activeItem.files || []).filter((f) => !state.editRemoveIds.has(f.id)).length +
      state.editNewFiles.length;

    if (!title) {
      showAlert(editError, '제목을 입력해 주세요.');
      editTitleInput.focus();
      return;
    }
    if (!content.trim() && remainingFilesCount === 0) {
      showAlert(editError, '텍스트 또는 파일이 하나 이상 남아 있어야 합니다.');
      return;
    }

    const fd = new FormData();
    fd.append('title', title);
    fd.append('content', content);
    if (newPassword) fd.append('newPassword', newPassword);
    if (state.editRemoveIds.size > 0) {
      fd.append('removeFileIds', JSON.stringify(Array.from(state.editRemoveIds)));
    }
    state.editNewFiles.forEach((file) => fd.append('files', file, file.name));

    btnSaveEdit.disabled = true;
    btnSaveEdit.textContent = '저장 중...';
    editProgress.classList.remove('hidden');
    editProgressFill.style.width = '0%';
    editProgressPct.textContent = '0%';
    editProgressLabel.textContent = state.editNewFiles.length > 0 ? '파일 업로드 및 저장 중...' : '저장 중...';

    try {
      const data = await uploadFormData(
        'PUT',
        `/api/items/${encodeURIComponent(state.activeItem.id)}`,
        fd,
        { 'X-Unlock-Token': state.unlockToken || '' },
        (pct) => {
          editProgressFill.style.width = `${pct}%`;
          editProgressPct.textContent = `${pct}%`;
        }
      );

      state.activeItem = data.item;
      state.unlockToken = data.unlockToken;
      renderDetailView();
      showToast(newPassword ? '수정 및 비밀번호 변경을 저장했습니다.' : '변경 사항을 저장했습니다.');
      await loadItems();
    } catch (err) {
      showAlert(editError, err.message);
    } finally {
      btnSaveEdit.disabled = false;
      btnSaveEdit.textContent = '변경 저장';
      editProgress.classList.add('hidden');
    }
  });

  // Preview Modal
  async function openPreviewModal(itemId, file) {
    previewFilename.textContent = file.name;
    previewMeta.textContent = `${file.mimeType} · ${formatBytes(file.size)}`;
    previewDownloadLink.href = fileUrl(itemId, file.id, false);
    previewDownloadLink.download = file.name;
    previewStage.innerHTML = '';

    const src = fileUrl(itemId, file.id, true);
    const mime = String(file.mimeType || '').toLowerCase();

    if (mime.startsWith('image/')) {
      const img = document.createElement('img');
      img.src = src;
      img.alt = file.name;
      previewStage.appendChild(img);
    } else if (mime.startsWith('video/')) {
      const video = document.createElement('video');
      video.src = src;
      video.controls = true;
      video.autoplay = false;
      previewStage.appendChild(video);
    } else if (mime.startsWith('audio/')) {
      const audio = document.createElement('audio');
      audio.src = src;
      audio.controls = true;
      previewStage.appendChild(audio);
    } else if (mime === 'application/pdf') {
      const iframe = document.createElement('iframe');
      iframe.src = src;
      iframe.title = file.name;
      previewStage.appendChild(iframe);
    } else if (mime.startsWith('text/plain')) {
      const pre = document.createElement('pre');
      pre.textContent = '불러오는 중...';
      previewStage.appendChild(pre);
      fetch(src)
        .then((r) => r.text())
        .then((t) => {
          pre.textContent = t;
        })
        .catch(() => {
          pre.textContent = '미리보기를 불러오지 못했습니다. 다운로드해서 확인해 주세요.';
        });
    }

    openModal(modalPreview);
  }

  // Event bindings
  btnOpenCreate.addEventListener('click', openCreateModal);
  btnEmptyCreate.addEventListener('click', openCreateModal);
  btnRefresh.addEventListener('click', () => {
    loadItems();
    showToast('목록을 새로고침했습니다.');
  });

  searchInput.addEventListener('input', () => {
    state.search = searchInput.value;
    renderItemsList();
  });

  document.querySelectorAll('.filter-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.filter-tab').forEach((t) => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      state.filter = tab.dataset.filter || 'all';
      renderItemsList();
    });
  });

  // Password visibility toggles
  document.querySelectorAll('[data-toggle-pw]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = $(btn.dataset.togglePw);
      if (!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.textContent = showing ? '보기' : '숨김';
    });
  });

  // Modal close buttons & backdrop click
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const modal = $(btn.dataset.close);
      if (modal) closeModal(modal);
    });
  });

  [modalCreate, modalUnlock, modalDetail, modalPreview].forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal(modal);
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!modalPreview.classList.contains('hidden')) return closeModal(modalPreview);
    if (!modalUnlock.classList.contains('hidden')) return closeModal(modalUnlock);
    if (!modalCreate.classList.contains('hidden')) return closeModal(modalCreate);
    if (!modalDetail.classList.contains('hidden')) {
      if (state.isEditing) return renderDetailView();
      return closeModal(modalDetail);
    }
  });

  // Boot
  loadConfig();
  loadItems();
})();
