/** TEMPO-008 — Preference state, draft recovery, validation and guarded saves. Code map: code-map.md. */
"use client";
import { useUser } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { NotificationPreferences } from "../../../../convex/notificationFields";
import { notificationPreferenceIssue, notificationPreferencesEqual } from "@/lib/validation/notification-preferences";

/** TEMPO-008-F03 — NotificationSettings calls once; subscriptions and drafts update this model. */
export function useReminderPreferences(onInAppDraftChange: (value: boolean | undefined) => void) {
  const { user } = useUser();
  const saved = useQuery(api.notifications.preferences, {});
  const readiness = useQuery(api.notifications.reminderStatus, {});
  const save = useMutation(api.notifications.savePreferences);
  const [draft, setDraft] = useState<Partial<NotificationPreferences>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);
  const restored = useRef<string | null>(null);
  const key = user ? `tempo:reminder-draft:${user.id}` : null;
  const preferences = saved ? { ...saved, ...draft } : null;
  const changed = !!saved && !!preferences && !notificationPreferencesEqual(saved, preferences);
  const issue = preferences ? notificationPreferenceIssue(preferences) : null;

  useEffect(() => {
    if (!key || !saved || restored.current === key) return;
    restored.current = key;
    setDraft({});
    onInAppDraftChange(undefined);
    try {
      const cached: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null");
      if (!cached || typeof cached !== "object" || Array.isArray(cached)) return;
      const recovered = Object.fromEntries(Object.entries(cached).filter(([field, value]) => {
        const sample = saved[field as keyof NotificationPreferences];
        return sample !== undefined && (Array.isArray(sample) ? Array.isArray(value) && value.every(item => typeof item === "number") : typeof sample === typeof value);
      })) as Partial<NotificationPreferences>;
      setDraft(recovered);
      onInAppDraftChange(recovered.inApp);
    } catch { /* Storage is optional; the live form still works without it. */ }
  }, [key, saved, onInAppDraftChange]);

  useEffect(() => () => onInAppDraftChange(undefined), [onInAppDraftChange]);
  useEffect(() => {
    if (!changed) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const navigate = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest("a, button") : null;
      if (!target || target.getAttribute("aria-current") === "page" || target.getAttribute("aria-pressed") === "true") return;
      // AI opens a modal over Settings; it does not navigate away or discard the draft.
      if (target.getAttribute("data-workspace-overlay") === "ai") return;
      const navigation = target.closest('[aria-label="Workspace navigation"], [aria-label="Mobile workspace navigation"], [aria-label="Settings sections"]');
      if (target.tagName !== "A" && !navigation) return;
      // Opening the domain chooser does not leave Settings.
      if (navigation?.getAttribute("aria-label") !== "Settings sections" && target.textContent?.trim() === "Domains") return;
      if (!window.confirm("Your reminder settings have not been saved. Leave this page? Your draft will be kept for this tab.")) {
        event.preventDefault(); event.stopImmediatePropagation();
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", navigate, true);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", navigate, true); };
  }, [changed]);

  /** TEMPO-008-F04 — Field controls update a recoverable draft; reverting values clears dirty status. */
  function update<K extends keyof NotificationPreferences>(field: K, value: NotificationPreferences[K]) {
    const next = { ...draft, [field]: value };
    setDraft(next); setError(null);
    try { if (key) sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* Optional recovery storage. */ }
  }

  /** TEMPO-008-F05 — Save validates shared rules first and retains draft/errors on failure. */
  async function submit() {
    if (!preferences || saving.current) return;
    if (issue) { setError(issue); return; }
    saving.current = true; setBusy(true); setError(null);
    try {
      await save({ preferences });
      setDraft({});
      try { if (key) sessionStorage.removeItem(key); } catch { /* Optional recovery storage. */ }
      onInAppDraftChange(undefined);
      toast.success("Notification settings saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save notification settings. Please try again.");
    } finally { saving.current = false; setBusy(false); }
  }
  return { preferences, readiness, busy, changed, issue, error, update, submit };
}
