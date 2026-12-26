import { getPlatformCapabilities } from "./capabilities";
import type { DeadlineTransport } from "./notificationTransport";

/** Desktop scheduled notifications are immediate in Tauri, so never call them. */
export function createTauriDeadlineTransport(): DeadlineTransport {
  const { isAndroid, isIOS } = getPlatformCapabilities();
  const supported = isAndroid || isIOS;
  const plugin = () => import("@tauri-apps/plugin-notification");
  const core = () => import("@tauri-apps/api/core");
  if (isIOS) {
    const invoke = async <T>(command: string, args?: Record<string, unknown>) =>
      (await core()).invoke<T>(`plugin:personal-mobile|${command}`, args);
    return {
      supported: true, maxPending: 64,
      permission: () => invoke("permission"),
      requestPermission: () => invoke("request_permission"),
      exactPermission: async () => true,
      openExactSettings: async () => {},
      pending: () => invoke("pending"),
      cancel: ids => invoke("cancel", { ids }),
      schedule: row => invoke("schedule", { id: row.id, title: row.title, body: row.body, epoch: Date.parse(row.at) / 1000 }),
    };
  }
  return {
    supported,
    async permission() { return supported && (await plugin()).isPermissionGranted(); },
    async exactPermission() { return supported && (await core()).invoke<boolean>("deadline_exact_alarm_status"); },
    async requestPermission() { return supported && (await (await plugin()).requestPermission()) === "granted"; },
    async openExactSettings() { if (supported) await (await core()).invoke("deadline_open_exact_alarm_settings"); },
    async pending() { return supported ? (await plugin()).pending() : []; },
    async cancel(ids) { if (supported && ids.length) await (await plugin()).cancel(ids); },
    async schedule(notification) {
      if (!supported) throw new Error("예약 알림은 Android 또는 iOS 앱에서 사용할 수 있습니다.");
      const { Schedule } = await plugin();
      const options = {
        id: notification.id, title: notification.title, body: notification.body,
        schedule: Schedule.at(new Date(notification.at), false, true),
      };
      // 2.3.3's alarm receiver reads sourceJson with a plain ObjectMapper.
      // A JSObject extra map crashes there even though batch/pending succeeded.
      // Ownership stays in our local journal; persist only native-safe fields.
      // In pinned 2.3.3, show/notify schedules but does not append to the mobile
      // pending store. batch does, and expects sourceJson for storage/readback.
      // Await it and verify pending() instead of treating sendNotification(void)
      // as proof of a durable OS reservation.
      await (await core()).invoke("plugin:notification|batch", {
        notifications: [{ ...options, sourceJson: JSON.stringify(options) }],
      });
    },
  };
}
