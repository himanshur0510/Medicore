import QRCode from 'https://esm.sh/qrcode@1.5.4';
import { supabase } from './supabase.js';
import { requireAuth, logoutUser } from './auth.js';
import { initDashboardShell, escapeHtml, formatDate, renderLoading, renderEmpty, showToast } from './ui.js';

async function initPatientDashboard() {
  const profile = await requireAuth(['patient']);
  if (!profile) return;

  initDashboardShell(profile, 'dashboard', logoutUser);

  const infoEl = document.getElementById('patient-info');
  const consultEl = document.getElementById('recent-consultations');
  const qrCanvas = document.getElementById('dashboard-qr-canvas');
  const downloadQrBtn = document.getElementById('download-qr-btn');

  renderLoading(infoEl, 'Loading patient profile...');
  renderLoading(consultEl, 'Loading consultations...');

  try {
    const [
      { data: patient, error: patErr },
      { data: qrData },
      { data: consultations, error: conErr },
    ] = await Promise.all([
      supabase.from('patients').select('*').eq('id', profile.id).single(),
      supabase.from('patient_qr').select('unique_token').eq('patient_id', profile.id).single(),
      supabase
        .from('consultations')
        .select('*, doctors(doctor_id, specialisation, profiles(full_name))')
        .eq('patient_id', profile.id)
        .order('consultation_date', { ascending: false })
        .limit(5),
    ]);

    if (patErr) throw patErr;
    if (conErr) throw conErr;

    // Stat cards
    document.getElementById('stat-patient-id').textContent = patient.patient_id;
    document.getElementById('stat-blood-group').textContent = patient.blood_group || 'Not set';
    document.getElementById('stat-consultations').textContent = consultations?.length ?? 0;

    // Patient Info
    infoEl.innerHTML = `
      <div class="info-list">
        <div class="info-item"><label>Full Name</label><p>${escapeHtml(profile.full_name)}</p></div>
        <div class="info-item"><label>Patient ID</label><p><span class="badge badge-cyan">${escapeHtml(patient.patient_id)}</span></p></div>
        <div class="info-item"><label>Date of Birth</label><p>${formatDate(patient.date_of_birth)}</p></div>
        <div class="info-item"><label>Gender</label><p>${escapeHtml(patient.gender || 'Not specified')}</p></div>
        <div class="info-item"><label>Phone</label><p>${escapeHtml(patient.phone || 'Not provided')}</p></div>
        <div class="info-item"><label>Emergency Contact</label><p>${escapeHtml(patient.emergency_contact || 'Not provided')}</p></div>
      </div>
    `;

    // QR Code (contains ONLY non-sensitive unique_token)
    if (qrData?.unique_token && qrCanvas) {
      await QRCode.toCanvas(qrCanvas, qrData.unique_token, {
        width: 180,
        margin: 2,
        color: { dark: '#0B1220', light: '#FFFFFF' },
      });
      if (downloadQrBtn) {
        downloadQrBtn.addEventListener('click', () => {
          const link = document.createElement('a');
          link.download = `${patient.patient_id}-qr.png`;
          link.href = qrCanvas.toDataURL('image/png');
          link.click();
        });
      }
    }

    // Consultations
    if (!consultations || consultations.length === 0) {
      renderEmpty(consultEl, 'No consultations yet', 'Your consultation history will appear here after your first doctor visit.');
    } else {
      consultEl.innerHTML = `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Doctor</th>
                <th>Observations</th>
                <th>Suggestions</th>
              </tr>
            </thead>
            <tbody>
              ${consultations
                .map(
                  (c) => `
                <tr>
                  <td>${formatDate(c.consultation_date, true)}</td>
                  <td>
                    <strong>${escapeHtml(c.doctors?.profiles?.full_name || 'Doctor')}</strong><br/>
                    <small style="color: var(--text-muted);">${escapeHtml(c.doctors?.specialisation || '')}</small>
                  </td>
                  <td>${escapeHtml(c.observations)}</td>
                  <td>${escapeHtml(c.suggestions || '—')}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }
  } catch (err) {
    showToast(err.message || 'Failed to load dashboard', 'error');
  }
}

initPatientDashboard();
