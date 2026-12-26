import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Linking, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Button } from '@/components/button';
import { Choice } from '@/components/choice';
import { DialogScreen, dialogStyles } from '@/components/dialog-screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { ModeIcon } from '@/features/training/mode-icon';
import { TRAINING_MODES } from '@/features/training/modes';

import { useReminders } from './reminder-provider';
import { INTERVALS, isModeOn, setMode, type ReminderSettings } from './settings';

const formatMinutes = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : minutes === 60 ? '1 hour' : `${minutes / 60} hours`;

const formatHour = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

const formatTime = (time: number) =>
  new Date(time).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

export function RemindersScreen() {
  const router = useRouter();
  const { supported, settings, save, permission, requestPermission, next } = useReminders();
  const { quiet } = settings;
  const anyOn = TRAINING_MODES.some(({ id }) => isModeOn(settings, id));

  /** Asks for permission at the moment it is needed: when a mode is turned on. */
  const saveModes = (changed: ReminderSettings, on: boolean) => {
    save(changed);
    if (on && permission === 'askable') requestPermission();
  };

  return (
    <DialogScreen
      title="Reminders"
      closeLabel="Close"
      onClose={() => (router.canGoBack() ? router.back() : router.replace('/training'))}>
      <ScrollView contentContainerStyle={dialogStyles.form}>
        {!supported ? (
          <ThemedText>Reminders are not available on this device.</ThemedText>
        ) : (
          <>
            <ThemedText>
              Get a notification when words you have reviewed are due again. It shows how many, never
              the words themselves.
            </ThemedText>

            {anyOn && permission !== null && permission !== 'granted' && (
              <View style={styles.section}>
                <ThemedText themeColor="danger" accessibilityLiveRegion="polite">
                  Notifications are turned off for this app, so no reminders will appear.
                </ThemedText>
                {permission === 'askable' ? (
                  <Button label="Allow notifications" primary onPress={requestPermission} />
                ) : (
                  <Button label="Open settings" primary onPress={() => Linking.openSettings()} />
                )}
              </View>
            )}

            <View>
              <Toggle
                label="All modes, also ones added later"
                value={settings.allModes}
                onChange={(on) => saveModes({ ...settings, allModes: on }, on)}
              />
              {TRAINING_MODES.map(({ id, label }) => (
                <Toggle
                  key={id}
                  label={label}
                  icon={<ModeIcon mode={id} />}
                  value={isModeOn(settings, id)}
                  onChange={(on) => saveModes(setMode(settings, id, on), on)}
                />
              ))}
              <ThemedText type="small" themeColor="textSecondary">
                Turning a mode off only stops its reminders. Its review schedule stays the same.
              </ThemedText>
            </View>

            <View style={styles.section}>
              <ThemedText accessibilityRole="header" type="smallBold">
                At most one reminder every
              </ThemedText>
              <View style={styles.choices}>
                {INTERVALS.map((minutes) => (
                  <Choice
                    key={minutes}
                    role="radio"
                    label={formatMinutes(minutes)}
                    selected={settings.intervalMinutes === minutes}
                    onPress={() => save({ ...settings, intervalMinutes: minutes })}
                  />
                ))}
              </View>
            </View>

            <View style={styles.section}>
              <Toggle
                label="Quiet hours"
                value={quiet.enabled}
                onChange={(enabled) => save({ ...settings, quiet: { ...quiet, enabled } })}
              />
              {quiet.enabled && (
                <>
                  <HourPicker
                    label="From"
                    hour={quiet.start}
                    onChange={(start) => save({ ...settings, quiet: { ...quiet, start } })}
                  />
                  <HourPicker
                    label="Until"
                    hour={quiet.end}
                    onChange={(end) => save({ ...settings, quiet: { ...quiet, end } })}
                  />
                  <ThemedText type="small" themeColor="textSecondary">
                    {quiet.start === quiet.end
                      ? 'Both times are the same, so there are no quiet hours.'
                      : 'Reminders in this time wait until it ends.'}
                  </ThemedText>
                </>
              )}
            </View>

            {anyOn && permission === 'granted' && (
              <ThemedText accessibilityLiveRegion="polite" themeColor="textSecondary">
                {next
                  ? `Next reminder: ${formatTime(next.at)}. Android may show it a little later to save battery.`
                  : 'No reviews are scheduled in these modes yet.'}
              </ThemedText>
            )}
          </>
        )}
      </ScrollView>
    </DialogScreen>
  );
}

type ToggleProps = { label: string; icon?: ReactNode; value: boolean; onChange: (value: boolean) => void };

function Toggle({ label, icon, value, onChange }: ToggleProps) {
  return (
    <View style={styles.row}>
      {icon}
      <ThemedText style={styles.label}>{label}</ThemedText>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} />
    </View>
  );
}

type HourPickerProps = { label: string; hour: number; onChange: (hour: number) => void };

function HourPicker({ label, hour, onChange }: HourPickerProps) {
  return (
    <View style={styles.row}>
      <ThemedText style={styles.label}>{label}</ThemedText>
      <Choice
        role="button"
        label="−"
        accessibilityLabel={`${label}: one hour earlier`}
        onPress={() => onChange((hour + 23) % 24)}
      />
      <ThemedText accessibilityLiveRegion="polite" style={styles.hour}>
        {formatHour(hour)}
      </ThemedText>
      <Choice
        role="button"
        label="+"
        accessibilityLabel={`${label}: one hour later`}
        onPress={() => onChange((hour + 1) % 24)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.two,
  },
  choices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    gap: Spacing.two,
  },
  label: {
    flex: 1,
  },
  hour: {
    minWidth: 56,
    textAlign: 'center',
    fontWeight: 700,
  },
});
