import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsPage from './SettingsPage';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
// The settings frame reaches the i18n module, which initialises i18next: the mock above replaces react-i18next, so it must not load.
vi.mock('../../i18n', () => ({ SUPPORTED_LANGUAGES: [{ code: 'en', nativeLabel: 'English' }] }));
vi.mock('./ProfileTab', () => ({ default: () => <div>profile-tab</div> }));
vi.mock('./SecurityTab', () => ({ default: () => <div>security-tab</div> }));
vi.mock('./NotificationsTab', () => ({ default: () => <div>notifications-tab</div> }));
vi.mock('./AppearanceTab', () => ({ default: () => <div>appearance-tab</div> }));
vi.mock('./ConnectedAppsTab', () => ({ default: () => <div>connected-apps-tab</div> }));

const auth = vi.hoisted(() => ({ hasPassword: true }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => false, profile: { id: 'u1', has_password: auth.hasPassword } }),
}));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features: { aiMcp: false } } }) }));

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/settings/:tab" element={<SettingsPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('My account', () => {
  beforeEach(() => {
    auth.hasPassword = true;
  });

  it('shows the Security tab to a person who has a password', () => {
    renderAt('/settings/security');
    expect(screen.getByRole('tab', { name: 'tabs.security' })).toBeInTheDocument();
    expect(screen.getByText('security-tab')).toBeInTheDocument();
  });

  it('opens the profile at the Security address of a person without a password', () => {
    auth.hasPassword = false;
    renderAt('/settings/security');
    expect(screen.queryByRole('tab', { name: 'tabs.security' })).not.toBeInTheDocument();
    expect(screen.getByText('profile-tab')).toBeInTheDocument();
  });

  it('has no About tab: its former address opens the profile', () => {
    renderAt('/settings/about');
    expect(screen.queryByRole('tab', { name: 'tabs.about' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['tabs.profile', 'tabs.security', 'tabs.notifications', 'tabs.appearance']);
    expect(screen.getByText('profile-tab')).toBeInTheDocument();
  });
});
