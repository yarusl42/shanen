import { getSetting, setSetting } from '@/db/settings';
import type { AppDatabase } from '@/db/types';
import { TRAINING_MODES, type TrainingModeId } from '@/features/training/modes';

export type QuietHours = {
  enabled: boolean;
  /** Hours from 0 to 23, local time. The end may be on the next day. */
  start: number;
  end: number;
};

export type ReminderSettings = {
  /** Also covers modes that are added to the app later. */
  allModes: boolean;
  /** A mode that is not listed is off, so a new mode never starts reminding on its own. */
  modes: Partial<Record<TrainingModeId, boolean>>;
  /** Reviews that become due within this time share one reminder. */
  intervalMinutes: number;
  quiet: QuietHours;
};

/** All divide a day evenly. */
export const INTERVALS = [15, 60, 180, 360, 720] as const;

export const DEFAULT_REMINDERS: ReminderSettings = {
  allModes: false,
  modes: {},
  intervalMinutes: 60,
  quiet: { enabled: true, start: 22, end: 8 },
};

export function isModeOn(settings: ReminderSettings, mode: TrainingModeId): boolean {
  return settings.allModes || settings.modes[mode] === true;
}

/** Turning one mode off while all are on keeps the other current modes on. */
export function setMode(
  settings: ReminderSettings,
  mode: TrainingModeId,
  on: boolean
): ReminderSettings {
  const modes = Object.fromEntries(
    TRAINING_MODES.map(({ id }) => [id, id === mode ? on : isModeOn(settings, id)])
  );
  return { ...settings, allModes: settings.allModes && on, modes };
}

const isHour = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 23;

/** Falls back to the default for every part that is missing or unusable. */
export function parseReminderSettings(stored: string | null): ReminderSettings {
  let value: Partial<ReminderSettings> | null = null;
  try {
    value = stored === null ? null : JSON.parse(stored);
  } catch {
    // The defaults are used.
  }
  const { allModes, modes, intervalMinutes, quiet } = value ?? {};
  return {
    allModes: allModes === true,
    modes: Object.fromEntries(TRAINING_MODES.map(({ id }) => [id, modes?.[id] === true])),
    intervalMinutes:
      INTERVALS.find((minutes) => minutes === intervalMinutes) ?? DEFAULT_REMINDERS.intervalMinutes,
    quiet:
      quiet && isHour(quiet.start) && isHour(quiet.end)
        ? { enabled: quiet.enabled === true, start: quiet.start, end: quiet.end }
        : DEFAULT_REMINDERS.quiet,
  };
}

export function getReminderSettings(db: AppDatabase): ReminderSettings {
  return parseReminderSettings(getSetting(db, 'reminders'));
}

export function saveReminderSettings(db: AppDatabase, settings: ReminderSettings) {
  setSetting(db, 'reminders', JSON.stringify(settings));
}
