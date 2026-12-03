/** TEMPO-008 — Device delivery controls using the shared Button. State lives in hooks/use-push-delivery. Code map: code-map.md. */
"use client";
import { Button } from "@/components/ui/button";
import { usePushDelivery } from "./hooks/use-push-delivery";
/** TEMPO-008-F12 — NotificationSettings mounts controls; user actions delegate to the per-device hook. */
export function PushDelivery() {
  const { serverReady, devices, subscription, registration, message, enabled, busy, testState, toggle, testNotification } = usePushDelivery();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div>
        <p className="font-medium">Device notifications</p>
        <p className="text-xs text-muted-foreground">{message || (enabled ? "Enabled on this device" : "Allow Tempo to send reminders on this device.")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
      {enabled && subscription && serverReady && (
        <Button variant="outline" disabled={busy || testState !== null}
          onClick={() => void testNotification(subscription.endpoint)}>
          {testState === "sending" ? "Waiting for notification…" :
            testState === "cooldown" ? "Please wait…" : "Send test notification"}
        </Button>
      )}
      <Button variant="outline" disabled={!serverReady || !registration || devices === undefined || busy} onClick={() => void toggle()}>
        {enabled ? "Disable on this device" : "Enable notifications"}
      </Button>
      </div>
    </div>
  );
}
