import { act } from 'react';
import { Linking } from 'react-native';
import { createRoot } from 'test-renderer';
import RequestFeature from '../src/app/(app)/request-feature';
import { t } from '../src/lib/i18n';
import { SUPPORT_EMAIL } from '../src/lib/account';

const mockRequest = jest.fn();
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: { request: mockRequest } }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn().mockReturnValueOnce('first-id').mockReturnValue('new-id') }));

test('empty requests are disabled, failed sends retain text and offer email, retry saves once', async () => {
    const root = createRoot();
    const mail = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    mockRequest.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: true });
    await act(async () => root.render(<RequestFeature />));
    const button = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && n.props.onClick)[0];
    const send = () => button(t('app.smartCut.feedback.send'));
    const field = () => root.container.queryAll(n => n.props.multiline && n.props.onChangeText)[0];
    const click = (node: ReturnType<typeof button>) => node.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 });
    expect(send().props.accessibilityState.disabled).toBe(true);
    await act(async () => field().props.onChangeText('  Tags & folders  '));
    await act(async () => { click(send()); click(send()); });
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(field().props.value ?? field().props.text).toBe('  Tags & folders  ');
    await act(async () => click(button(t('help.emailsupport', { value1: SUPPORT_EMAIL }))));
    expect(mail).toHaveBeenCalledWith('mailto:' + SUPPORT_EMAIL + '?subject=Request%20a%20feature&body=Tags%20%26%20folders');
    await act(async () => click(send()));
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(mockRequest.mock.calls[1]).toEqual(mockRequest.mock.calls[0]);
    const [path, init] = mockRequest.mock.calls[0];
    expect(path).toBe('/api/v1/support/tickets');
    expect(JSON.parse(init.body)).toEqual({ subject: 'Request a feature', category: 'other', body: 'Tags & folders' });
    expect(root.container.queryAll(n => n.props.children === t('app.smartCut.feedback.thanks')).length).toBeGreaterThan(0);
    mail.mockRestore();
    await act(async () => root.unmount());
});
