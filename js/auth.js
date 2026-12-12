import { supabase, isSupabaseConfigured } from './supabase.js';
import { showToast } from './ui.js';

export function getDashboardPath(role) {
  if (role === 'doctor') return '/pages/doctor-dashboard.html';
  if (role === 'admin') return '/pages/admin-dashboard.html';
  return '/pages/patient-dashboard.html';
}

export async function getCurrentProfile() {
  if (!isSupabaseConfigured || !supabase) return null;

  const { data: { session }, error: sessionErr } = await supabase.auth.getSession();
  if (sessionErr || !session) return null;

  const { data: profile, error: profErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', session.user.id)
    .single();

  if (profErr || !profile) return null;
  return profile;
}

export async function requireAuth(allowedRoles = []) {
  if (!isSupabaseConfigured || !supabase) {
    window.location.href = '/login.html';
    return null;
  }

  const profile = await getCurrentProfile();
  if (!profile) {
    window.location.href = '/login.html';
    return null;
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(profile.role)) {
    window.location.href = getDashboardPath(profile.role);
    return null;
  }

  return profile;
}

export async function logoutUser() {
  if (supabase) {
    await supabase.auth.signOut();
  }
  showToast('Logged out successfully', 'success');
  window.location.href = '/login.html';
}

export async function loginWithEmail(email, password) {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.');
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;

  const { data: profile, error: profErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', data.user.id)
    .single();

  if (profErr || !profile) {
    throw new Error('User profile not found. Ensure the database schema trigger is installed.');
  }

  return profile;
}

export async function registerUser({ email, password, metadata }) {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.');
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: metadata,
    },
  });

  if (error) throw error;
  return data;
}

export async function getVerifiedDoctorPatients(doctorId) {
  const { data: doctor, error: dErr } = await supabase
    .from('doctors')
    .select('verification_status')
    .eq('id', doctorId)
    .single();
  if (dErr) throw dErr;

  if (doctor?.verification_status !== 'verified') {
    return { verified: false, patients: [] };
  }

  const { data: accessRows, error: aErr } = await supabase
    .from('doctor_patient_access')
    .select('patients(id, patient_id, profiles(full_name))')
    .eq('doctor_id', doctorId);
  if (aErr) throw aErr;

  return {
    verified: true,
    patients: (accessRows || []).map((r) => r.patients).filter(Boolean),
  };
}
