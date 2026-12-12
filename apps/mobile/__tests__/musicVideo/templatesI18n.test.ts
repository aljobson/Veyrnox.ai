// m3b-1 T4: every web template has its wording on the phone, shared with the site's catalog so it is translated there.
import { MUSIC_VIDEO_TEMPLATES } from '../../../../app/veyrnox/_lib/music/video/templates.mjs';
import webEn from '../../../../lib/i18n/messages/app/en/music-video.mjs';
import en from '../../src/lib/i18n/messages/en';
import webKeys from '../../src/lib/i18n/webKeys.json';

const keysOf = (id: string) => ['name', 'blurb', 'look', 'frame.1', 'frame.2', 'frame.3', 'frame.4'].map(part => `app.music.video.template.${id}.${part}`);
const shared = ['app.music.video.templates.title', 'app.music.video.templates.help', 'app.music.video.output.quality', ...MUSIC_VIDEO_TEMPLATES.flatMap(tpl => keysOf(tpl.id))];

test.each(shared)('%s is the site’s English and is shared with the site', key => {
    const phone = en as unknown as Record<string, string>, site = webEn as unknown as Record<string, string>;
    expect(typeof site[key]).toBe('string');
    expect(phone[key]).toBe(site[key]);
    expect(webKeys).toContain(key);
});
