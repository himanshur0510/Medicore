export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDate(dateStr, includeTime = false) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '—';
  return includeTime
    ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : d.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export function showToast(message, type = 'info') {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3800);
}

export function setAlert(el, message, type = 'error') {
  if (!el) return;
  if (!message) {
    el.innerHTML = '';
    el.className = 'hidden';
    return;
  }
  el.className = `alert alert-${type}`;
  el.textContent = message;
}

export function renderLoading(el, message = 'Loading records...') {
  if (!el) return;
  el.innerHTML = `
    <div class="loading-state">
      <div class="spinner"></div>
      <span>${escapeHtml(message)}</span>
    </div>
  `;
}

export function renderEmpty(el, title, subtitle = '') {
  if (!el) return;
  el.innerHTML = `
    <div class="empty-state">
      <h4>${escapeHtml(title)}</h4>
      ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
    </div>
  `;
}

const ICONS = {
  dashboard: '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
  records: '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
  consult: '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
  qr: '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zm4 4h3v3h-3zm-4 0h3v3h-3z"/></svg>',
  profile: '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  logout: '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
};

const NAV_BY_ROLE = {
  patient: [
    { key: 'dashboard', label: 'Dashboard', href: '/pages/patient-dashboard.html', icon: 'dashboard' },
    { key: 'records', label: 'Medical History', href: '/pages/patient-records.html', icon: 'records' },
    { key: 'qr', label: 'My QR Code', href: '/pages/qr-code.html', icon: 'qr' },
    { key: 'profile', label: 'Profile', href: '/pages/profile.html', icon: 'profile' },
  ],
  doctor: [
    { key: 'dashboard', label: 'Dashboard', href: '/pages/doctor-dashboard.html', icon: 'dashboard' },
    { key: 'consultation', label: 'Consultations', href: '/pages/doctor-consultation.html', icon: 'consult' },
    { key: 'records', label: 'Patient Records', href: '/pages/patient-records.html', icon: 'records' },
    { key: 'qr', label: 'Verify Patient QR', href: '/pages/qr-code.html', icon: 'qr' },
    { key: 'profile', label: 'Profile', href: '/pages/profile.html', icon: 'profile' },
  ],
  admin: [
    { key: 'dashboard', label: 'Admin Overview', href: '/pages/admin-dashboard.html', icon: 'dashboard' },
    { key: 'profile', label: 'Profile', href: '/pages/profile.html', icon: 'profile' },
  ],
};

export function initDashboardShell(profile, activeKey, onLogout) {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const menuBtn = document.getElementById('menu-toggle');
  const userNameEl = document.getElementById('topbar-username');
  const userRoleEl = document.getElementById('topbar-role');
  const userAvatarEl = document.getElementById('topbar-avatar');

  if (userNameEl) userNameEl.textContent = profile.full_name || profile.username;
  if (userRoleEl) userRoleEl.textContent = profile.role;
  if (userAvatarEl) {
    const initials = (profile.full_name || profile.username || 'U')
      .split(' ')
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
    userAvatarEl.textContent = initials;
  }

  if (sidebar) {
    const items = NAV_BY_ROLE[profile.role] || [];
    sidebar.innerHTML = `
      <div class="sidebar-header">
        <a href="/index.html" class="brand-logo">Medi<span>Core</span></a>
      </div>
      <nav class="sidebar-nav">
        ${items
          .map(
            (item) => `
          <a href="${item.href}" class="nav-item ${item.key === activeKey ? 'active' : ''}">
            ${ICONS[item.icon] || ''}
            <span>${escapeHtml(item.label)}</span>
          </a>
        `
          )
          .join('')}
      </nav>
      <div class="sidebar-footer">
        <button id="logout-btn" class="nav-item" type="button">
          ${ICONS.logout}
          <span>Logout</span>
        </button>
      </div>
    `;

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn && onLogout) {
      logoutBtn.addEventListener('click', onLogout);
    }
  }

  if (menuBtn && sidebar && backdrop) {
    const toggle = () => {
      sidebar.classList.toggle('open');
      backdrop.classList.toggle('open');
    };
    menuBtn.addEventListener('click', toggle);
    backdrop.addEventListener('click', toggle);
  }
}
