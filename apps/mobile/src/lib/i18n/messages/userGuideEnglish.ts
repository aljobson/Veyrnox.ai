import helpGuides from './en/helpGuides';

// The public site deliberately keeps the new full creator guide in reviewed
// English until complete human translations are available. Mirror that binding
// behavior on mobile while keeping every locale catalog complete.
const prefix = 'helpGuides.content.veyrnox-user-guide.';
export const USER_GUIDE_ENGLISH = Object.fromEntries(
    Object.entries(helpGuides).filter(([key]) => key.startsWith(prefix)),
) as Record<string, string>;

export const USER_GUIDE_ENGLISH_KEYS = Object.keys(USER_GUIDE_ENGLISH);
