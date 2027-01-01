import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = name => readFileSync(new URL(`../../packages/db/schema/supabase/${name}`, import.meta.url), 'utf8');
const MIB = 1024 * 1024;
const hash = 'b'.repeat(64);
const literal = value => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;

/** The size rule as production had it before 0794: 0636 gave 50 MiB to music video joins only. */
function sizeRuleBefore0794() {
    const join = sql('0636_music_video_join.sql');
    const start = join.indexOf('ALTER TABLE public.editor_library_renders ADD COLUMN IF NOT EXISTS music_video_join');
    return join.slice(start, join.indexOf('CREATE OR REPLACE FUNCTION', start));
}

/** Run last: it replaces the render functions with their 4K versions. */
export async function fourKDatabaseTests(t, { query, json, authId, document }) {
    const admit = async (key, resolution) => (await json(`SELECT public.admit_server_render('${authId}','${key}',
        ${literal({ timeline: document, canvas: { aspect_ratio: '16:9', frame_rate: 30 } })},'${resolution}',5,'Size test');`)).job_id;
    const grant = (id, size) => json(`SELECT public.server_render_upload_grant('${id}',${size});`);
    const finalize = (id, size, [width, height] = [3840, 2160]) =>
        `SELECT public.finalize_server_render('${id}',${size},'${hash}',${width},${height},5,30);`;

    await t.test('a 4K export over 25 MiB is saved, and one that was stuck finishes on the next try', async () => {
        await query(sql('0617_editor_render_4k60.sql'));
        await query(sizeRuleBefore0794());
        const id = await admit('four-k-stuck', '2160p'), size = 30 * MIB;
        assert.equal((await grant(id, size)).ok, true);
        await assert.rejects(query(finalize(id, size)), /editor_library_renders_size_bytes_check/);
        assert.equal(await query(`SELECT state FROM public.jobs WHERE id='${id}';`), 'SUBMITTED');

        const migration = sql('0794_editor_render_4k_size.sql');
        await query(migration); await query(migration);

        assert.equal((await json(finalize(id, size))).state, 'STORED');
        assert.equal((await json(finalize(id, size))).idempotent, true);
        assert.equal(await query(`SELECT size_bytes FROM public.editor_library_renders WHERE source_job_id='${id}';`), String(size));
        assert.equal(await query(`SELECT count(*) FROM public.ledger_entries WHERE job_id='${id}';`), '1', 'one charge and no refund');
    });
    await t.test('the larger limit is for 4K server exports only', async () => {
        const over4k = await admit('four-k-too-large', '2160p');
        assert.equal((await grant(over4k, 50 * MIB + 1)).ok, false);
        const hd = await admit('hd-too-large', '1080p');
        assert.equal((await grant(hd, 25 * MIB + 1)).ok, false);
        await query(`UPDATE public.jobs SET inputs=inputs||jsonb_build_object('upload_size',${25 * MIB + 1}) WHERE id='${hd}';`);
        assert.equal((await json(finalize(hd, 25 * MIB + 1, [1920, 1080]))).state, 'REFUNDED');
        await query(`SELECT public.fail_server_render('${over4k}','user_cancelled');`);
        const browserSave = size => query(`INSERT INTO public.editor_library_renders(id,owner_id,label,r2_key,sha256,size_bytes,request_key,state,width,height,seconds,frame_rate,inspected_at)
            VALUES(gen_random_uuid(),'${authId}','Browser','editor-renders/${authId}/'||gen_random_uuid()||'.mp4','${hash}',${size},'browser-size-${size}','stored',1920,1080,5,30,now());`);
        await assert.rejects(browserSave(25 * MIB + 1), /editor_library_renders_size_bytes_check/);
        await browserSave(25 * MIB);
    });
}
