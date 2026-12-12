-- ============================================================================
-- MediCore – Smart Hospital Management System
-- Complete PostgreSQL / Supabase Schema, Triggers, RPCs & Row Level Security
-- ============================================================================

-- Enable pgcrypto if not already enabled
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. TABLES
-- ============================================================================

-- 1.1 Profiles (extends auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('patient', 'doctor', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.2 Patients
CREATE TABLE IF NOT EXISTS public.patients (
  id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  patient_id TEXT UNIQUE NOT NULL,
  date_of_birth DATE,
  gender TEXT CHECK (gender IN ('Male', 'Female', 'Other', 'Prefer not to say') OR gender IS NULL),
  blood_group TEXT CHECK (blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') OR blood_group IS NULL),
  phone TEXT,
  emergency_contact TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.3 Doctors
CREATE TABLE IF NOT EXISTS public.doctors (
  id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  doctor_id TEXT UNIQUE NOT NULL,
  qualification TEXT NOT NULL,
  specialisation TEXT NOT NULL,
  doctor_category TEXT NOT NULL CHECK (doctor_category IN ('MBBS / General Physician', 'Super-Speciality Doctor')),
  medical_license TEXT NOT NULL,
  phone TEXT,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.4 Consultations
CREATE TABLE IF NOT EXISTS public.consultations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES public.doctors(id) ON DELETE CASCADE,
  observations TEXT NOT NULL,
  suggestions TEXT,
  consultation_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.5 Prescriptions
CREATE TABLE IF NOT EXISTS public.prescriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consultation_id UUID NOT NULL REFERENCES public.consultations(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES public.doctors(id) ON DELETE CASCADE,
  medicine_details TEXT NOT NULL,
  dosage TEXT NOT NULL,
  duration TEXT NOT NULL,
  instructions TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.6 Patient QR Codes (stores ONLY a non-sensitive unique token)
CREATE TABLE IF NOT EXISTS public.patient_qr (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID UNIQUE NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  unique_token TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.7 Doctor-Patient Access Authorization
CREATE TABLE IF NOT EXISTS public.doctor_patient_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID NOT NULL REFERENCES public.doctors(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (doctor_id, patient_id)
);

-- Helpful Indexes
CREATE INDEX IF NOT EXISTS idx_patients_patient_id ON public.patients(patient_id);
CREATE INDEX IF NOT EXISTS idx_doctors_doctor_id ON public.doctors(doctor_id);
CREATE INDEX IF NOT EXISTS idx_consultations_patient ON public.consultations(patient_id, consultation_date DESC);
CREATE INDEX IF NOT EXISTS idx_consultations_doctor ON public.consultations(doctor_id, consultation_date DESC);
CREATE INDEX IF NOT EXISTS idx_prescriptions_patient ON public.prescriptions(patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_patient_qr_token ON public.patient_qr(unique_token);
CREATE INDEX IF NOT EXISTS idx_dpa_doctor_patient ON public.doctor_patient_access(doctor_id, patient_id);

-- ============================================================================
-- 2. SECURITY HELPER FUNCTIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_verified_doctor()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.doctors d ON d.id = p.id
    WHERE p.id = auth.uid()
      AND p.role = 'doctor'
      AND d.verification_status = 'verified'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_patient_access(p_patient_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_verified_doctor() AND EXISTS (
    SELECT 1 FROM public.doctor_patient_access
    WHERE doctor_id = auth.uid() AND patient_id = p_patient_id
  );
$$;

-- ============================================================================
-- 3. TRIGGERS (ROLE PROTECTION & AUTOMATIC REGISTRATION PROVISIONING)
-- ============================================================================

-- Prevent non-admins from changing their own role
CREATE OR REPLACE FUNCTION public.prevent_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Permission denied: cannot modify user role';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_role_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_role_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_role_escalation();

-- Prevent doctors from self-verifying
CREATE OR REPLACE FUNCTION public.prevent_doctor_self_verify()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.verification_status IS DISTINCT FROM OLD.verification_status AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Permission denied: only administrators can change verification status';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_doctor_self_verify ON public.doctors;
CREATE TRIGGER trg_prevent_doctor_self_verify
  BEFORE UPDATE ON public.doctors
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_doctor_self_verify();

-- Automatically provision profile, patient/doctor record, and QR token on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_meta JSONB := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
  v_role TEXT := LOWER(COALESCE(v_meta->>'role', 'patient'));
  v_full_name TEXT := COALESCE(NULLIF(TRIM(v_meta->>'full_name'), ''), split_part(NEW.email, '@', 1));
  v_username TEXT := COALESCE(NULLIF(TRIM(v_meta->>'username'), ''), split_part(NEW.email, '@', 1) || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
  v_patient_code TEXT;
  v_doctor_code TEXT;
  v_qr_token TEXT;
BEGIN
  -- Security: public registration can ONLY create 'patient' or 'doctor'
  IF v_role NOT IN ('patient', 'doctor') THEN
    v_role := 'patient';
  END IF;

  INSERT INTO public.profiles (id, username, full_name, email, role)
  VALUES (NEW.id, v_username, v_full_name, NEW.email, v_role);

  IF v_role = 'patient' THEN
    v_patient_code := 'P' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    v_qr_token := 'MCQR-' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

    INSERT INTO public.patients (
      id,
      patient_id,
      date_of_birth,
      gender,
      blood_group,
      phone,
      emergency_contact
    )
    VALUES (
      NEW.id,
      v_patient_code,
      NULLIF(v_meta->>'date_of_birth', '')::DATE,
      NULLIF(v_meta->>'gender', ''),
      NULLIF(v_meta->>'blood_group', ''),
      NULLIF(v_meta->>'phone', ''),
      NULLIF(v_meta->>'emergency_contact', '')
    );

    INSERT INTO public.patient_qr (patient_id, unique_token)
    VALUES (NEW.id, v_qr_token);

  ELSIF v_role = 'doctor' THEN
    v_doctor_code := 'MC-DOC-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

    INSERT INTO public.doctors (
      id,
      doctor_id,
      qualification,
      specialisation,
      doctor_category,
      medical_license,
      phone,
      verification_status
    )
    VALUES (
      NEW.id,
      v_doctor_code,
      COALESCE(NULLIF(TRIM(v_meta->>'qualification'), ''), 'MBBS'),
      COALESCE(NULLIF(TRIM(v_meta->>'specialisation'), ''), 'General Medicine'),
      CASE
        WHEN v_meta->>'doctor_category' IN ('MBBS / General Physician', 'Super-Speciality Doctor')
          THEN v_meta->>'doctor_category'
        ELSE 'MBBS / General Physician'
      END,
      COALESCE(NULLIF(TRIM(v_meta->>'medical_license'), ''), 'PENDING-LICENSE'),
      NULLIF(v_meta->>'phone', ''),
      'pending'
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 4. RPC FUNCTIONS FOR SECURE WORKFLOWS
-- ============================================================================

-- Admin-only aggregate statistics (keeps confidential medical records private)
CREATE OR REPLACE FUNCTION public.admin_get_stats()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_patients INT;
  v_total_doctors INT;
  v_verified_doctors INT;
  v_pending_doctors INT;
  v_total_consultations INT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Permission denied: admin access required';
  END IF;

  SELECT COUNT(*) INTO v_total_patients FROM public.patients;
  SELECT COUNT(*) INTO v_total_doctors FROM public.doctors;
  SELECT COUNT(*) INTO v_verified_doctors FROM public.doctors WHERE verification_status = 'verified';
  SELECT COUNT(*) INTO v_pending_doctors FROM public.doctors WHERE verification_status = 'pending';
  SELECT COUNT(*) INTO v_total_consultations FROM public.consultations;

  RETURN jsonb_build_object(
    'total_patients', v_total_patients,
    'total_doctors', v_total_doctors,
    'verified_doctors', v_verified_doctors,
    'pending_doctors', v_pending_doctors,
    'total_consultations', v_total_consultations
  );
END;
$$;

-- Verified Doctor: Resolve a scanned QR token securely
CREATE OR REPLACE FUNCTION public.resolve_patient_qr(qr_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_patient_uuid UUID;
  v_patient_code TEXT;
  v_authorized BOOLEAN;
  v_result JSONB;
BEGIN
  IF NOT public.is_verified_doctor() THEN
    RAISE EXCEPTION 'Only verified doctors can scan and resolve patient QR codes.';
  END IF;

  SELECT pq.patient_id, p.patient_id
  INTO v_patient_uuid, v_patient_code
  FROM public.patient_qr pq
  JOIN public.patients p ON p.id = pq.patient_id
  WHERE pq.unique_token = TRIM(qr_token);

  IF v_patient_uuid IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  v_authorized := public.has_patient_access(v_patient_uuid);

  IF NOT v_authorized THEN
    RETURN jsonb_build_object(
      'found', true,
      'authorized', false,
      'patient_code', v_patient_code
    );
  END IF;

  SELECT jsonb_build_object(
    'found', true,
    'authorized', true,
    'patient', jsonb_build_object(
      'id', p.id,
      'patient_id', p.patient_id,
      'full_name', pr.full_name,
      'email', pr.email,
      'date_of_birth', p.date_of_birth,
      'gender', p.gender,
      'blood_group', p.blood_group,
      'phone', p.phone,
      'emergency_contact', p.emergency_contact
    )
  )
  INTO v_result
  FROM public.patients p
  JOIN public.profiles pr ON pr.id = p.id
  WHERE p.id = v_patient_uuid;

  RETURN v_result;
END;
$$;

-- ============================================================================
-- 5. ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_qr ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_patient_access ENABLE ROW LEVEL SECURITY;

-- PROFILES
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT USING (id = auth.uid());

CREATE POLICY "profiles_select_admin" ON public.profiles
  FOR SELECT USING (public.is_admin());

CREATE POLICY "profiles_select_authorized_patient_by_doctor" ON public.profiles
  FOR SELECT USING (public.has_patient_access(id));

CREATE POLICY "profiles_select_verified_doctors_public" ON public.profiles
  FOR SELECT USING (
    role = 'doctor' AND EXISTS (
      SELECT 1 FROM public.doctors d WHERE d.id = profiles.id AND d.verification_status = 'verified'
    )
  );

CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

CREATE POLICY "profiles_update_admin" ON public.profiles
  FOR UPDATE USING (public.is_admin());

-- PATIENTS
CREATE POLICY "patients_select_own" ON public.patients
  FOR SELECT USING (id = auth.uid());

CREATE POLICY "patients_select_authorized_doctor" ON public.patients
  FOR SELECT USING (public.has_patient_access(id));

CREATE POLICY "patients_select_admin" ON public.patients
  FOR SELECT USING (public.is_admin());

CREATE POLICY "patients_update_own" ON public.patients
  FOR UPDATE USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

CREATE POLICY "patients_admin_all" ON public.patients
  FOR ALL USING (public.is_admin());

-- DOCTORS
CREATE POLICY "doctors_select_own" ON public.doctors
  FOR SELECT USING (id = auth.uid());

CREATE POLICY "doctors_select_verified" ON public.doctors
  FOR SELECT USING (verification_status = 'verified');

CREATE POLICY "doctors_select_admin" ON public.doctors
  FOR SELECT USING (public.is_admin());

CREATE POLICY "doctors_update_own" ON public.doctors
  FOR UPDATE USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

CREATE POLICY "doctors_admin_all" ON public.doctors
  FOR ALL USING (public.is_admin());

-- CONSULTATIONS (Restricted: patients & authorized verified doctors only; NO raw admin access)
CREATE POLICY "consultations_select_patient" ON public.consultations
  FOR SELECT USING (patient_id = auth.uid());

CREATE POLICY "consultations_select_authorized_doctor" ON public.consultations
  FOR SELECT USING (public.has_patient_access(patient_id));

CREATE POLICY "consultations_insert_authorized_doctor" ON public.consultations
  FOR INSERT WITH CHECK (
    doctor_id = auth.uid() AND public.has_patient_access(patient_id)
  );

-- PRESCRIPTIONS (Restricted: patients & authorized verified doctors only)
CREATE POLICY "prescriptions_select_patient" ON public.prescriptions
  FOR SELECT USING (patient_id = auth.uid());

CREATE POLICY "prescriptions_select_authorized_doctor" ON public.prescriptions
  FOR SELECT USING (public.has_patient_access(patient_id));

CREATE POLICY "prescriptions_insert_authorized_doctor" ON public.prescriptions
  FOR INSERT WITH CHECK (
    doctor_id = auth.uid() AND public.has_patient_access(patient_id)
  );

-- PATIENT_QR
CREATE POLICY "patient_qr_select_own" ON public.patient_qr
  FOR SELECT USING (patient_id = auth.uid());

CREATE POLICY "patient_qr_select_admin" ON public.patient_qr
  FOR SELECT USING (public.is_admin());

-- DOCTOR_PATIENT_ACCESS
CREATE POLICY "dpa_select_doctor" ON public.doctor_patient_access
  FOR SELECT USING (doctor_id = auth.uid());

CREATE POLICY "dpa_select_patient" ON public.doctor_patient_access
  FOR SELECT USING (patient_id = auth.uid());

CREATE POLICY "dpa_admin_all" ON public.doctor_patient_access
  FOR ALL USING (public.is_admin());

-- ============================================================================
-- 6. ROLE GRANTS (RLS policies still enforce row-level isolation)
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

