import { supabase } from './supabase.js';
import { requireAuth, logoutUser } from './auth.js';
import { initDashboardShell, escapeHtml, formatDate, renderLoading, renderEmpty, showToast } from './ui.js';

let allDoctors = [];
let allPatients = [];
let allAssignments = [];

async function loadStats() {
  const { data, error } = await supabase.rpc('admin_get_stats');
  if (error) throw error;
  document.getElementById('stat-total-patients').textContent = data.total_patients ?? 0;
  document.getElementById('stat-total-doctors').textContent = data.total_doctors ?? 0;
  document.getElementById('stat-verified-doctors').textContent = data.verified_doctors ?? 0;
  document.getElementById('stat-pending-doctors').textContent = data.pending_doctors ?? 0;
  document.getElementById('stat-total-consultations').textContent = data.total_consultations ?? 0;
}

function renderDoctorsTable(list) {
  const container = document.getElementById('admin-doctors-list');
  if (!list || list.length === 0) {
    renderEmpty(container, 'No doctors found', 'No doctor accounts match your search.');
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Doctor ID</th>
            <th>Name &amp; Email</th>
            <th>Category &amp; Specialisation</th>
            <th>License</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map((d) => {
              const badgeClass =
                d.verification_status === 'verified'
                  ? 'badge-success'
                  : d.verification_status === 'rejected'
                    ? 'badge-danger'
                    : 'badge-warning';
              return `
                <tr>
                  <td><span class="badge badge-navy">${escapeHtml(d.doctor_id)}</span></td>
                  <td>
                    <strong>${escapeHtml(d.profiles?.full_name || 'Doctor')}</strong><br/>
                    <small style="color: var(--text-muted);">${escapeHtml(d.profiles?.email || '')}</small>
                  </td>
                  <td>
                    <strong>${escapeHtml(d.doctor_category)}</strong><br/>
                    <small style="color: var(--text-muted);">${escapeHtml(d.qualification)} &bull; ${escapeHtml(d.specialisation)}</small>
                  </td>
                  <td>${escapeHtml(d.medical_license)}</td>
                  <td><span class="badge ${badgeClass}">${escapeHtml(d.verification_status)}</span></td>
                  <td>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                      ${
                        d.verification_status !== 'verified'
                          ? `<button class="btn btn-success btn-sm" data-action="verify" data-id="${d.id}">Approve</button>`
                          : ''
                      }
                      ${
                        d.verification_status !== 'rejected'
                          ? `<button class="btn btn-danger btn-sm" data-action="reject" data-id="${d.id}">Reject</button>`
                          : ''
                      }
                    </div>
                  </td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  container.querySelectorAll('button[data-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const newStatus = btn.dataset.action === 'verify' ? 'verified' : 'rejected';
      btn.disabled = true;
      try {
        const { error } = await supabase
          .from('doctors')
          .update({ verification_status: newStatus })
          .eq('id', id);
        if (error) throw error;
        showToast(`Doctor status updated to ${newStatus}`, 'success');
        await refreshAll();
      } catch (err) {
        showToast(err.message || 'Failed to update doctor status', 'error');
        btn.disabled = false;
      }
    });
  });
}

function renderPatientsTable(list) {
  const container = document.getElementById('admin-patients-list');
  if (!list || list.length === 0) {
    renderEmpty(container, 'No patients found', 'No patient records match your search.');
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Patient ID</th>
            <th>Full Name &amp; Email</th>
            <th>DOB / Gender</th>
            <th>Blood Group</th>
            <th>Phone</th>
            <th>Emergency Contact</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map(
              (p) => `
            <tr>
              <td><span class="badge badge-cyan">${escapeHtml(p.patient_id)}</span></td>
              <td>
                <strong>${escapeHtml(p.profiles?.full_name || 'Patient')}</strong><br/>
                <small style="color: var(--text-muted);">${escapeHtml(p.profiles?.email || '')}</small>
              </td>
              <td>${formatDate(p.date_of_birth)} &bull; ${escapeHtml(p.gender || '—')}</td>
              <td>${escapeHtml(p.blood_group || '—')}</td>
              <td>${escapeHtml(p.phone || '—')}</td>
              <td>${escapeHtml(p.emergency_contact || '—')}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function populateAccessSelectors() {
  const docSelect = document.getElementById('assign-doctor-select');
  const patSelect = document.getElementById('assign-patient-select');

  const verifiedDocs = allDoctors.filter((d) => d.verification_status === 'verified');
  docSelect.innerHTML = verifiedDocs.length
    ? verifiedDocs
        .map(
          (d) =>
            `<option value="${d.id}">${escapeHtml(d.doctor_id)} – ${escapeHtml(d.profiles?.full_name)} (${escapeHtml(d.specialisation)})</option>`
        )
        .join('')
    : '<option value="">No verified doctors available</option>';

  patSelect.innerHTML = allPatients.length
    ? allPatients
        .map(
          (p) =>
            `<option value="${p.id}">${escapeHtml(p.patient_id)} – ${escapeHtml(p.profiles?.full_name)}</option>`
        )
        .join('')
    : '<option value="">No patients available</option>';
}

function renderAssignments() {
  const container = document.getElementById('admin-assignments-list');
  if (!allAssignments || allAssignments.length === 0) {
    renderEmpty(container, 'No active doctor-patient assignments', 'Use the form above to authorise a verified doctor for a patient.');
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Doctor</th>
            <th>Patient</th>
            <th>Assigned On</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${allAssignments
            .map(
              (a) => `
            <tr>
              <td>
                <strong>${escapeHtml(a.doctors?.profiles?.full_name || 'Doctor')}</strong>
                <small style="color: var(--text-muted);">(${escapeHtml(a.doctors?.doctor_id || '')})</small>
              </td>
              <td>
                <strong>${escapeHtml(a.patients?.profiles?.full_name || 'Patient')}</strong>
                <small style="color: var(--text-muted);">(${escapeHtml(a.patients?.patient_id || '')})</small>
              </td>
              <td>${formatDate(a.created_at)}</td>
              <td>
                <button class="btn btn-danger btn-sm" data-revoke="${a.id}">Revoke</button>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  container.querySelectorAll('button[data-revoke]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const { error } = await supabase
          .from('doctor_patient_access')
          .delete()
          .eq('id', btn.dataset.revoke);
        if (error) throw error;
        showToast('Access revoked', 'success');
        await refreshAll();
      } catch (err) {
        showToast(err.message || 'Failed to revoke access', 'error');
        btn.disabled = false;
      }
    });
  });
}

async function refreshAll() {
  const [
    ,
    { data: docs, error: dErr },
    { data: pats, error: pErr },
    { data: assigns, error: aErr },
  ] = await Promise.all([
    loadStats(),
    supabase.from('doctors').select('*, profiles(full_name, email)').order('created_at', { ascending: false }),
    supabase.from('patients').select('*, profiles(full_name, email)').order('created_at', { ascending: false }),
    supabase
      .from('doctor_patient_access')
      .select('id, created_at, doctors(doctor_id, profiles(full_name)), patients(patient_id, profiles(full_name))')
      .order('created_at', { ascending: false }),
  ]);

  if (dErr) throw dErr;
  if (pErr) throw pErr;
  if (aErr) throw aErr;

  allDoctors = docs || [];
  allPatients = pats || [];
  allAssignments = assigns || [];

  renderDoctorsTable(allDoctors);
  renderPatientsTable(allPatients);
  populateAccessSelectors();
  renderAssignments();
}

async function initAdminDashboard() {
  const profile = await requireAuth(['admin']);
  if (!profile) return;

  initDashboardShell(profile, 'dashboard', logoutUser);

  renderLoading(document.getElementById('admin-doctors-list'), 'Loading doctors...');
  renderLoading(document.getElementById('admin-patients-list'), 'Loading patients...');
  renderLoading(document.getElementById('admin-assignments-list'), 'Loading access assignments...');

  try {
    await refreshAll();
  } catch (err) {
    showToast(err.message || 'Failed to load admin dashboard', 'error');
  }

  document.getElementById('doctor-search-input')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    renderDoctorsTable(
      allDoctors.filter(
        (d) =>
          d.doctor_id.toLowerCase().includes(q) ||
          (d.profiles?.full_name || '').toLowerCase().includes(q) ||
          d.specialisation.toLowerCase().includes(q)
      )
    );
  });

  document.getElementById('patient-search-input')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    renderPatientsTable(
      allPatients.filter(
        (p) =>
          p.patient_id.toLowerCase().includes(q) ||
          (p.profiles?.full_name || '').toLowerCase().includes(q)
      )
    );
  });

  document.getElementById('assign-access-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const doctor_id = document.getElementById('assign-doctor-select').value;
    const patient_id = document.getElementById('assign-patient-select').value;
    if (!doctor_id || !patient_id) {
      showToast('Select both a verified doctor and a patient.', 'error');
      return;
    }

    try {
      const { error } = await supabase
        .from('doctor_patient_access')
        .insert({ doctor_id, patient_id });
      if (error) throw error;
      showToast('Doctor authorised for patient records.', 'success');
      await refreshAll();
    } catch (err) {
      showToast(err.message || 'Could not assign access (may already exist).', 'error');
    }
  });
}

initAdminDashboard();
