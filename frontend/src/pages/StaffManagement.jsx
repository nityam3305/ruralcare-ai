import { useEffect, useState } from "react";
import { ArrowLeft, Building2, UserPlus, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { safeUxError } from "../services/uxMessages.js";
import { createStaff, fetchHospitalProfile, fetchStaff, saveHospitalProfile, setStaffActive } from "../services/staffManagement.js";

export default function StaffManagement() {
  const navigate = useNavigate();
  const [staff, setStaff] = useState([]);
  const [hospital, setHospital] = useState({ hospitalName: "", location: "", contact: "" });
  const [form, setForm] = useState({ username: "", displayName: "", role: "nurse", password: "" });
  const [status, setStatus] = useState({ loading: true, error: "", message: "" });

  useEffect(() => {
    let active = true;
    Promise.all([fetchStaff(), fetchHospitalProfile()]).then(([staffResult, hospitalResult]) => {
      if (active) { setStaff(staffResult); setHospital(hospitalResult); setStatus({ loading: false, error: "", message: "" }); }
    }).catch(() => active && setStatus({ loading: false, error: safeUxError("staff"), message: "" }));
    return () => { active = false; };
  }, []);

  async function submitStaff(event) {
    event.preventDefault();
    setStatus((previous) => ({ ...previous, error: "", message: "" }));
    try {
      const created = await createStaff(form);
      setStaff((previous) => [...previous, created].sort((a, b) => a.displayName.localeCompare(b.displayName)));
      setForm({ username: "", displayName: "", role: "nurse", password: "" });
      setStatus({ loading: false, error: "", message: "Staff account created." });
    } catch { setStatus({ loading: false, error: safeUxError("staff"), message: "" }); }
  }

  async function toggleStaff(item) {
    try {
      const updated = await setStaffActive(item.staffId, !item.active);
      setStaff((previous) => previous.map((candidate) => candidate.staffId === updated.staffId ? updated : candidate));
    } catch { setStatus({ loading: false, error: safeUxError("staff"), message: "" }); }
  }

  async function submitHospital(event) {
    event.preventDefault();
    try { setHospital(await saveHospitalProfile(hospital)); setStatus({ loading: false, error: "", message: "Hospital profile saved." }); }
    catch { setStatus({ loading: false, error: safeUxError("staff"), message: "" }); }
  }

  return <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6">
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex items-center justify-between gap-4">
        <div><h1 className="text-3xl font-bold text-slate-900">Staff Management</h1><p className="text-slate-600">Manage staff only within your authenticated hospital.</p></div>
        <button type="button" onClick={() => navigate("/dashboard")} className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold"><ArrowLeft className="h-4 w-4" /> Dashboard</button>
      </header>
      {status.error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">{status.error}</p>}
      {status.message && <p className="rounded-xl border border-green-200 bg-green-50 p-3 text-green-800">{status.message}</p>}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-xl font-bold"><Building2 className="h-5 w-5" /> Hospital Profile</h2>
        <form onSubmit={submitHospital} className="mt-4 grid gap-3 sm:grid-cols-3">
          {[["hospitalName", "Hospital name"], ["location", "Location (optional)"], ["contact", "Contact (optional)"]].map(([field, label]) => <input key={field} value={hospital[field] || ""} onChange={(event) => setHospital((previous) => ({ ...previous, [field]: event.target.value }))} placeholder={label} className="rounded-xl border border-slate-300 px-3 py-2" />)}
          <button className="rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white sm:col-span-3">Save Hospital Profile</button>
        </form>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-xl font-bold"><UserPlus className="h-5 w-5" /> Create Staff</h2>
        <form onSubmit={submitStaff} className="mt-4 grid gap-3 sm:grid-cols-2">
          <input required value={form.displayName} onChange={(event) => setForm((p) => ({ ...p, displayName: event.target.value }))} placeholder="Display name" className="rounded-xl border border-slate-300 px-3 py-2" />
          <input required value={form.username} onChange={(event) => setForm((p) => ({ ...p, username: event.target.value }))} placeholder="Username" className="rounded-xl border border-slate-300 px-3 py-2" />
          <select value={form.role} onChange={(event) => setForm((p) => ({ ...p, role: event.target.value }))} className="rounded-xl border border-slate-300 bg-white px-3 py-2"><option value="nurse">Nurse</option><option value="doctor">Doctor</option></select>
          <input required minLength={8} type="password" value={form.password} onChange={(event) => setForm((p) => ({ ...p, password: event.target.value }))} placeholder="Temporary password" className="rounded-xl border border-slate-300 px-3 py-2" />
          <button className="rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white sm:col-span-2">Create Account</button>
        </form>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-xl font-bold"><Users className="h-5 w-5" /> Hospital Staff</h2>
        {status.loading ? <p className="mt-4 text-slate-500">Loading staff...</p> : <div className="mt-4 space-y-2">{staff.map((item) => <article key={item.staffId} className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold">{item.displayName}</p><p className="text-sm text-slate-500">{item.username} · {item.role === "hospital-admin" ? "Hospital Administrator" : item.role === "doctor" ? "Doctor" : "Nurse"} · {item.active ? "Active" : "Inactive"}</p></div>{item.role !== "hospital-admin" && <button type="button" onClick={() => toggleStaff(item)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold">{item.active ? "Deactivate" : "Activate"}</button>}</article>)}</div>}
      </section>
    </div>
  </main>;
}
