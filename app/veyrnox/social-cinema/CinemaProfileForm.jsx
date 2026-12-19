'use client';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { Button } from '../_components/Button';
import { HandleField, HandleNotice } from '../_components/HandleField';
import { handleRefusalKey, useHandleForm } from '../_lib/useAccountHandle';

const input = 'mt-2 w-full rounded-xl border border-vx-border bg-vx-panel px-4 py-3 text-vx-fg focus:outline-solid focus:outline-2 focus:outline-vx-accent';

/** `onSave(profile, refusalCopy)` saves and returns the failure, or undefined. */
export function CinemaProfileForm({ saving, error, onSave }) {
  const { t } = useI18n();
  const handleForm = useHandleForm('cinema');
  function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = { display_name: form.get('display_name'), bio: form.get('bio') };
    const typed = form.get('username');
    return handleForm.submit(assigned => onSave({ username: assigned ?? typed, ...fields }, code => {
      const key = handleRefusalKey(code);
      return key && t(key);
    }));
  }
  return <><form onSubmit={submit} className="mt-4 max-w-lg space-y-5">
    <p className="text-sm text-vx-fg-body">{t("cinema.socialCinema.yourUsernameDisplayNameAndBio")}</p>
    <HandleField form={handleForm}>
      <label className="block text-sm font-semibold" htmlFor="cinema-username">{t("cinema.socialCinema.username")}<input id="cinema-username" name="username" required minLength={3} maxLength={30} pattern="[a-z][a-z0-9_]{2,29}" autoCapitalize="none" autoCorrect="off" className={input} aria-describedby="username-help" /></label>
      <p id="username-help" className="text-xs text-vx-fg-muted">{t("cinema.socialCinema.330LowercaseLettersNumbersOr")}</p>
    </HandleField>
    <label className="block text-sm font-semibold" htmlFor="cinema-name">{t("cinema.socialCinema.displayName")}<input id="cinema-name" name="display_name" required maxLength={80} className={input} /></label>
    <label className="block text-sm font-semibold" htmlFor="cinema-bio">{t("cinema.socialCinema.bio")}{' '}<span className="font-normal">{t("cinema.socialCinema.optional")}</span><textarea id="cinema-bio" name="bio" maxLength={500} rows={3} className={input} /></label>
    {error && <p role="alert" className="text-sm text-vx-danger">{error}</p>}
    <Button type="submit" disabled={saving || handleForm.busy || handleForm.mode === 'create'}>{saving ? t("social.saving") : t("cinema.socialCinema.createMyProfile")}</Button>
  </form><HandleNotice form={handleForm} /></>;
}
