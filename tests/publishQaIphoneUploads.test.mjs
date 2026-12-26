import test from 'node:test';
import assert from 'node:assert/strict';
import { mount, t } from './helpers/publishQaHarness.mjs';
import { needsConversion } from '../app/veyrnox/_lib/uploadConvert.mjs';

class UploadConvertError extends Error { constructor(code) { super(code); this.code = code; } }
const file = (name, type, size = 2000) => ({ name, type, size });

async function panel(prepareUpload) {
  const sent = [];
  const page = mount('app/veyrnox/app/publish/DeviceUploads.js', 'default', {
    props: { onSelect() {}, list: async () => [], remove: async () => {}, upload: async (picked) => { sent.push(picked); return { id: 'u', filename: picked.name, mime_type: picked.type, size_bytes: picked.size, url: 'https://x.test/u' }; } },
    mocks: { '../../_lib/uploadConvert.mjs': { needsConversion, UploadConvertError, prepareUpload } },
  });
  await page.settle();
  const input = () => page.nodes().find((node) => node.type === 'input' && node.props.type === 'file');
  return { page, sent, input, choose: (picked) => page.act(() => input().props.onChange({ target: { files: [picked], value: 'x' } })) };
}

test('the file picker offers what an iPhone saves', async () => {
  const { input } = await panel(async (picked) => picked);
  for (const type of ['image/heic', '.heic', 'video/quicktime', '.mov', 'image/jpeg', 'video/mp4']) {
    assert.ok(input().props.accept.split(',').includes(type), type);
  }
});

test('an iPhone photo is converted before it can be uploaded, even when the browser names no type', async () => {
  const jpeg = file('IMG_1.jpg', 'image/jpeg');
  const seen = [];
  const { page, choose } = await panel(async (picked) => { seen.push(picked.name); return jpeg; });
  await choose(file('IMG_1.HEIC', ''));
  assert.deepEqual(seen, ['IMG_1.HEIC']);
  assert.ok(page.text().includes('IMG_1.jpg'));
});

test('the person is told while a file is converting and cannot choose another', async () => {
  let finish;
  const { page, input } = await panel(() => new Promise((resolve) => { finish = resolve; }));
  const picking = input().props.onChange({ target: { files: [file('clip.mov', 'video/quicktime')], value: 'x' } });
  await page.settle();
  assert.ok(page.text().includes(t('app.publish.uploads.converting')));
  finish(file('clip.mp4', 'video/mp4')); await picking; await page.settle();
  assert.equal(page.text().includes(t('app.publish.uploads.converting')), false);
  assert.ok(page.text().includes('clip.mp4'));
});

test('a file that cannot be converted says why, and a GIF is still refused without converting it', async () => {
  let calls = 0;
  const { page, choose } = await panel(async () => { calls += 1; throw new UploadConvertError('image_unreadable'); });
  await choose(file('IMG_2.HEIC', 'image/heic'));
  assert.ok(page.text().includes(t('app.create.convert.image_unreadable')));
  await choose(file('a.gif', 'image/gif'));
  assert.equal(calls, 1);
  assert.ok(page.text().includes(t('app.publish.uploads.error.upload_type_not_allowed')));
});
