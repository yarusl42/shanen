import { NativeTabs } from 'expo-router/native-tabs';

import { useTheme } from '@/hooks/use-theme';

export default function AppTabs() {
  const theme = useTheme();

  return (
    <NativeTabs
      backgroundColor={theme.background}
      indicatorColor={theme.backgroundSelected}
      labelStyle={{ selected: { color: theme.text } }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Words</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="book" md="menu_book" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="training">
        <NativeTabs.Trigger.Label>Training</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="rectangle.on.rectangle" md="school" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="reader">
        <NativeTabs.Trigger.Label>Reader</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="text.book.closed" md="auto_stories" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="videos">
        <NativeTabs.Trigger.Label>Videos</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="play.rectangle" md="smart_display" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
