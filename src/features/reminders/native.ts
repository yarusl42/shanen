import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { ID_PREFIX, type Reminder } from './planner';
import type { Notifier, ReminderPermission } from './service';

const CHANNEL_ID = 'reviews';

/** Android only asks for permission once a channel exists. */
async function createChannel() {
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Review reminders',
    description: 'Tells you when words are due for review',
    importance: AndroidImportance.DEFAULT,
  });
}

async function readPermission({
  granted,
  canAskAgain,
}: Notifications.NotificationPermissionsStatus): Promise<ReminderPermission> {
  if (!granted) return canAskAgain ? 'askable' : 'blocked';
  const channel = await Notifications.getNotificationChannelAsync(CHANNEL_ID);
  return channel?.importance === AndroidImportance.NONE ? 'blocked' : 'granted';
}

/** The content is stored as text: the system may change the types of nested values. */
function readReminder({ content }: Notifications.NotificationRequest): Reminder | null {
  try {
    const stored = content.data?.reminder;
    return typeof stored === 'string' ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

/** Null where local notifications do not exist. */
export const notifier: Notifier | null =
  Platform.OS === 'web'
    ? null
    : {
        async getPermission() {
          return readPermission(await Notifications.getPermissionsAsync());
        },

        async requestPermission() {
          await createChannel();
          return readPermission(await Notifications.requestPermissionsAsync());
        },

        async getScheduled() {
          const requests = await Notifications.getAllScheduledNotificationsAsync();
          return requests
            .filter(({ identifier }) => identifier.startsWith(ID_PREFIX))
            .map((request) => ({ id: request.identifier, reminder: readReminder(request) }));
        },

        async schedule(reminder) {
          await createChannel();
          await Notifications.scheduleNotificationAsync({
            identifier: reminder.id,
            content: {
              title: reminder.title,
              body: reminder.body,
              data: { reminder: JSON.stringify(reminder) },
            },
            trigger: {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: reminder.at,
              channelId: CHANNEL_ID,
            },
          });
        },

        async cancel(id) {
          await Notifications.cancelScheduledNotificationAsync(id);
        },
      };

/** While the app is open, a reminder only goes to the notification list, without a sound. */
export function showQuietlyWhileOpen() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

/** Shown reminders are out of date once the app is open. */
export async function dismissShown() {
  await Notifications.dismissAllNotificationsAsync();
}

/** Also reports the tap that started the app. Returns a function that stops listening. */
export function onReminderTap(callback: (reminder: Reminder) => void): () => void {
  const handle = ({ notification }: Notifications.NotificationResponse) => {
    Notifications.clearLastNotificationResponse();
    const reminder = readReminder(notification.request);
    if (reminder) callback(reminder);
  };
  const first = Notifications.getLastNotificationResponse();
  if (first) handle(first);
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}
