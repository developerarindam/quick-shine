"use client";

import { LogOut, Monitor, Smartphone } from "lucide-react";
import { useState } from "react";
import { useConfirm, useToast } from "./overlays";
import { Badge, Button, Card, ListSkeleton, SectionTitle } from "./ui";
import { api, useApi } from "@/app/lib/api";
import { deviceName } from "@/app/lib/device";
import { fmtDate, fmtWhen } from "@/app/lib/format";

type Device = { _id: string; client: "web" | "app"; device?: string; ip?: string; createdAt: string; lastUsedAt?: string; current: boolean };

/** "Signed-in devices" on My profile: where this account is signed in, and signing devices out. */
export default function Devices() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, setData, reload } = useApi<Device[]>("/api/auth/sessions");
  const [busy, setBusy] = useState<string | null>(null);
  const others = (data || []).filter((d) => !d.current);

  const signOut = async (d: Device | "others") => {
    const many = d === "others";
    const ok = await confirm({
      title: many ? "Sign out all other devices?" : `Sign out ${deviceName(d.device) || "this device"}?`,
      message: many ? "Everyone using your account on another phone or computer has to sign in again." : "It will have to sign in again.",
      confirmText: "Sign out",
      danger: true,
    });
    if (!ok) return;
    setBusy(many ? "others" : d._id);
    try {
      await api(`/api/auth/sessions?${many ? "others=1" : `id=${d._id}`}`, { method: "DELETE" });
      setData((list) => list?.filter((x) => x.current || (!many && x._id !== d._id)));
      toast(many ? "Signed out of all other devices" : "Device signed out");
    } catch (e) {
      toast((e as Error).message, "error");
      reload();
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <SectionTitle
        action={
          others.length > 0 && (
            <Button size="sm" variant="outline" className="text-red-600" loading={busy === "others"} onClick={() => signOut("others")}>
              Sign out all others
            </Button>
          )
        }
      >
        Signed-in devices
      </SectionTitle>
      {!data ? (
        <ListSkeleton rows={2} />
      ) : (
        <Card className="divide-y divide-slate-100">
          {data.map((d) => {
            const Icon = /Android|iPhone|iPad/i.test(d.device || "") || d.client === "app" ? Smartphone : Monitor;
            return (
              <div key={d._id} className="flex items-center gap-3 px-4 py-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                  <Icon className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-medium text-slate-900">
                    <span className="truncate">
                      {deviceName(d.device) || "Unknown device"}
                      {d.client === "app" ? " (app)" : ""}
                    </span>
                    {d.current && <Badge tone="green">This device</Badge>}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    Signed in {fmtDate(d.createdAt)} · last active {fmtWhen(d.lastUsedAt || d.createdAt)}
                    {d.ip ? ` · ${d.ip}` : ""}
                  </p>
                </div>
                {!d.current && (
                  <Button size="sm" variant="outline" icon={<LogOut className="size-4" />} loading={busy === d._id} onClick={() => signOut(d)} aria-label="Sign out this device">
                    <span className="max-sm:hidden">Sign out</span>
                  </Button>
                )}
              </div>
            );
          })}
        </Card>
      )}
      <p className="mt-2 px-1 text-xs text-slate-500">Each device stays signed in for 7 days. Changing your password signs out every other device.</p>
    </>
  );
}
