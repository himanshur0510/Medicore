# MediCore – Smart Hospital Management System

MediCore is a modern, responsive hospital management web application built with **pure HTML5, CSS3, Vanilla JavaScript** (no Node.js or build tools required), and **Supabase (PostgreSQL + Auth + Row Level Security)**.

---

## Features

- **Three Role-Based Portals**: Patient, Doctor (`MBBS / General Physician` & `Super-Speciality Doctor`), and Administration.
- **Supabase Authentication & RBAC**: Email/password login, protected dashboard routes, and database-enforced triggers preventing role escalation or doctor self-verification.
- **Patient Management**: Auto-generated unique Patient ID (`PXXXXXX`), personal & emergency contact info, blood group, medical history, and downloadable QR pass.
- **Doctor Verification & Consultations**: Admin-verified doctors can view authorised patients and record clinical consultations and suggestions.
- **Secure Patient QR Codes**: QR codes store **only** a non-sensitive lookup token (`MCQR-...`). Verified doctors upload a patient QR image from PC or enter the token, and PostgreSQL RPC (`resolve_patient_qr`) enforces authorization before returning patient data.
- **Admin Dashboard**: System statistics (`Total Patients`, `Total Doctors`, `Verified Doctors`, `Pending Verifications`, `Total Consultations`), doctor approval/rejection, patient directory, and doctor-patient access assignment.

---

## Project Structure

```
MediCore/
├── index.html
├── login.html
├── register.html
├── database/
│   └── schema.sql
├── css/
│   ├── style.css
│   ├── dashboard.css
│   └── responsive.css
├── js/
│   ├── config.example.js
│   ├── config.js
│   ├── supabase.js
│   ├── auth.js
│   ├── ui.js
│   ├── patient.js
│   ├── doctor.js
│   ├── admin.js
│   ├── consultation.js
│   └── qr.js
└── pages/
    ├── patient-dashboard.html
    ├── doctor-dashboard.html
    ├── admin-dashboard.html
    ├── patient-records.html
    ├── doctor-consultation.html
    ├── profile.html
    └── qr-code.html
```

---

## Setup & Running (No Node.js Required)

### 1. Configure Supabase
1. Open the **SQL Editor** in your Supabase dashboard and run [schema.sql](database/schema.sql).
2. Copy `js/config.example.js` to `js/config.js` and add your Supabase **Project URL** and **anon / publishable key**.

### 2. Create an Administrator Account
Public registration only allows `patient` and `doctor` roles. To promote an Admin account, run this in **Supabase SQL Editor**:
```sql
UPDATE public.profiles
SET role = 'admin'
WHERE email = 'your-admin@email.com';
```

### 3. Run Locally
Serve the project folder with any static HTTP server:
- **VS Code Live Server**: Right-click `index.html` → **Open with Live Server**
- **Python**:
  ```bash
  python -m http.server 5173
  ```
Then open **http://localhost:5173/** in your browser.
