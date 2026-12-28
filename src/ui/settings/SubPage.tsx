import type { ReactNode } from 'react';
import { BackButton, Screen } from '../layout.tsx';

export const SubPage = ({ title, children }: { title: string; children: ReactNode }) => (
  <Screen pushed title={title} left={<BackButton to="settings">Settings</BackButton>}>
    {children}
  </Screen>
);
