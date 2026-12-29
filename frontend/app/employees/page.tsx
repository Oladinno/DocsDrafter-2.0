"use client";

import {
  Building2,
  Eye,
  FileText,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { Department, DocumentSummary, Employee } from "@/lib/types";

type EmployeeDetail = Employee & {
  salary?: number | null;
  currency?: string;
  notes?: string;
  terminationDate?: string | null;
  documentCount?: number;
};

export default function EmployeesPage() {
  const toast = useToast();
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [confirmDeleteEmp, setConfirmDeleteEmp] = React.useState<Employee | null>(null);
  const [confirmDeleteDept, setConfirmDeleteDept] = React.useState<Department | null>(null);
  const [deletingBusy, setDeletingBusy] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [selectedDept, setSelectedDept] = React.useState<string>("all");
  const [showCreateModal, setShowCreateModal] = React.useState(false);
  const [showDeptModal, setShowDeptModal] = React.useState(false);
  const [deptName, setDeptName] = React.useState("");
  const [deptCode, setDeptCode] = React.useState("");
  const [deptDesc, setDeptDesc] = React.useState("");
  const [editingDept, setEditingDept] = React.useState<Department | null>(null);
  const [savingDept, setSavingDept] = React.useState(false);

  // Detail & documents modal state
  const [selectedEmployee, setSelectedEmployee] = React.useState<EmployeeDetail | null>(null);
  const [employeeDocs, setEmployeeDocs] = React.useState<DocumentSummary[]>([]);
  const [detailLoading, setDetailLoading] = React.useState(false);

  // Edit modal state
  const [editingEmployee, setEditingEmployee] = React.useState<EmployeeDetail | null>(null);
  const [editFirstName, setEditFirstName] = React.useState("");
  const [editLastName, setEditLastName] = React.useState("");
  const [editEmail, setEditEmail] = React.useState("");
  const [editPhone, setEditPhone] = React.useState("");
  const [editJobTitle, setEditJobTitle] = React.useState("");
  const [editDeptId, setEditDeptId] = React.useState("");
  const [editStatus, setEditStatus] = React.useState("active");
  const [editType, setEditType] = React.useState("full_time");
  const [editSalary, setEditSalary] = React.useState("");
  const [editNotes, setEditNotes] = React.useState("");
  const [savingEdit, setSavingEdit] = React.useState(false);

  // New employee form state
  const [newFirstName, setNewFirstName] = React.useState("");
  const [newLastName, setNewLastName] = React.useState("");
  const [newEmail, setNewEmail] = React.useState("");
  const [newPhone, setNewPhone] = React.useState("");
  const [newJobTitle, setNewJobTitle] = React.useState("");
  const [newDeptId, setNewDeptId] = React.useState("");
  const [newManagerId, setNewManagerId] = React.useState("");
  const [newHireDate, setNewHireDate] = React.useState("");
  const [newStatus, setNewStatus] = React.useState("active");
  const [newType, setNewType] = React.useState("full_time");
  const [newCurrency, setNewCurrency] = React.useState("USD");
  const [newSalary, setNewSalary] = React.useState("");
  const [page, setPage] = React.useState(1);
  const PAGE_SIZE = 20;

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [empRes, deptRes] = await Promise.all([
        api.get<{ items: Employee[]; total: number }>("/api/employees"),
        api.get<Department[]>("/api/departments"),
      ]);
      setEmployees(empRes.items || []);
      setDepartments(deptRes || []);
    } catch (err: any) {
      setLoadError(err?.message || "Failed to load employees");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const code = `EMP-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      await api.post("/api/employees", {
        employeeCode: code,
        firstName: newFirstName,
        lastName: newLastName,
        email: newEmail,
        phone: newPhone || null,
        jobTitle: newJobTitle,
        departmentId: newDeptId || null,
        managerId: newManagerId || null,
        hireDate: newHireDate || null,
        salary: Number(newSalary) || null,
        currency: newCurrency,
        employmentStatus: newStatus,
        employmentType: newType,
      });
      setShowCreateModal(false);
      setNewFirstName("");
      setNewLastName("");
      setNewEmail("");
      setNewPhone("");
      setNewJobTitle("");
      setNewManagerId("");
      setNewHireDate("");
      setNewSalary("");
      toast.success("Employee added");
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to create employee");
    }
  };

  const openDetail = async (emp: Employee) => {
    setSelectedEmployee(emp);
    setEmployeeDocs([]);
    setDetailLoading(true);
    try {
      const [detail, docs] = await Promise.all([
        api.get<EmployeeDetail>(`/api/employees/${emp.id}`),
        api.get<DocumentSummary[]>(`/api/employees/${emp.id}/documents`),
      ]);
      setSelectedEmployee(detail);
      setEmployeeDocs(docs || []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load employee details");
    } finally {
      setDetailLoading(false);
    }
  };

  const openEdit = async (emp: EmployeeDetail) => {
    let detail = emp;
    if (detail.salary === undefined && detail.notes === undefined) {
      try {
        detail = await api.get<EmployeeDetail>(`/api/employees/${emp.id}`);
      } catch {
        // fallback to summary fields
      }
    }
    setEditingEmployee(detail);
    setEditFirstName(detail.firstName);
    setEditLastName(detail.lastName);
    setEditEmail(detail.email);
    setEditPhone(detail.phone || "");
    setEditJobTitle(detail.jobTitle);
    setEditDeptId(detail.departmentId || "");
    setEditStatus(detail.employmentStatus || "active");
    setEditType(detail.employmentType || "full_time");
    setEditSalary(detail.salary != null ? String(detail.salary) : "");
    setEditNotes(detail.notes || "");
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmployee) return;
    setSavingEdit(true);
    try {
      const updated = await api.patch<EmployeeDetail>(`/api/employees/${editingEmployee.id}`, {
        firstName: editFirstName,
        lastName: editLastName,
        email: editEmail,
        phone: editPhone || null,
        jobTitle: editJobTitle,
        departmentId: editDeptId || null,
        employmentStatus: editStatus,
        employmentType: editType,
        salary: editSalary ? Number(editSalary) : null,
        notes: editNotes,
      });
      setEditingEmployee(null);
      if (selectedEmployee?.id === updated.id) {
        setSelectedEmployee(updated);
      }
      toast.success("Employee updated");
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to update employee");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = (emp: Employee) => {
    setConfirmDeleteEmp(emp);
  };

  const confirmEmployeeDeletion = async () => {
    if (!confirmDeleteEmp) return;
    setDeletingBusy(true);
    try {
      await api.delete(`/api/employees/${confirmDeleteEmp.id}`);
      if (selectedEmployee?.id === confirmDeleteEmp.id) {
        setSelectedEmployee(null);
      }
      toast.success(`${confirmDeleteEmp.firstName} ${confirmDeleteEmp.lastName} deleted`);
      setConfirmDeleteEmp(null);
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to delete employee");
    } finally {
      setDeletingBusy(false);
    }
  };

  const resetDeptForm = () => {
    setEditingDept(null);
    setDeptName("");
    setDeptCode("");
    setDeptDesc("");
  };

  const startEditDept = (dept: Department) => {
    setEditingDept(dept);
    setDeptName(dept.name);
    setDeptCode(dept.code);
    setDeptDesc(dept.description || "");
  };

  const handleSaveDept = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDept(true);
    try {
      if (editingDept) {
        await api.patch(`/api/departments/${editingDept.id}`, {
          name: deptName,
          code: deptCode,
          description: deptDesc,
        });
      } else {
        await api.post("/api/departments", {
          name: deptName,
          code: deptCode,
          description: deptDesc,
        });
      }
      resetDeptForm();
      toast.success("Department saved");
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to save department");
    } finally {
      setSavingDept(false);
    }
  };

  const handleDeleteDept = (dept: Department) => {
    setConfirmDeleteDept(dept);
  };

  const confirmDeptDeletion = async () => {
    if (!confirmDeleteDept) return;
    setDeletingBusy(true);
    try {
      await api.delete(`/api/departments/${confirmDeleteDept.id}`);
      if (editingDept?.id === confirmDeleteDept.id) resetDeptForm();
      toast.success(`Department "${confirmDeleteDept.name}" deleted`);
      setConfirmDeleteDept(null);
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to delete department");
    } finally {
      setDeletingBusy(false);
    }
  };

  const [showOnboardingOnly, setShowOnboardingOnly] = React.useState(false);

  const filtered = employees.filter((emp) => {
    const matchesSearch =
      !search ||
      `${emp.firstName} ${emp.lastName}`.toLowerCase().includes(search.toLowerCase()) ||
      emp.email.toLowerCase().includes(search.toLowerCase()) ||
      emp.jobTitle.toLowerCase().includes(search.toLowerCase()) ||
      emp.employeeCode.toLowerCase().includes(search.toLowerCase());

    const matchesDept = selectedDept === "all" || emp.departmentId === selectedDept;
    const matchesStatus = !showOnboardingOnly || emp.employmentStatus === "onboarding";
    return matchesSearch && matchesDept && matchesStatus;
  });

  return (
    <AppShell
      actions={
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => setShowDeptModal(true)} className="gap-1.5">
            <Building2 size={15} /> Departments <Plus size={14} />
          </Button>
          <Button onClick={() => setShowCreateModal(true)} className="gap-1.5 shadow-sm">
            <Plus size={15} /> Add Employee
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {loadError ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
          >
            <span>{loadError}</span>
            <Button type="button" variant="secondary" size="compact" onClick={() => void loadData()}>
              Retry
            </Button>
          </div>
        ) : null}
        {/* Header summary stats */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-muted">Total Employees</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-lavender text-brand">
                <Users size={16} />
              </span>
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-ink">
              {employees.length}
            </div>
          </div>

          <div className="rounded-xl border border-line bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-muted">Departments</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                <Building2 size={16} />
              </span>
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-ink">
              {departments.length}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowOnboardingOnly((prev) => !prev)}
            className={`w-full rounded-xl border p-5 text-left shadow-xs transition cursor-pointer ${
              showOnboardingOnly
                ? "border-amber-400 bg-amber-50/40 ring-2 ring-amber-400/20"
                : "border-line bg-white hover:border-amber-300"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-muted">Active Onboarding</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                <UserCheck size={16} />
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-bold tracking-tight text-ink">
                {employees.filter((e) => e.employmentStatus === "onboarding").length}
              </span>
              <span className="text-xs font-medium text-amber-700">
                {showOnboardingOnly ? "Showing onboarding" : "Click to view"}
              </span>
            </div>
          </button>
        </div>

        {/* Filters and search bar */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle pointer-events-none"
            />
            <input
              type="text"
              placeholder="Search by name, email, or role..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-11 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm text-ink placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand sm:h-9"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              className="h-11 rounded-lg border border-line bg-white px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand/20 sm:h-9"
            >
              <option value="all">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Employee Directory Table */}
        <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-xs">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-line bg-canvas/50 text-xs font-semibold uppercase tracking-wider text-muted">
              <tr>
                <th className="px-6 py-3.5">Employee</th>
                <th className="px-6 py-3.5">Title & Dept</th>
                <th className="px-6 py-3.5">Status</th>
                <th className="px-6 py-3.5">Personnel Docs</th>
                <th className="px-6 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted">
                    Loading employee directory...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted">
                    No employees found. Add your first employee to get started.
                  </td>
                </tr>
              ) : (
                filtered
                  .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
                  .map((emp) => (
                  <tr key={emp.id} className="hover:bg-canvas/30 transition-colors">
                    <td className="px-6 py-4">
                      <button
                        type="button"
                        onClick={() => openDetail(emp)}
                        className="flex items-center gap-3 text-left group"
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-lavender font-display text-sm font-semibold text-brand">
                          {emp.firstName[0]}
                          {emp.lastName[0]}
                        </div>
                        <div>
                          <div className="font-medium text-ink group-hover:text-brand group-hover:underline">
                            {emp.firstName} {emp.lastName}
                          </div>
                          <div className="text-xs text-subtle flex items-center gap-1.5">
                            <span className="font-mono">{emp.employeeCode}</span>
                            <span>•</span>
                            <span>{emp.email}</span>
                          </div>
                        </div>
                      </button>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-medium text-ink">{emp.jobTitle}</div>
                      <div className="text-xs text-muted">{emp.departmentName || "No Department"}</div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 capitalize border border-emerald-200">
                        {emp.employmentStatus.replace("_", " ")}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <button
                        type="button"
                        onClick={() => openDetail(emp)}
                        className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-brand hover:underline sm:min-h-0"
                      >
                        <FileText size={13} /> View Documents
                      </button>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDetail(emp)}
                          title="View Details"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line text-muted hover:bg-canvas hover:text-ink sm:h-8 sm:w-8"
                        >
                          <Eye size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(emp)}
                          title="Edit Employee"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line text-muted hover:bg-canvas hover:text-ink sm:h-8 sm:w-8"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(emp)}
                          title="Delete Employee"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line text-muted hover:bg-red-50 hover:text-red-600 hover:border-red-200 sm:h-8 sm:w-8"
                        >
                          <Trash2 size={14} />
                        </button>
                        <Link
                          href={`/templates?employeeId=${emp.id}`}
                          className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas sm:min-h-0 sm:h-8"
                        >
                          Draft Contract
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {filtered.length > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-line bg-canvas/30 px-4 py-3 text-xs text-muted">
              <span>
                Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filtered.length)} of{" "}
                {filtered.length}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="compact"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <span>
                  Page {page} of {Math.ceil(filtered.length / PAGE_SIZE)}
                </span>
                <Button
                  type="button"
                  size="compact"
                  variant="secondary"
                  disabled={page * PAGE_SIZE >= filtered.length}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add Employee Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 w-full max-w-lg rounded-2xl border border-line bg-white p-5 shadow-xl sm:p-6">
            <h2 className="text-lg font-semibold text-ink">Add New Employee</h2>
            <p className="mt-1 text-sm text-muted">
              Create an employee profile to link contracts, agreements, and track employment.
            </p>

            <form onSubmit={handleCreate} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-ink">First Name</label>
                  <input
                    required
                    value={newFirstName}
                    onChange={(e) => setNewFirstName(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    placeholder="Jane"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-ink">Last Name</label>
                  <input
                    required
                    value={newLastName}
                    onChange={(e) => setNewLastName(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    placeholder="Doe"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-ink">Work Email</label>
                <input
                  required
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                  placeholder="jane.doe@company.com"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-ink">Job Title</label>
                  <input
                    required
                    value={newJobTitle}
                    onChange={(e) => setNewJobTitle(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    placeholder="Product Manager"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-ink">Department</label>
                  <select
                    value={newDeptId}
                    onChange={(e) => setNewDeptId(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                  >
                    <option value="">Select Department</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-ink">Phone (optional)</label>
                  <input
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    placeholder="+1 555 0100"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-ink">Hire Date</label>
                  <input
                    type="date"
                    value={newHireDate}
                    onChange={(e) => setNewHireDate(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="text-xs font-medium text-ink">Status</label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line bg-white px-3 text-sm sm:h-9"
                  >
                    <option value="active">Active</option>
                    <option value="onboarding">Onboarding</option>
                    <option value="on_leave">On Leave</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-ink">Type</label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line bg-white px-3 text-sm sm:h-9"
                  >
                    <option value="full_time">Full Time</option>
                    <option value="part_time">Part Time</option>
                    <option value="contract">Contract</option>
                    <option value="intern">Intern</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-ink">Manager</label>
                  <select
                    value={newManagerId}
                    onChange={(e) => setNewManagerId(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line bg-white px-3 text-sm sm:h-9"
                  >
                    <option value="">None</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.firstName} {emp.lastName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-ink">Annual Base Salary</label>
                  <input
                    type="number"
                    value={newSalary}
                    onChange={(e) => setNewSalary(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    placeholder="85000"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-ink">Currency</label>
                  <select
                    value={newCurrency}
                    onChange={(e) => setNewCurrency(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line bg-white px-3 text-sm sm:h-9"
                  >
                    <option value="USD">USD</option>
                    <option value="NGN">NGN</option>
                    <option value="GBP">GBP</option>
                    <option value="EUR">EUR</option>
                  </select>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit">Create Employee</Button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}

      {/* Employee Detail & Documents Modal */}
      {selectedEmployee && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 w-full max-w-2xl rounded-2xl border border-line bg-white p-5 shadow-xl sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lavender font-display text-base font-semibold text-brand">
                    {selectedEmployee.firstName[0]}
                    {selectedEmployee.lastName[0]}
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-ink">
                      {selectedEmployee.firstName} {selectedEmployee.lastName}
                    </h2>
                    <p className="text-xs text-muted">
                      <span className="font-mono">{selectedEmployee.employeeCode}</span> •{" "}
                      {selectedEmployee.jobTitle}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEmployee(null)}
                  className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-3 rounded-xl border border-line bg-canvas/40 p-4 text-sm sm:grid-cols-2">
                <div>
                  <span className="text-xs text-muted">Email</span>
                  <div className="font-medium text-ink">{selectedEmployee.email}</div>
                </div>
                <div>
                  <span className="text-xs text-muted">Phone</span>
                  <div className="font-medium text-ink">{selectedEmployee.phone || "—"}</div>
                </div>
                <div>
                  <span className="text-xs text-muted">Department</span>
                  <div className="font-medium text-ink">
                    {selectedEmployee.departmentName || "No Department"}
                  </div>
                </div>
                <div>
                  <span className="text-xs text-muted">Status & Type</span>
                  <div className="font-medium text-ink capitalize">
                    {selectedEmployee.employmentStatus.replace("_", " ")} •{" "}
                    {(selectedEmployee.employmentType || "full_time").replace("_", " ")}
                  </div>
                </div>
                <div>
                  <span className="text-xs text-muted">Compensation</span>
                  <div className="font-medium text-ink">
                    {selectedEmployee.salary != null
                      ? `${selectedEmployee.currency || "NGN"} ${selectedEmployee.salary.toLocaleString()}`
                      : "—"}
                  </div>
                </div>
                <div>
                  <span className="text-xs text-muted">Hire Date</span>
                  <div className="font-medium text-ink">
                    {selectedEmployee.hireDate
                      ? new Date(selectedEmployee.hireDate).toLocaleDateString()
                      : "—"}
                  </div>
                </div>
                {selectedEmployee.notes ? (
                  <div className="sm:col-span-2">
                    <span className="text-xs text-muted">Notes</span>
                    <div className="mt-0.5 text-ink whitespace-pre-wrap">
                      {selectedEmployee.notes}
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="mt-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-ink">
                    Personnel & Contract Documents ({employeeDocs.length})
                  </h3>
                  <Link
                    href={`/templates?employeeId=${selectedEmployee.id}`}
                    className="text-xs font-medium text-brand hover:underline"
                  >
                    + Draft Contract
                  </Link>
                </div>

                {detailLoading ? (
                  <p className="mt-3 text-sm text-muted">Loading documents...</p>
                ) : employeeDocs.length === 0 ? (
                  <p className="mt-3 rounded-lg border border-dashed border-line p-4 text-center text-sm text-muted">
                    No documents linked to this employee yet.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
                    {employeeDocs.map((doc) => (
                      <li key={doc.id}>
                        <Link
                          href={`/documents/${doc.id}`}
                          className="flex items-center justify-between px-4 py-3 text-sm hover:bg-canvas/50"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText size={15} className="shrink-0 text-brand" />
                            <span className="truncate font-medium text-ink">{doc.title}</span>
                          </div>
                          <span className="ml-3 shrink-0 rounded-full bg-canvas px-2 py-0.5 text-xs capitalize text-muted">
                            {doc.status}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  className="text-red-600 hover:bg-red-50"
                  onClick={() => handleDelete(selectedEmployee)}
                >
                  <Trash2 size={14} className="mr-1.5" /> Delete
                </Button>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => openEdit(selectedEmployee)}
                  >
                    <Pencil size={14} className="mr-1.5" /> Edit Employee
                  </Button>
                  <Button type="button" onClick={() => setSelectedEmployee(null)}>
                    Close
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Employee Modal */}
      {editingEmployee && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 w-full max-w-lg rounded-2xl border border-line bg-white p-5 shadow-xl sm:p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-ink">Edit Employee</h2>
                <button
                  type="button"
                  onClick={() => setEditingEmployee(null)}
                  className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleUpdate} className="mt-4 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium text-ink">First Name</label>
                    <input
                      required
                      value={editFirstName}
                      onChange={(e) => setEditFirstName(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink">Last Name</label>
                    <input
                      required
                      value={editLastName}
                      onChange={(e) => setEditLastName(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium text-ink">Work Email</label>
                    <input
                      required
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink">Phone</label>
                    <input
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                      placeholder="+234..."
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium text-ink">Job Title</label>
                    <input
                      required
                      value={editJobTitle}
                      onChange={(e) => setEditJobTitle(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink">Department</label>
                    <select
                      value={editDeptId}
                      onChange={(e) => setEditDeptId(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    >
                      <option value="">No Department</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="text-xs font-medium text-ink">Status</label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    >
                      <option value="active">Active</option>
                      <option value="onboarding">Onboarding</option>
                      <option value="on_leave">On Leave</option>
                      <option value="terminated">Terminated</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink">Type</label>
                    <select
                      value={editType}
                      onChange={(e) => setEditType(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    >
                      <option value="full_time">Full Time</option>
                      <option value="part_time">Part Time</option>
                      <option value="contractor">Contractor</option>
                      <option value="intern">Intern</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink">Annual Salary</label>
                    <input
                      type="number"
                      value={editSalary}
                      onChange={(e) => setEditSalary(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-ink">Notes</label>
                  <textarea
                    rows={3}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line p-3 text-sm focus:border-brand focus:outline-none"
                    placeholder="Optional internal notes..."
                  />
                </div>

                <div className="mt-6 flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setEditingEmployee(null)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={savingEdit}>
                    {savingEdit ? "Saving..." : "Save Changes"}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Manage Departments Modal */}
      {showDeptModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 w-full max-w-2xl rounded-2xl border border-line bg-white p-5 shadow-xl sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-ink">Manage Departments</h2>
                  <p className="text-xs text-muted">
                    Create, edit, or remove departments in your organization.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowDeptModal(false);
                    resetDeptForm();
                  }}
                  className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveDept} className="mt-4 rounded-xl border border-line bg-canvas/40 p-4 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                  {editingDept ? `Edit: ${editingDept.name}` : "New Department"}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    required
                    value={deptName}
                    onChange={(e) => setDeptName(e.target.value)}
                    placeholder="Department Name"
                    className="h-10 rounded-lg border border-line bg-white px-3 text-sm focus:border-brand focus:outline-none sm:col-span-2"
                  />
                  <input
                    required
                    value={deptCode}
                    onChange={(e) => setDeptCode(e.target.value)}
                    placeholder="Code (e.g. ENG)"
                    className="h-10 rounded-lg border border-line bg-white px-3 text-sm font-mono focus:border-brand focus:outline-none"
                  />
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={deptDesc}
                    onChange={(e) => setDeptDesc(e.target.value)}
                    placeholder="Description (optional)"
                    className="h-10 flex-1 rounded-lg border border-line bg-white px-3 text-sm focus:border-brand focus:outline-none"
                  />
                  <div className="flex gap-2">
                    {editingDept && (
                      <Button type="button" variant="secondary" onClick={resetDeptForm}>
                        Cancel
                      </Button>
                    )}
                    <Button type="submit" disabled={savingDept}>
                      {savingDept ? "Saving..." : editingDept ? "Update" : "Add"}
                    </Button>
                  </div>
                </div>
              </form>

              <div className="mt-4 max-h-72 overflow-y-auto divide-y divide-line rounded-xl border border-line">
                {departments.length === 0 ? (
                  <p className="p-4 text-center text-sm text-muted">No departments yet.</p>
                ) : (
                  departments.map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-ink">{d.name}</span>
                          <span className="rounded bg-canvas px-1.5 py-0.5 font-mono text-xs text-muted">
                            {d.code}
                          </span>
                          <span className="text-xs text-subtle">
                            • {d.employeeCount ?? 0} employees
                          </span>
                        </div>
                        {d.description ? (
                          <p className="truncate text-xs text-muted">{d.description}</p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEditDept(d)}
                          title="Edit Department"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-line text-muted hover:bg-canvas hover:text-ink"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDept(d)}
                          title="Delete Department"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-line text-muted hover:bg-red-50 hover:text-red-600 hover:border-red-200"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteEmp)}
        onClose={() => setConfirmDeleteEmp(null)}
        onConfirm={confirmEmployeeDeletion}
        title="Delete employee"
        description={
          confirmDeleteEmp
            ? `Delete ${confirmDeleteEmp.firstName} ${confirmDeleteEmp.lastName} (${confirmDeleteEmp.employeeCode})? This cannot be undone.`
            : ""
        }
        confirmLabel="Delete"
        busy={deletingBusy}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteDept)}
        onClose={() => setConfirmDeleteDept(null)}
        onConfirm={confirmDeptDeletion}
        title="Delete department"
        description={
          confirmDeleteDept
            ? `Delete department "${confirmDeleteDept.name}" (${confirmDeleteDept.code})?`
            : ""
        }
        confirmLabel="Delete"
        busy={deletingBusy}
      />
    </AppShell>
  );
}
