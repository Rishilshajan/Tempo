/** TEMPO-008 — Per-device service-worker lifecycle, registration and test delivery. Code map: code-map.md. */
"use client";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
/** TEMPO-008-F11 — PushDelivery renders this model; only user actions request permission or send a test. */
export function usePushDelivery() {
  const mounted = useRef(true);
  const cleanupTest = useRef<(() => void) | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; cleanupTest.current?.(); };
  }, []);
  const serverReady = useQuery(api.notifications.pushReady, {});
  const devices = useQuery(api.notifications.pushDevices, {});
  const register = useMutation(api.notifications.registerPush);
  const unregister = useMutation(api.notifications.unregisterPush);
  const sendTest = useMutation(api.notifications.sendTestPush);
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [message, setMessage] = useState("Checking this device…");
  const [busy, setBusy] = useState(false);
  const [testState, setTestState] = useState<"sending" | "cooldown" | null>(null);
  const enabled = Boolean(subscription && devices?.some((device) => device.endpoint === subscription.endpoint));

  useEffect(() => {
    let cancelled = false;
    let stopWatching = () => {};
    /** TEMPO-008-F13 — Refreshes support, permission and subscription on mount/device focus. */
    async function prepare() {
      if (serverReady === undefined) return;
      if (!vapidKey || !serverReady) {
        setMessage("Push delivery hasn’t been configured for this deployment.");
        return;
      }
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setMessage("Push is unavailable here. On iPhone and iPad, open Tempo from your Home Screen.");
        return;
      }
      try {
        const worker = await navigator.serviceWorker.register("/tempo-push-sw.js", { scope: "/tempo-push/" });
        const current = await worker.pushManager.getSubscription();
        if (cancelled) return;
        setSubscription(current);
        if (worker.active) {
          setRegistration(worker);
        } else {
          const installing = worker.installing ?? worker.waiting;
          stopWatching();
          const activated = () => {
            if (cancelled) return;
            if (installing?.state === "activated") setRegistration(worker);
            if (installing?.state === "redundant") setMessage("This device couldn’t start the push service.");
          };
          if (installing) {
            installing.addEventListener("statechange", activated);
            stopWatching = () => installing.removeEventListener("statechange", activated);
          }
        }
        setMessage(Notification.permission === "denied" ? "Notifications are blocked. Allow them in your browser or device settings." : "");
      } catch {
        if (!cancelled) setMessage("This device couldn’t start the push service.");
      }
    }
    void prepare();
    const refresh = () => { void prepare(); };
    window.addEventListener("focus", refresh);
    return () => { cancelled = true; stopWatching(); window.removeEventListener("focus", refresh); };
  }, [serverReady]);

  /** TEMPO-008-F14 — Enables/disables this device only; other registered devices remain enabled. */
  async function toggle() {
    if (!registration || !vapidKey) return;
    setBusy(true);
    try {
      if (enabled && subscription) {
        await unregister({ endpoint: subscription.endpoint });
        await subscription.unsubscribe();
        setSubscription(null);
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setMessage(permission === "denied" ? "Notifications are blocked. Allow them in your browser or device settings." : "Notification permission is required.");
        return;
      }
      const current = subscription ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidKey,
      });
      setSubscription(current);
      const { keys } = current.toJSON();
      if (!keys?.p256dh || !keys.auth) throw new Error("Missing subscription keys");
      await register({
        endpoint: current.endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        platform: /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "mobile" : "desktop",
      });
      setMessage("");
    } catch {
      toast.error("Could not update push delivery. Try again.");
    } finally {
      setBusy(false);
    }
  }

  /** TEMPO-008-F15 — Sends an endpoint-specific test and awaits the service worker acknowledgement. */
  async function testNotification(endpoint: string) {
    const requestId = crypto.randomUUID();
    setTestState("sending");
    let timeout: number | undefined;
    let onMessage: ((event: MessageEvent) => void) | undefined;
    let cancelWait = () => {};
    try {
      const shown = new Promise<boolean>((resolve) => {
        cancelWait = () => resolve(false);
        onMessage = ({ data }) => {
          if (data?.type === "tempo-test-push-shown" && data.tag === `test:${requestId}`)
            resolve(true);
        };
        navigator.serviceWorker.addEventListener("message", onMessage);
        timeout = window.setTimeout(() => resolve(false), 20_000);
      });
      cleanupTest.current = () => {
        cancelWait();
        if (onMessage) navigator.serviceWorker.removeEventListener("message", onMessage);
        window.clearTimeout(timeout);
      };
      const wait = await sendTest({ endpoint, requestId });
      if (wait === 0) {
        const displayed = await shown;
        if (!mounted.current) return;
        if (displayed) toast.success("Test notification displayed.");
        else toast.error("This browser didn’t confirm the test notification.");
      }
      if (!mounted.current) return;
      setTestState("cooldown");
      await new Promise<void>(resolve => {
        const previous = cleanupTest.current;
        const timer = window.setTimeout(resolve, wait || 5000);
        cleanupTest.current = () => { previous?.(); window.clearTimeout(timer); resolve(); };
      });
    } catch {
      if (mounted.current) toast.error("Could not send a test notification. Try again.");
    } finally {
      if (onMessage) navigator.serviceWorker.removeEventListener("message", onMessage);
      window.clearTimeout(timeout);
      cleanupTest.current = null;
      if (mounted.current) setTestState(null);
    }
  }

  return { serverReady, devices, subscription, registration, message, enabled, busy, testState, toggle, testNotification };
}
