// Library and Home are too large to mount here, so the lines that must not go are pinned.
const read = (file: string): string => require('fs').readFileSync(require('path').join(__dirname, '../../src', file), 'utf8');
test('Library groups, polls, measures, opens and protects music videos as one card', () => {
    const source = read('app/(app)/(tabs)/library.tsx');
    for (const line of ['filterJobs(collapseMusicVideos(shapedJobs', 'shapeMeasurementIds(collapseMusicVideos(jobs', 'inFlightIds(collapseMusicVideos(jobsRef.current', 'const onDelete = !video &&', 'canSchedule={!video &&', 'canReuse={!video &&', 'router.push(jobHref(item))', 'musicVideo={!!video}', "...(video?.part === 'shot' ? {} : media[item.job_id])", "?.music_video?.part !== 'shot') unresolved.current.set(id, 0)"]) expect(source).toContain(line);
    expect(source).not.toContain("router.push({ pathname: '/job/[id]'");
    expect(source).toMatch(/const changed = starred\.length \? starred : \[jobId\]/);
});
test('Home groups, celebrates no shot, opens the video and shows no price of its join', () => {
    const source = read('app/(app)/(tabs)/index.tsx');
    for (const line of ['celebrateFinished(withoutShots(page.jobs)', 'setJobs(collapseMusicVideos(page.jobs))', 'router.push(jobHref(j))', 'router.push(jobHref(resume.job))', 'j.music_video ? j.music_video.song_title', "const cost = (j: Job) => j.music_video ? t('app.music.video.title')"]) expect(source).toContain(line);
});
test('the entries to make one are there only while the feature is on', () => {
    expect(read('app/(app)/music/index.tsx')).toMatch(/const videosOn = useVideosState\(\) === 'on'/);
    expect(read('app/(app)/music/[id].tsx')).toContain('useVideosState();');
    expect(read('components/music/MusicSongActions.tsx')).toMatch(/if \(videosOn\) actions\.push/);
});
