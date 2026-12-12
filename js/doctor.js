import { supabase } from './supabase.js';
import { requireAuth, logoutUser } from './auth.js';
import { initDashboardShell, escapeHtml, formatDate, renderLoading, renderEmpty, setAlert, showToast } from './ui.js';

let authorizedPatients = [];

function renderPatientRows(container, list) {
  if (!list || list.length === 0) {
    renderEmpty(
      container,
      'No authorised patients found',
      'Ask a hospital administrator to assign patients to your care or search with a different Patient ID.'
    );
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Patient ID</th>
            <th>Full Name</th>
            <th>Blood Group</th>
            <th>Gender / DOB</th>
            <th>Phone</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map(
              (p) => `
            <tr>
              <td><span class="badge badge-cyan">${escapeHtml(p.patient_id)}</span></td>
              <td>
                <strong>${escapeHtml(p.full_name)}</strong><br/>
                <small style="color: var(--text-muted);">${escapeHtml(p.email)}</small>
              </td>
              <td>${escapeHtml(p.blood_group || '—')}</td>
              <td>${escapeHtml(p.gender || '—')} &bull; ${formatDate(p.date_of_birth)}</td>
              <td>${escapeHtml(p.phone || '—')}</td>
              <td>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                  <a href="/pages/doctor-consultation.html?patient=${encodeURIComponent(p.id)}" class="btn btn-primary btn-sm">Consult</a>
                  <a href="/pages/patient-records.html?patient=${encodeURIComponent(p.id)}" class="btn btn-outline btn-sm">Records</a>
                </div>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

async function initDoctorDashboard() {
  const profile = await requireAuth(['doctor']);
  if (!profile) return;

  initDashboardShell(profile, 'dashboard', logoutUser);

  const verificationBanner = document.getElementById('verification-banner');
  const patientsContainer = document.getElementById('doctor-patients-list');
  const searchInput = document.getElementById('patient-search-input');

  renderLoading(patientsContainer, 'Loading doctor profile...');

  try {
    const { data: doctor, error: docErr } = await supabase
      .from('doctors')
      .select('*')
      .eq('id', profile.id)
      .single();

    if (docErr) throw docErr;

    document.getElementById('stat-doctor-id').textContent = doctor.doctor_id;
    document.getElementById('stat-category').textContent = doctor.doctor_category;
    document.getElementById('stat-specialisation').textContent = doctor.specialisation;

    const statusBadge = document.getElementById('stat-verification');
    const badgeClass =
      doctor.verification_status === 'verified'
        ? 'badge-success'
        : doctor.verification_status === 'rejected'
          ? 'badge-danger'
          : 'badge-warning';
    statusBadge.innerHTML = `<span class="badge ${badgeClass}">${escapeHtml(doctor.verification_status)}</span>`;

    if (doctor.verification_status !== 'verified') {
      const msg =
        doctor.verification_status === 'rejected'
          ? 'Your doctor account verification was rejected by the administrator. Please contact hospital administration.'
          : 'Your account is pending administrator verification. Only verified doctors can access patient medical records, write consultations, or scan QR codes.';
      setAlert(verificationBanner, msg, doctor.verification_status === 'rejected' ? 'error' : 'warning');
      renderEmpty(patientsContainer, 'Verification Required', 'Patient records are locked until an administrator verifies your medical license.');
      if (searchInput) searchInput.disabled = true;
      return;
    }

    const { data: accessRows, error: accErr } = await supabase
      .from('doctor_patient_access')
      .select('patient_id, patients(id, patient_id, date_of_birth, gender, blood_group, phone, profiles(full_name, email))')
      .eq('doctor_id', profile.id);

    if (accErr) throw accErr;

    authorizedPatients = (accessRows || [])
      .map((row) => row.patients)
      .filter(Boolean)
      .map((p) => ({
        id: p.id,
        patient_id: p.patient_id,
        date_of_birth: p.date_of_birth,
        gender: p.gender,
        blood_group: p.blood_group,
        phone: p.phone,
        full_name: p.profiles?.full_name || 'Patient',
        email: p.profiles?.email || '',
      }));

    document.getElementById('stat-assigned-count').textContent = authorizedPatients.length;
    renderPatientRows(patientsContainer, authorizedPatients);

    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        const filtered = authorizedPatients.filter(
          (p) =>
            p.patient_id.toLowerCase().includes(q) ||
            p.full_name.toLowerCase().includes(q)
        );
        renderPatientRows(patientsContainer, filtered);
      });
    }
  } catch (err) {
    showToast(err.message || 'Failed to load doctor dashboard', 'error');
  }
}

initDoctorDashboard();
