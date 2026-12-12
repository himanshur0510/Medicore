import QRCode from 'https://esm.sh/qrcode@1.5.4';
import { Html5Qrcode } from 'https://esm.sh/html5-qrcode@2.3.8';
import { supabase } from './supabase.js';
import { requireAuth, logoutUser } from './auth.js';
import { initDashboardShell, escapeHtml, formatDate, setAlert, showToast } from './ui.js';

async function handleTokenLookup(token, resultEl) {
  if (!token) return;
  resultEl.innerHTML = '<div class="loading-state"><div class="spinner"></div><span>Verifying QR token...</span></div>';

  try {
    const { data, error } = await supabase.rpc('resolve_patient_qr', { qr_token: token });
    if (error) throw error;

    if (!data || !data.found) {
      resultEl.innerHTML = '<div class="alert alert-error">No patient record matches this QR token.</div>';
      return;
    }

    if (!data.authorized) {
      resultEl.innerHTML = `
        <div class="alert alert-warning">
          <div>
            <strong>Authorisation Required</strong><br/>
            Patient ID <strong>${escapeHtml(data.patient_code)}</strong> was found, but you are not yet authorised to access their medical records. Please ask an administrator to assign access.
          </div>
        </div>
      `;
      return;
    }

    const p = data.patient;
    resultEl.innerHTML = `
      <div class="card" style="border-color: var(--cyan); margin-top: 16px;">
        <div class="card-header">
          <h3 class="card-title">Authorised Patient Profile</h3>
          <span class="badge badge-success">Verified Access</span>
        </div>
        <div class="info-list" style="margin-bottom: 18px;">
          <div class="info-item"><label>Patient ID</label><p><span class="badge badge-cyan">${escapeHtml(p.patient_id)}</span></p></div>
          <div class="info-item"><label>Full Name</label><p>${escapeHtml(p.full_name)}</p></div>
          <div class="info-item"><label>Blood Group</label><p>${escapeHtml(p.blood_group || '—')}</p></div>
          <div class="info-item"><label>Gender / DOB</label><p>${escapeHtml(p.gender || '—')} &bull; ${formatDate(p.date_of_birth)}</p></div>
          <div class="info-item"><label>Phone</label><p>${escapeHtml(p.phone || '—')}</p></div>
          <div class="info-item"><label>Emergency Contact</label><p>${escapeHtml(p.emergency_contact || '—')}</p></div>
        </div>
        <div style="display: flex; gap: 10px; flex-wrap: wrap;">
          <a href="/pages/doctor-consultation.html?patient=${encodeURIComponent(p.id)}" class="btn btn-primary btn-sm">Open Consultation</a>
          <a href="/pages/patient-records.html?patient=${encodeURIComponent(p.id)}" class="btn btn-outline btn-sm">View Medical Records</a>
        </div>
      </div>
    `;
    showToast('Patient profile retrieved securely', 'success');
  } catch (err) {
    resultEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message || 'QR verification failed')}</div>`;
  }
}

async function initQrPage() {
  const profile = await requireAuth(['patient', 'doctor']);
  if (!profile) return;

  initDashboardShell(profile, 'qr', logoutUser);

  const patientSection = document.getElementById('patient-qr-section');
  const doctorSection = document.getElementById('doctor-qr-section');

  if (profile.role === 'patient') {
    patientSection.classList.remove('hidden');
    try {
      const [{ data: patient }, { data: qrData, error }] = await Promise.all([
        supabase.from('patients').select('patient_id').eq('id', profile.id).single(),
        supabase.from('patient_qr').select('unique_token').eq('patient_id', profile.id).single(),
      ]);
      if (error) throw error;

      document.getElementById('qr-patient-id').textContent = patient.patient_id;
      document.getElementById('qr-token-preview').textContent = qrData.unique_token;

      const canvas = document.getElementById('patient-qr-canvas');
      await QRCode.toCanvas(canvas, qrData.unique_token, {
        width: 240,
        margin: 2,
        color: { dark: '#0B1220', light: '#FFFFFF' },
      });

      document.getElementById('download-patient-qr').addEventListener('click', () => {
        const link = document.createElement('a');
        link.download = `${patient.patient_id}-mediCore-qr.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
      });
    } catch (err) {
      showToast(err.message || 'Failed to load QR code', 'error');
    }
  } else {
    doctorSection.classList.remove('hidden');
    const docAlert = document.getElementById('doctor-qr-alert');
    const resultEl = document.getElementById('qr-scan-result');

    const { data: doctor, error: dErr } = await supabase
      .from('doctors')
      .select('verification_status')
      .eq('id', profile.id)
      .single();

    if (dErr || doctor?.verification_status !== 'verified') {
      setAlert(docAlert, 'Only verified doctors can scan patient QR codes.', 'warning');
      document.getElementById('scanner-controls').classList.add('hidden');
      return;
    }

    const fileInput = document.getElementById('qr-file-input');
    if (fileInput) {
      const fileDecoder = new Html5Qrcode('qr-file-reader');
      fileInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const decodedText = await fileDecoder.scanFile(file, false);
          await handleTokenLookup(decodedText.trim(), resultEl);
        } catch (err) {
          resultEl.innerHTML = '<div class="alert alert-error">Could not read a valid QR code from that image. Please try a clearer QR image.</div>';
        } finally {
          fileInput.value = '';
        }
      });
    }

    document.getElementById('manual-qr-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const token = document.getElementById('manual-qr-token').value.trim();
      handleTokenLookup(token, resultEl);
    });
  }
}

initQrPage();
