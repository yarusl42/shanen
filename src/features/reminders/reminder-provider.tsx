import { useRouter } from 'expo-router';
import { addDatabaseChangeListener } from 'expo-sqlite';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState } from 'react-native';

import { useDatabase } from '@/db/database-provider';

import { dismissShown, notifier, onReminderTap, showQuietlyWhileOpen } from './native';
import type { Reminder } from './planner';
import { createReminderService, type ReminderPermission } from './service';
import { getReminderSettings, saveReminderSettings, type ReminderSettings } from './settings';

type ReminderContextValue = {
  /** False where the device has no local notifications. */
  supported: boolean;
  settings: ReminderSettings;
  save: (settings: ReminderSettings) => void;
  /** Null until it is known. */
  permission: ReminderPermission | null;
  requestPermission: () => Promise<void>;
  /** The reminder that comes next, if any. */
  next: Reminder | null;
};

const ReminderContext = createContext<ReminderContextValue | null>(null);

/** Tables whose changes can add, move or remove a due review. */
const RELEVANT_TABLES = ['review_state', 'vocabulary', 'dictionary', 'audio_asset'];

/** Long enough to join the changes of one action, short enough to finish before the app closes. */
const CHANGE_DELAY = 300;

/** Keeps the reminders of the device in step with the reviews, and opens Training on a tap. */
export function ReminderProvider({ children }: PropsWithChildren) {
  const db = useDatabase();
  const router = useRouter();
  const service = useMemo(() => notifier && createReminderService({ db, notifier }), [db]);
  const [settings, setSettings] = useState(() => getReminderSettings(db));
  const [permission, setPermission] = useState<ReminderPermission | null>(null);
  const [next, setNext] = useState<Reminder | null>(null);

  const sync = useCallback(() => {
    if (!notifier || !service) return;
    // Reminders are an extra: when they fail, training must go on.
    const report = (reason: unknown) => console.warn('Could not update reminders', reason);
    notifier.getPermission().then(setPermission).catch(report);
    service.sync().then(setNext).catch(report);
  }, [service]);

  useEffect(() => {
    if (!service) return;
    showQuietlyWhileOpen();
    const clearShown = () => dismissShown().catch(() => {});
    clearShown();
    sync();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const changes = addDatabaseChangeListener(({ tableName }) => {
      if (!RELEVANT_TABLES.includes(tableName)) return;
      clearTimeout(timer);
      timer = setTimeout(sync, CHANGE_DELAY);
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') clearShown();
      // Permission, time zone and due words can all change while the app is away.
      if (state === 'active' || state === 'background') sync();
    });
    return () => {
      clearTimeout(timer);
      changes.remove();
      appState.remove();
    };
  }, [service, sync]);

  useEffect(() => {
    if (!service) return;
    return onReminderTap(({ at, modes, dictionaryIds }) =>
      router.dismissTo({
        pathname: '/training',
        params: {
          reminder: String(at),
          modes: modes.join(','),
          dictionaries: dictionaryIds.join(','),
        },
      })
    );
  }, [service, router]);

  const value = useMemo(
    (): ReminderContextValue => ({
      supported: service !== null,
      settings,
      save(changed) {
        saveReminderSettings(db, changed);
        setSettings(changed);
        sync();
      },
      permission,
      async requestPermission() {
        if (!notifier) return;
        setPermission(await notifier.requestPermission());
        sync();
      },
      next,
    }),
    [db, service, settings, permission, next, sync]
  );

  return <ReminderContext value={value}>{children}</ReminderContext>;
}

export function useReminders(): ReminderContextValue {
  const value = use(ReminderContext);
  if (value === null) throw new Error('useReminders must be used inside ReminderProvider');
  return value;
}
