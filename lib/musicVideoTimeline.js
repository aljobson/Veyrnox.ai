export function buildMusicVideoTimeline(join, lengths) {
    if (lengths.length !== join.shots.length || lengths.some(n => !Number.isFinite(n) || n <= 0)) {
        return { error: 'music_video_shot_unmeasurable' };
    }
    const frames = lengths.map(n => Math.floor(n * 30));
    const songFrames = Math.floor(join.song_duration_ms * 30 / 1000), start = Math.floor(join.start_ms * 30 / 1000);
    const target = join.length_seconds * 30;
    const total = Math.min(target, frames.reduce((sum, n) => sum + Math.min(n, 240), 0), songFrames - start);
    if (frames.some(n => n < 1) || total < target - 30 || total < 1) return { error: 'music_video_shots_too_short' };
    const timeline = { schemaVersion: 2, fps: 30, seq: 0, aspect: join.aspect, media: {}, video: [], audio: [], text: [] };
    let remaining = total;
    join.shots.forEach((shot, index) => {
        if (!remaining) return;
        const id = `j-${shot.job_id}`, len = Math.min(frames[index], 240, remaining);
        timeline.media[id] = { id, kind: 'video', frames: frames[index], name: `Shot ${index + 1}`, hasAudio: false, width: 0, height: 0 };
        timeline.video.push({ id: `v${++timeline.seq}`, mediaId: id, in: 0, len, volume: 0, transition: 0 });
        remaining -= len;
    });
    const id = `j-${join.song.job_id}`;
    timeline.media[id] = { id, kind: 'audio', frames: songFrames, name: 'Song', hasAudio: true, width: 0, height: 0 };
    timeline.audio.push({ id: `a${++timeline.seq}`, mediaId: id, start: 0, in: start, len: total, volume: 1 });
    return { document: { schema_version: 2, project_id: join.request_id, brief: '',
        canvas: { aspect_ratio: join.aspect, frame_rate: 30 }, timeline }, seconds: total / 30 };
}
