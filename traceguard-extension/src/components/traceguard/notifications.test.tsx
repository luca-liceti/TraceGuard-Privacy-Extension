import i18n from '@/lib/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationDropdown } from './notifications';

const mocks = vi.hoisted(() => ({
    removeNotification: vi.fn(),
    clearAll: vi.fn(),
}));

vi.mock('@/lib/useStorage', () => ({
    useNotifications: () => ({
        notifications: [{
            id: 'notification-1',
            title: 'Tracker found',
            message: 'Three trackers loaded on this page.',
            timestamp: Date.now(),
            read: false,
            severity: 'warning',
        }],
        unreadCount: 1,
        markAsRead: vi.fn(),
        markAllAsRead: vi.fn(),
        removeNotification: mocks.removeNotification,
        clearAll: mocks.clearAll,
    }),
}));

describe('NotificationDropdown accessibility', () => {
    beforeEach(() => {
        mocks.removeNotification.mockReset();
        mocks.clearAll.mockReset();
    });

    it('names the bell trigger', () => {
        render(
            <MemoryRouter>
                <NotificationDropdown />
            </MemoryRouter>,
        );

        const bell = screen.getByRole('button', { name: i18n.t('Notifications') });
        expect(bell.getAttribute('title')).toBe(i18n.t('Notifications'));
    });

    it('removes a notification with Delete and has no nested button', async () => {
        render(
            <MemoryRouter>
                <NotificationDropdown />
            </MemoryRouter>,
        );

        const bell = screen.getByRole('button', { name: i18n.t('Notifications') });
        fireEvent.pointerDown(bell, { button: 0, ctrlKey: false, pointerType: 'mouse' });
        fireEvent.pointerUp(bell, { button: 0, ctrlKey: false, pointerType: 'mouse' });

        const item = await screen.findByRole('menuitem', { name: /Tracker found/ });
        expect(item.getAttribute('aria-keyshortcuts')).toBe('Delete');
        expect(within(item).queryAllByRole('button')).toHaveLength(0);

        fireEvent.keyDown(item, { key: 'Delete' });
        await waitFor(() => expect(mocks.removeNotification).toHaveBeenCalledWith('notification-1'));

        mocks.removeNotification.mockClear();
        const group = screen.getByRole('group', { name: 'Tracker found' });
        const dismiss = within(group).getByRole('menuitem', { name: 'Dismiss notification' });
        fireEvent.click(dismiss);
        await waitFor(() => expect(mocks.removeNotification).toHaveBeenCalledWith('notification-1'));
    });

    it('names the menu and uses the checked danger text token', async () => {
        render(
            <MemoryRouter>
                <NotificationDropdown />
            </MemoryRouter>,
        );

        const bell = screen.getByRole('button', { name: i18n.t('Notifications') });
        expect(bell).toHaveClass('focus-visible:ring-2');
        fireEvent.pointerDown(bell, { button: 0, ctrlKey: false, pointerType: 'mouse' });
        fireEvent.pointerUp(bell, { button: 0, ctrlKey: false, pointerType: 'mouse' });

        expect(await screen.findByRole('menu', { name: i18n.t('Notifications') })).toBeInTheDocument();
        expect(screen.getByText(i18n.t('Clear all notifications'))).toHaveClass('text-destructive-text');
    });

    it('asks before clearing every notification', async () => {
        render(
            <MemoryRouter>
                <NotificationDropdown />
            </MemoryRouter>,
        );

        const bell = screen.getByRole('button', { name: i18n.t('Notifications') });
        fireEvent.pointerDown(bell, { button: 0, ctrlKey: false, pointerType: 'mouse' });
        fireEvent.pointerUp(bell, { button: 0, ctrlKey: false, pointerType: 'mouse' });

        fireEvent.click(await screen.findByText(i18n.t('Clear all notifications')));
        expect(mocks.clearAll).not.toHaveBeenCalled();

        expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
        const actions = screen.getAllByRole('button', { name: i18n.t('Clear all notifications') });
        fireEvent.click(actions[actions.length - 1]);
        await waitFor(() => expect(mocks.clearAll).toHaveBeenCalledTimes(1));
    });
});
