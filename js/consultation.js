import { supabase } from './supabase.js';
import { requireAuth, logoutUser, getVerifiedDoctorPatients } from './auth.js';
import { initDashboardShell, escapeHtml, formatDate, renderLoading, renderEmpty, setAlert, showToast } from './ui.js';

let selectedPatientId = null;

async function loadPatientHistory(patientId) {
  const historyEl = document.getElementById('patient-history-list');
  const infoEl = document.getElementById('selected-patient-summary');

  if (!patientId) {
    infoEl.innerHTML = '';
    renderEmpty(historyEl, 'Select a patient', 'Choose an authorised patient above to view their medical history.');
    return;
  }

  renderLoading(historyEl, 'Loading previous consultations...');

  try {
    const [{ data: pat, error: pErr }, { data: cons, error: cErr }] = await Promise.all([
      supabase.from('patients').select('*, profiles(full_name, email)').eq('id', patientId).single(),
      supabase
        .from('consultations')
        .select('*, doctors(doctor_id, specialisation, profiles(full_name))')
        .eq('patient_id', patientId)
        .order('consultation_date', { ascending: false }),
    ]);

    if (pErr) throw pErr;
    if (cErr) throw cErr;

    infoEl.innerHTML = `
      <div class="alert alert-info" style="margin-top: 14px; margin-bottom: 0;">
        <div>
          <strong>${escapeHtml(pat.profiles?.full_name)}</strong> (${escapeHtml(pat.patient_id)}) &bull;
          Blood Group: <strong>${escapeHtml(pat.blood_group || 'N/A')}</strong> &bull;
          Gender: ${escapeHtml(pat.gender || 'N/A')} &bull;
          Emergency: ${escapeHtml(pat.emergency_contact || 'N/A')}
        </div>
      </div>
    `;

    if (!cons || cons.length === 0) {
      renderEmpty(historyEl, 'No previous consultations', 'This patient has no recorded consultations yet.');
      return;
    }

    historyEl.innerHTML = `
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
            ${cons
              .map(
                (c) => `
              <tr>
                <td>${formatDate(c.consultation_date, true)}</td>
                <td>${escapeHtml(c.doctors?.profiles?.full_name || 'Doctor')}</td>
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
  } catch (err) {
    showToast(err.message || 'Failed to load patient history', 'error');
  }
}

async function initConsultationPage() {
  const profile = await requireAuth(['doctor']);
  if (!profile) return;

  initDashboardShell(profile, 'consultation', logoutUser);

  const alertEl = document.getElementById('consultation-alert');
  const form = document.getElementById('consultation-form');
  const patientSelect = document.getElementById('patient-select');
  const submitBtn = document.getElementById('save-consultation-btn');

  try {
    const { verified, patients } = await getVerifiedDoctorPatients(profile.id);

    if (!verified) {
      setAlert(alertEl, 'Only verified doctors can conduct consultations.', 'warning');
      form.classList.add('hidden');
      return;
    }

    if (patients.length === 0) {
      setAlert(alertEl, 'You have no authorised patients assigned yet. Ask an administrator to assign a patient.', 'info');
      patientSelect.innerHTML = '<option value="">No authorised patients</option>';
      submitBtn.disabled = true;
      return;
    }

    patientSelect.innerHTML =
      '<option value="">-- Select Authorised Patient --</option>' +
      patients
        .map(
          (p) =>
            `<option value="${p.id}">${escapeHtml(p.patient_id)} – ${escapeHtml(p.profiles?.full_name)}</option>`
        )
        .join('');

    const params = new URLSearchParams(window.location.search);
    const preselected = params.get('patient');
    if (preselected && patients.some((p) => p.id === preselected)) {
      patientSelect.value = preselected;
      selectedPatientId = preselected;
      await loadPatientHistory(selectedPatientId);
    } else {
      await loadPatientHistory(null);
    }

    patientSelect.addEventListener('change', async () => {
      selectedPatientId = patientSelect.value;
      await loadPatientHistory(selectedPatientId);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      setAlert(alertEl, '');

      if (!selectedPatientId) {
        setAlert(alertEl, 'Please select an authorised patient first.');
        return;
      }

      const observations = document.getElementById('observations').value.trim();
      const suggestions = document.getElementById('suggestions').value.trim();

      if (!observations) {
        setAlert(alertEl, 'Consultation observations are required.');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';

      try {
        const { error: cErr } = await supabase
          .from('consultations')
          .insert({
            patient_id: selectedPatientId,
            doctor_id: profile.id,
            observations,
            suggestions: suggestions || null,
          });

        if (cErr) throw cErr;

        showToast('Consultation saved successfully!', 'success');
        form.reset();
        patientSelect.value = selectedPatientId;
        await loadPatientHistory(selectedPatientId);
      } catch (err) {
        setAlert(alertEl, err.message || 'Failed to save consultation.');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Save Consultation';
      }
    });
  } catch (err) {
    showToast(err.message || 'Error loading consultation page', 'error');
  }
}

initConsultationPage();
