"use client";

import { useState } from "react";
import { KeyRound, RotateCcw, ShieldCheck, Smartphone } from "lucide-react";
import { useSession } from "@/app/components/AppShell";
import { useConfirm, useToast } from "@/app/components/overlays";
import { Avatar, Badge, Button, Card, ErrorState, ListSkeleton, Page, SectionTitle, Select, Switch, cn } from "@/app/components/ui";
import { api, useApi } from "@/app/lib/api";
import { PERMISSIONS, ROLES as ALL_ROLES, ROLE_LABEL, type PermKey, type PermMatrix, type PermRole, type Role } from "@/app/lib/roles";

type Data = { matrix: PermMatrix; defaults: PermMatrix };
const ROLES: PermRole[] = ["MANAGER", "USER"];

export default function PermissionsClient() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, setData, error, reload } = useApi<Data>("/api/permissions");
  const [saving, setSaving] = useState<string | null>(null);

  const save = async (body: unknown, key: string) => {
    setSaving(key);
    try {
      setData(await api<Data>("/api/permissions", { method: "PUT", body }));
    } catch (e) {
      toast((e as Error).message, "error");
      reload();
    } finally {
      setSaving(null);
    }
  };

  const toggle = (role: PermRole, key: PermKey, value: boolean) => {
    if (!data) return;
    const matrix = { ...data.matrix, [role]: { ...data.matrix[role], [key]: value } };
    setData({ ...data, matrix }); // show it straight away
    save({ matrix }, `${role}.${key}`);
  };

  const reset = async () => {
    const ok = await confirm({ title: "Reset permissions?", message: "Admins and Staff go back to the standard permissions.", confirmText: "Reset" });
    if (ok) {
      await save({ reset: true }, "reset");
      toast("Permissions reset");
    }
  };

  return (
    <Page
      title="Permissions"
      subtitle="What Admins and Staff are allowed to do"
      back="/dashboard/more"
      actions={
        <Button size="sm" variant="outline" icon={<RotateCcw className="size-4" />} onClick={reset} loading={saving === "reset"}>
          Reset
        </Button>
      }
    >
      <p className="mb-3 flex items-start gap-2 rounded-xl bg-brand-50 px-3 py-2.5 text-sm text-brand-800">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <span>
          The Super Admin can always do everything. Changes apply to the next thing a person does — their menus update when they reopen the app.
        </span>
      </p>
      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton rows={6} />
      ) : (
        <Card className="divide-y divide-slate-100">
          <div className="hidden items-center gap-4 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-400 sm:flex">
            <span className="flex-1">Permission</span>
            {ROLES.map((r) => (
              <span key={r} className="w-16 text-center">
                {ROLE_LABEL[r]}
              </span>
            ))}
          </div>
          {PERMISSIONS.map((p) => (
            <div key={p.key} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900">{p.label}</p>
                <p className="text-xs text-slate-500">{p.hint}</p>
              </div>
              <div className="flex gap-6 sm:gap-4">
                {ROLES.map((r) => {
                  const on = data.matrix[r][p.key];
                  const changed = on !== data.defaults[r][p.key];
                  return (
                    <label key={r} className="flex items-center gap-2 sm:w-16 sm:justify-center">
                      <span className={cn("text-sm text-slate-600 sm:hidden", changed && "font-semibold text-brand-700")}>{ROLE_LABEL[r]}</span>
                      <Switch checked={on} onChange={(v) => toggle(r, p.key, v)} label={`${ROLE_LABEL[r]}: ${p.label}`} />
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </Card>
      )}

      <OnlinePayeeSetting />

      <TwoStepPolicy />
    </Page>
  );
}

/* ───────────── Two-step sign-in: who must use it, who has it, reset ───────────── */

type Policy = { roles: Role[]; people: { _id: string; name: string; role: Role; enabled: boolean }[] };

function TwoStepPolicy() {
  const me = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, setData, reload } = useApi<Policy>("/api/auth/2fa/policy");
  const [busy, setBusy] = useState<string | null>(null);

  const toggle = async (role: Role, on: boolean) => {
    if (!data) return;
    const roles = on ? [...data.roles, role] : data.roles.filter((r) => r !== role);
    setData({ ...data, roles });
    setBusy(role);
    try {
      setData(await api<Policy>("/api/auth/2fa/policy", { method: "PUT", body: { roles } }));
    } catch (e) {
      toast((e as Error).message, "error");
      reload();
    } finally {
      setBusy(null);
    }
  };

  const reset = async (p: Policy["people"][number]) => {
    const ok = await confirm({
      title: `Reset two-step sign-in for ${p.name}?`,
      message: "Use this when they lost their phone. They're signed out everywhere and set it up again with a new phone.",
      confirmText: "Reset",
      danger: true,
    });
    if (!ok) return;
    setBusy(p._id);
    try {
      await api(`/api/users/${p._id}/two-factor`, { method: "DELETE" });
      toast(`Reset for ${p.name}`);
      reload();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <SectionTitle>Two-step sign-in</SectionTitle>
      {!data ? (
        <ListSkeleton rows={3} />
      ) : (
        <>
          <Card className="divide-y divide-slate-100">
            <div className="px-4 py-3">
              <p className="font-medium text-slate-900">Required for</p>
              <p className="text-xs text-slate-500">Anyone in these roles who hasn&apos;t set it up is asked to at their next sign-in.</p>
            </div>
            {ALL_ROLES.map((r) => (
              <label key={r} className="flex items-center gap-3 px-4 py-3">
                <span className="flex-1 text-sm font-medium text-slate-700">{ROLE_LABEL[r]}</span>
                <Switch checked={data.roles.includes(r)} onChange={(v) => busy !== r && toggle(r, v)} label={`Require two-step sign-in for ${ROLE_LABEL[r]}`} />
              </label>
            ))}
          </Card>
          <Card className="mt-3 divide-y divide-slate-100">
            {data.people.map((p) => (
              <div key={p._id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={p.name} className="size-9 text-xs" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">{p.name}</p>
                  <p className="text-xs text-slate-500">{ROLE_LABEL[p.role]}</p>
                </div>
                {p.enabled ? (
                  <Badge tone="green">On</Badge>
                ) : data.roles.includes(p.role) ? (
                  <Badge tone="amber">Set up at next sign-in</Badge>
                ) : (
                  <Badge>Off</Badge>
                )}
                {/* your own is managed from My profile */}
                {p.enabled && p._id !== me.id && (
                  <Button size="sm" variant="outline" icon={<KeyRound className="size-4" />} loading={busy === p._id} onClick={() => reset(p)} aria-label={`Reset for ${p.name}`}>
                    <span className="max-sm:hidden">Reset</span>
                  </Button>
                )}
              </div>
            ))}
          </Card>
        </>
      )}
    </>
  );
}

/* ───────────── Whose account online payments go to ───────────── */

function OnlinePayeeSetting() {
  const toast = useToast();
  const settings = useApi<{ onlinePayee: { _id: string; name: string } | null }>("/api/settings");
  const team = useApi<{ _id: string; name: string; role: Role }[]>("/api/users?lite=1");
  const [saving, setSaving] = useState(false);
  const current = settings.data?.onlinePayee;

  const change = async (id: string) => {
    setSaving(true);
    try {
      settings.setData(await api<{ onlinePayee: { _id: string; name: string } | null }>("/api/settings", { method: "PUT", body: { onlinePayeeId: id } }));
      toast("Online payments will go to the new account");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <SectionTitle>Online payments</SectionTitle>
      <Card className="space-y-3 p-4">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
            <Smartphone className="size-[18px]" />
          </span>
          <p className="text-sm text-slate-600">
            Every UPI / online payment — and every online expense — is booked to this person&apos;s account, whoever enters it. Changing someone&apos;s
            name or email doesn&apos;t affect this.
          </p>
        </div>
        {settings.data && !current && (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
            No account is set — online payments go to whoever enters them. Pick one below.
          </p>
        )}
        <Select value={current?._id || ""} disabled={saving || !team.data} onChange={(e) => e.target.value && change(e.target.value)} aria-label="Online payments go to">
          {!current && <option value="">Choose a person…</option>}
          {(team.data || []).map((u) => (
            <option key={u._id} value={u._id}>
              {u.name} · {ROLE_LABEL[u.role]}
            </option>
          ))}
        </Select>
        <p className="text-xs text-slate-500">Applies to payments entered from now on — earlier ones stay with whoever received them.</p>
      </Card>
    </>
  );
}

