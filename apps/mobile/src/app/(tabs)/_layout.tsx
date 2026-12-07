import { TabList, TabSlot, TabTrigger, Tabs } from 'expo-router/ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CreateButton, TabBarShell, TabButton } from '@/components/tab-bar';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs>
      <TabSlot />
      {/* Hidden native list: our animated floating bar below renders the triggers */}
      <TabList style={{ display: 'none' }}>
        <TabTrigger name="index" href="/" />
        <TabTrigger name="discover" href="/discover" />
        <TabTrigger name="create" href="/create" />
        <TabTrigger name="rewards" href="/rewards" />
        <TabTrigger name="profile" href="/profile" />
      </TabList>
      <TabBarShell bottom={Math.max(insets.bottom, 10)}>
        <TabTrigger name="index" asChild>
          <TabButton icon="home-outline" iconFocused="home" label="Home" />
        </TabTrigger>
        <TabTrigger name="discover" asChild>
          <TabButton icon="compass-outline" iconFocused="compass" label="Discover" />
        </TabTrigger>
        <TabTrigger name="create" asChild>
          <CreateButton />
        </TabTrigger>
        <TabTrigger name="rewards" asChild>
          <TabButton icon="paw-outline" iconFocused="paw" label="Rewards" />
        </TabTrigger>
        <TabTrigger name="profile" asChild>
          <TabButton icon="person-outline" iconFocused="person" label="Me" />
        </TabTrigger>
      </TabBarShell>
    </Tabs>
  );
}
