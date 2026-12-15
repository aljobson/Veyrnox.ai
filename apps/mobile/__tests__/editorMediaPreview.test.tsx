import { PlaybackPreview } from '../src/components/editor/EditorPlayback';
import { webSequenceV3 } from './fixtures/webSequenceV3';
import { act } from 'react';
import { createRoot } from 'test-renderer';
import { EditorMediaPreview } from '../src/components/editor/EditorMediaPreview';
import { createFrameStore } from '../src/components/editor/editorFrameStore';

type Dimensions = { key: string; width: number; height: number };
const mockUpdates: ((previous: Dimensions) => Dimensions)[] = [];
// Hold only the dimension update. React may run it again after the decode effect returns.
jest.mock('react', () => {
    const react = jest.requireActual('react');
    return { ...react, useState(initial: unknown) {
        const state = react.useState(initial);
        return initial && typeof initial === 'object' && 'key' in initial && 'width' in initial && 'height' in initial
            ? [state[0], (update: (previous: Dimensions) => Dimensions) => mockUpdates.push(update)] : state;
    } };
});
const mockDecode = jest.fn();
let mockStatus: (event: { status: string }) => void;
let mockFrame: () => void;
const mockPlayer = { status: 'readyToPlay', currentTime: 0, play: jest.fn(), pause: jest.fn(), generateThumbnailsAsync: mockDecode,
    addListener: jest.fn((name: string, listener: typeof mockStatus) => {
        if (name === 'statusChange') mockStatus = listener;
        return { remove: jest.fn() };
    }) };
const mockQueue: (typeof mockPlayer)[] = [];
const mockFrames = new Map<typeof mockPlayer, () => void>();
jest.mock('expo-video', () => ({ useVideoPlayer: () => jest.requireActual('react').useState(() => mockQueue.shift() ?? mockPlayer)[0],
    VideoView: ({ player, onFirstFrameRender }: { player: typeof mockPlayer; onFirstFrameRender: () => void }) => { mockFrame = onFirstFrameRender; mockFrames.set(player, mockFrame); return null; } }));
let mockLoad: (event: { source: { width: number; height: number } }) => void;
jest.mock('expo-image', () => ({ Image: ({ onLoad }: { onLoad: typeof mockLoad }) => { mockLoad = onLoad; return null; } }));
jest.mock('../src/components/editor/EditorTransformLayer', () => ({
    EditorTransformLayer: ({ children }: { children: React.ReactNode }) => children,
}));

function thumbnail(width = 108, height = 192) {
    const release = jest.fn();
    const read = jest.fn((value: number) => {
        if (release.mock.calls.length) throw new Error('Dimension read after release');
        return value;
    });
    return { get width() { return read(width); }, get height() { return read(height); }, release, read };
}
const empty = { key: '', width: 0, height: 0 };
function preview(id = 'a', kind: 'video' | 'image' = 'video') {
    return <EditorMediaPreview api={{ request: jest.fn() }} localUri={'file:///' + id} media={{ id, kind }}
        clip={{ id, start: 0, len: 30 }} frameStore={createFrameStore()} fps={30} playing={false} />;
}
let root: ReturnType<typeof createRoot>;
beforeEach(() => { mockUpdates.length = 0; mockDecode.mockReset(); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('decoded orientation survives deferred and repeated dimension updates after release', async () => {
    const first = thumbnail(), extra = thumbnail(192, 108);
    mockDecode.mockResolvedValue([first, extra]);
    await act(async () => root.render(preview()));
    expect(mockDecode).toHaveBeenCalledTimes(1);
    for (const item of [first, extra]) expect(item.release).toHaveBeenCalledTimes(1);
    expect(mockUpdates).toHaveLength(1);
    const next = mockUpdates[0](empty);
    expect(next).toEqual({ key: 'a:video:::file:///a', width: 108, height: 192 });
    expect(mockUpdates[0](next)).toBe(next);
    expect(first.read).toHaveBeenCalledTimes(2);
    expect(extra.read).not.toHaveBeenCalled();
});

test.each(['switch', 'unmount'])('late thumbnails are released without dispatch after %s', async action => {
    const late = thumbnail();
    let done!: (items: typeof late[]) => void;
    mockDecode.mockReturnValueOnce(new Promise(resolve => { done = resolve; })).mockResolvedValue([]);
    await act(async () => root.render(preview()));
    await act(async () => root.render(action === 'switch' ? preview('b') : <></>));
    await act(async () => done([late]));
    expect(late.release).toHaveBeenCalledTimes(1);
    expect(late.read).not.toHaveBeenCalled();
    expect(mockUpdates).toHaveLength(0);
});

test.each([[Infinity, 10], [10, Infinity], [0, 10], [10, -1], [NaN, 10]])('ignores invalid size %p by %p', async (w, h) => {
    const invalid = thumbnail(w, h);
    mockDecode.mockResolvedValue([invalid]);
    await act(async () => root.render(preview()));
    expect(invalid.release).toHaveBeenCalledTimes(1);
    expect(mockUpdates).toHaveLength(0);
});

test.each(['empty', 'rejected'])('keeps native fit on %s decode', async mode => {
    if (mode === 'empty') mockDecode.mockResolvedValue([]);
    else mockDecode.mockRejectedValue(new Error('Unavailable'));
    await act(async () => root.render(preview()));
    expect(mockDecode).toHaveBeenCalledTimes(1);
    expect(mockUpdates).toHaveLength(0);
});

test('still images keep their loaded size', async () => {
    await act(async () => root.render(preview('still', 'image')));
    const source = { width: 120, height: 80 };
    mockLoad({ source });
    source.width = 0;
    expect(mockUpdates[0](empty)).toEqual({ key: 'still:image:::file:///still', width: 120, height: 80 });
    expect(mockDecode).not.toHaveBeenCalled();
});

test.each(['loading', 'readyToPlay'])('comparison rejects a batched error before %s', async status => {
    const ready = jest.fn(), fail = jest.fn();
    await act(async () => root.render(<EditorMediaPreview {...preview().props} onPreviewReady={ready} onPreviewError={fail} />));
    await act(async () => mockFrame());
    expect(ready).toHaveBeenLastCalledWith(true);
    const emit = mockStatus;
    await act(async () => {
        emit({ status: 'error' });
        expect(fail).toHaveBeenCalledTimes(1);
        emit({ status });
        emit({ status: 'readyToPlay' });
    });
    expect(ready).toHaveBeenLastCalledWith(false);
    await act(async () => root.render(preview('other')));
    await act(async () => emit({ status: 'error' }));
    expect(fail).toHaveBeenCalledTimes(1);
});

test('comparison seeks a warm cut without a second load, but waits on a new source', async () => {
    const ready = jest.fn(), store = createFrameStore(), timeline = webSequenceV3();
    const clip = {...timeline.video[0], fadeIn:0};
    timeline.media.n = { ...timeline.media.m, id: 'n' };
    timeline.video = [clip, { ...clip, id: 'join', start: 90, in: 192 },
        { ...clip, id: 'next', start: 180, mediaId: 'n' }];
    mockDecode.mockResolvedValue([]);
    await act(async () => root.render(<PlaybackPreview api={{ request: jest.fn() }} timeline={timeline}
        localMediaUris={{ m: 'file:///m', n: 'file:///n' }} frameStore={store} playing onPreviewReady={ready} />));
    await act(async () => mockFrame());
    expect(ready).toHaveBeenLastCalledWith(true);
    ready.mockClear();
    mockPlayer.currentTime = 190 / timeline.fps;
    await act(async () => store.set(90));
    expect(mockPlayer.currentTime).toBeCloseTo(192 / timeline.fps);
    expect(mockDecode).toHaveBeenCalledTimes(1);
    expect(ready).toHaveBeenLastCalledWith(false);
    await act(async () => store.set(180));
    expect(mockDecode).toHaveBeenCalledTimes(2);
    expect(ready).toHaveBeenLastCalledWith(false);
    await act(async () => mockFrame());
    expect(ready).toHaveBeenLastCalledWith(true);
});

test.each(['land', 'error', 'unmount', 'timeout'])('one comparison seek waits for forward progress: %s', async mode => {
    jest.useFakeTimers();
    let time = 0;
    const writes: number[] = [];
    Object.defineProperty(mockPlayer, 'currentTime', { configurable:true, get: () => time, set: value => writes.push(value) });
    try {
        const store = createFrameStore(), ready = jest.fn(), fail = jest.fn(), timeline = webSequenceV3();
        const clip = {...timeline.video[0], fadeIn:0};
        timeline.video = [clip, { ...clip, id: 'join', start: 90, in: 94 }];
        await act(async () => root.render(<PlaybackPreview api={{ request: jest.fn() }} timeline={timeline}
            localMediaUris={{ m: 'file:///m' }} frameStore={store} playing onPreviewReady={ready} onPreviewError={fail} />));
        await act(async () => mockFrame());
        time = 90 / timeline.fps;
        writes.length = 0;
        await act(async () => store.set(90));
        expect(ready).toHaveBeenLastCalledWith(false);
        await act(async () => jest.advanceTimersByTimeAsync(600));
        time = 94 / timeline.fps;
        await act(async () => { mockStatus({status:'readyToPlay'}); await jest.advanceTimersByTimeAsync(600); });
        expect(ready).toHaveBeenLastCalledWith(false);
        expect(writes).toEqual([time]);
        if (mode === 'error') await act(async () => { mockStatus({status:'error'}); mockStatus({status:'readyToPlay'}); });
        if (mode === 'unmount') await act(async () => root.render(<></>));
        if (mode === 'timeout') await act(async () => jest.advanceTimersByTimeAsync(5000));
        time += .025;
        await act(async () => jest.advanceTimersByTimeAsync(100));
        expect(ready).toHaveBeenLastCalledWith(mode === 'land');
        expect(fail).toHaveBeenCalledTimes(mode === 'error' || mode === 'timeout' ? 1 : 0);
        expect(writes).toHaveLength(1);
    } finally {
        Object.defineProperty(mockPlayer,'currentTime',{configurable:true,writable:true,value:0});
        jest.useRealTimers();
    }
});

test.each(['timeout','read','status','pause throws','crossing','late','tiny'])('comparison owns the active seek and stops on %s', async mode=>{
    jest.useFakeTimers();
    let time=0, broken=false, running=false;
    const writes:number[]=[];
    Object.defineProperty(mockPlayer,'currentTime',{configurable:true,get:()=>{if(broken) throw Error();return time;},set:v=>writes.push(v)});
    mockPlayer.play.mockImplementation(()=>{running=true;});
    mockPlayer.pause.mockImplementation(()=>{running=false;});
    try {
        const ready=jest.fn(), fail=jest.fn(), store=createFrameStore(), timeline=webSequenceV3();
        const clip={...timeline.video[0],fadeIn:0}, start=60, target=61/timeline.fps;
        timeline.video=[{...clip,len:start},{...clip,id:'new',start,in:61,len:mode==='tiny'?2:90}];
        await act(async()=>root.render(<PlaybackPreview api={{request:jest.fn()}} timeline={timeline} localMediaUris={{m:'file:///m'}}
            frameStore={store} playing onPreviewReady={ready} onPreviewError={fail}/>));
        await act(async()=>mockFrame());
        time=60/timeline.fps; writes.length=0; ready.mockClear(); mockPlayer.pause.mockClear();
        await act(async()=>store.set(start));
        if(mode==='pause throws') mockPlayer.pause.mockImplementationOnce(()=>{throw Error();});
        if(mode==='status'||mode==='pause throws') await act(async()=>{mockStatus({status:'error'});mockStatus({status:'readyToPlay'});});
        if(mode==='read') broken=true;
        for(const t of mode==='crossing'?[target-.016,target+.001,target+.017,target+.033]:[target,target,target]){
            time=t;
            await act(async()=>jest.advanceTimersByTimeAsync(16));
        }
        expect(ready).not.toHaveBeenCalledWith(true);
        if(mode==='late'){
            await act(async()=>jest.advanceTimersByTimeAsync(200));
            time=target+.2;
            await act(async()=>jest.advanceTimersByTimeAsync(16));
            expect(ready).toHaveBeenLastCalledWith(true);
            expect(writes).toHaveLength(1);
            return;
        }
        await act(async()=>jest.advanceTimersByTimeAsync(3100));
        expect(fail).toHaveBeenCalledTimes(1);
        expect(mockPlayer.pause).toHaveBeenCalled();
        if(mode!=='pause throws') expect(running).toBe(false);
        const attempts=mockPlayer.play.mock.calls.length;
        await act(async()=>{mockStatus({status:'readyToPlay'});mockFrame();});
        expect(mockPlayer.play).toHaveBeenCalledTimes(attempts);
    } finally {
        mockPlayer.play.mockReset(); mockPlayer.pause.mockReset();
        Object.defineProperty(mockPlayer,'currentTime',{configurable:true,writable:true,value:0});
        jest.useRealTimers();
    }
});

test('a comparison with zero clip gain cannot report playing readiness',async()=>{
    const view=preview(), ready=jest.fn(), fail=jest.fn();
    await act(async()=>root.render(<EditorMediaPreview {...view.props} playing clip={{...view.props.clip,volume:0}} onPreviewReady={ready} onPreviewError={fail}/>));
    await act(async()=>mockFrame());
    expect(ready).not.toHaveBeenCalledWith(true);
    expect(fail).toHaveBeenCalledTimes(1);
});

test.each([0,70,90,200])('a prepared cut waits for its own player and tolerates %i ms delayed observation', async delay=>{
    jest.useFakeTimers();
    const next={...mockPlayer, currentTime:0, play:jest.fn(), pause:jest.fn()};
    let moving=false;
    Object.defineProperty(next,'playbackRate',{set:(value:number)=>{moving=value>0;}});
    next.pause.mockImplementation(()=>{moving=false;});
    mockQueue.push(mockPlayer,next);
    try {
        const store=createFrameStore(), timeline=webSequenceV3(), ready=jest.fn(), fail=jest.fn();
        const clip={...timeline.video[0],fadeIn:0};
        timeline.video=[{...clip,len:60},{...clip,id:'next',start:60,in:61,len:90}];
        const render=(playing:boolean)=>root.render(<PlaybackPreview api={{request:jest.fn()}} timeline={timeline} prepareCuts
            localMediaUris={{m:'file:///m'}} frameStore={store} playing={playing} onPreviewReady={ready} onPreviewError={fail}/>);
        await act(async()=>render(true));
        await act(async()=>{mockFrames.get(mockPlayer)!();mockFrames.get(next)!();});
        expect(next.currentTime).toBeCloseTo(61/timeline.fps);
        expect(next).toMatchObject({muted:true,volume:0});
        expect(moving).toBe(false);
        expect(next.play).not.toHaveBeenCalled();
        await act(async()=>store.set(60));
        await act(async()=>render(false));
        mockPlayer.currentTime=2.064;
        await act(async()=>jest.advanceTimersByTimeAsync(150));
        expect(next.play).not.toHaveBeenCalled();
        expect(ready).toHaveBeenLastCalledWith(false);
        await act(async()=>render(true));
        if (!delay) {
            store.comparison.retire();
            await act(async()=>{mockStatus({status:'readyToPlay'});await jest.advanceTimersByTimeAsync(80);});
            expect(next.play).not.toHaveBeenCalled();
            expect(next).toMatchObject({muted:true,volume:0});
            expect(store.get()).toBe(60);
            return;
        }
        await act(async()=>jest.advanceTimersByTimeAsync(40));
        expect(next.play).toHaveBeenCalledTimes(1);
        expect(moving).toBe(true);
        expect(next).toMatchObject({muted:false});
        await act(async()=>jest.advanceTimersByTimeAsync(delay));
        next.currentTime+=delay/1000;
        await act(async()=>jest.advanceTimersByTimeAsync(16));
        expect(ready).toHaveBeenLastCalledWith(true,'next');
        expect(store.get()).toBe(60+Math.floor(delay*timeline.fps/1000));
        expect(fail).not.toHaveBeenCalled();
    } finally { mockQueue.length=0; jest.useRealTimers(); }
});

test('failed Pause at a join retires playback and cannot resume muted',async()=>{
    jest.useFakeTimers();
    const next={...mockPlayer,currentTime:0,play:jest.fn(),pause:jest.fn()};
    mockQueue.push(mockPlayer,next);
    try {
        const store=createFrameStore(), timeline=webSequenceV3(), ready=jest.fn(), fail=jest.fn();
        const clip={...timeline.video[0],fadeIn:0};
        timeline.video=[{...clip,len:60},{...clip,id:'next',start:60,in:61,len:90}];
        const render=(playing:boolean)=>root.render(<PlaybackPreview api={{request:jest.fn()}} timeline={timeline} prepareCuts
            localMediaUris={{m:'file:///m'}} frameStore={store} playing={playing} onPreviewReady={ready} onPreviewError={fail}/>);
        await act(async()=>render(true));
        await act(async()=>{mockFrames.get(mockPlayer)!();mockFrames.get(next)!();});
        await act(async()=>store.set(60));
        await act(async()=>jest.advanceTimersByTimeAsync(40));
        expect(next.play).toHaveBeenCalledTimes(1);
        next.pause.mockImplementation(()=>{throw Error('pause');});
        await act(async()=>render(false));
        expect(fail).toHaveBeenCalledTimes(1);
        expect(next).toMatchObject({muted:true});
        next.currentTime+=.2;
        await act(async()=>render(true));
        await act(async()=>jest.advanceTimersByTimeAsync(50));
        expect(store.get()).toBe(60);
        expect(next.play).toHaveBeenCalledTimes(1);
    } finally {mockQueue.length=0; jest.useRealTimers();}
});

test.each(['stopped','drift','jump','running','closed'])('comparison holds a verified pause or retires: %s',async mode=>{
    jest.useFakeTimers();
    const player={...mockPlayer,playing:false,currentTime:0,play:jest.fn(),pause:jest.fn()};
    player.play.mockImplementation(()=>{player.playing=true;});
    player.pause.mockImplementation(()=>{if(mode!=='running') player.playing=false; if(mode==='jump' && player.currentTime===.25) player.currentTime+=.2;});
    mockQueue.push(player);
    const store=createFrameStore(), ready=jest.fn(), fail=jest.fn();
    try {
        const view=preview();
        const render=(playing:boolean)=>root.render(<EditorMediaPreview {...view.props} playing={playing}
            frameStore={store} onPreviewReady={ready} onPreviewError={fail}/>);
        await act(async()=>render(true));
        await act(async()=>mockFrame());
        expect(player.play).toHaveBeenCalledTimes(1);
        player.currentTime=.25;
        if(mode==='closed') store.comparison.retire();
        else await act(async()=>render(false));
        expect(player).toMatchObject({muted:true,volume:0});
        if(mode==='drift') player.currentTime=1.24;
        await act(async()=>{mockStatus({status:'readyToPlay'});await jest.advanceTimersByTimeAsync(80);});
        if(mode==='stopped'){
            expect(store.comparison.anchor?.frame).toBe(7);
            expect(store.comparison.anchor?.fractionMs).toBeCloseTo(1000/60);
            expect(ready).toHaveBeenLastCalledWith(true);
            await act(async()=>render(true));
            expect(player.play).toHaveBeenCalledTimes(2);
        } else {
            expect(player.play).toHaveBeenCalledTimes(1);
            if(mode!=='closed') expect(fail).toHaveBeenCalledTimes(1);
        }
    } finally {mockQueue.length=0; jest.useRealTimers();}
});

test('Both holds a three-frame shot silently without failing or changing the edit',async()=>{
    expect(require('react-native').Platform.OS).toBe('ios');
    mockDecode.mockResolvedValue([{...thumbnail(),actualTime:0}]);
    const store=createFrameStore(0,true), view=preview(), ready=jest.fn(), fail=jest.fn();
    const player={...mockPlayer,currentTime:0,play:jest.fn(),pause:jest.fn()};
    mockQueue.push(player);
    await act(async()=>root.render(<EditorMediaPreview {...view.props} playing frameStore={store}
        clip={{...view.props.clip,len:3}} onPreviewReady={ready} onPreviewError={fail}/>));
    expect(ready).not.toHaveBeenCalledWith(true);
    await act(async()=>mockLoad({source:{width:108,height:192}}));
    expect(ready).toHaveBeenLastCalledWith(true);
    expect(player.play).not.toHaveBeenCalled();
    expect(player).toMatchObject({muted:true,volume:0});
    expect(fail).not.toHaveBeenCalled();
});

test.each([[4,2.12],[5,2.15],[6,2.19],[4,2.21],[5,2.21],[6,2.21]])('Both rejects a premature %i-frame join sample at %f',async (len,sample)=>{
    jest.useFakeTimers();
    const store=createFrameStore(60,true), view=preview(), ready=jest.fn(), fail=jest.fn();
    const player={...mockPlayer,currentTime:0,play:jest.fn(),pause:jest.fn()};
    mockQueue.push(player);
    try {
        await act(async()=>root.render(<EditorMediaPreview {...view.props} playing standby={false} frameStore={store}
            clip={{...view.props.clip,start:60,in:60,len}} onPreviewReady={ready} onPreviewError={fail}/>));
        await act(async()=>{mockFrame();await jest.advanceTimersByTimeAsync(16);});
        expect(player.play).toHaveBeenCalledTimes(1);
        player.currentTime=sample;
        await act(async()=>jest.advanceTimersByTimeAsync(16));
        expect(player).toMatchObject({muted:true,volume:0});
        expect(ready).toHaveBeenLastCalledWith(false);
        expect(fail).toHaveBeenCalledTimes(1);
        expect(store.get()).toBe(60);
    } finally {mockQueue.length=0; jest.useRealTimers();}
});

test.each([0, .5, 1, NaN])('first output rechecks the paused target at %s', async sample=>{
    const view=preview(), ready=jest.fn(), fail=jest.fn();
    const player={...mockPlayer,currentTime:0,play:jest.fn(),pause:jest.fn()};
    const rate=jest.fn();
    Object.defineProperty(player,'playbackRate',{set:rate});
    mockQueue.push(player);
    const render=(playing:boolean)=>root.render(<EditorMediaPreview {...view.props} playing={playing}
        onPreviewReady={ready} onPreviewError={fail}/>);
    await act(async()=>render(false));
    await act(async()=>mockFrame());
    player.currentTime=sample;
    await act(async()=>render(true));
    expect(rate).toHaveBeenCalledTimes(sample===0?1:0);
    expect(player.play).toHaveBeenCalledTimes(sample===0?1:0);
    if(sample!==0) expect(player).toMatchObject({muted:true,volume:0});
});

test('a previous thumbnail cannot qualify a two-frame shot',async()=>{
    const view=preview(), ready=jest.fn(), fail=jest.fn(), old=thumbnail();
    mockDecode.mockResolvedValue([{...old,actualTime:0}]);
    await act(async()=>root.render(<EditorMediaPreview {...view.props} playing frameStore={createFrameStore(0,true)}
        clip={{...view.props.clip,in:60,len:2}} onPreviewReady={ready} onPreviewError={fail}/>));
    expect(ready).not.toHaveBeenCalledWith(true);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(old.release).toHaveBeenCalledTimes(1);
});

test.each([1,.5,2])('still excludes the adjacent source timestamp at rate %s', async rate=>{
    const view=preview(), ready=jest.fn(), fail=jest.fn();
    const frame={...thumbnail(),actualTime:(31+rate)/30};
    mockDecode.mockResolvedValue([frame]);
    await act(async()=>root.render(<EditorMediaPreview {...view.props} playing frameStore={createFrameStore(0,true)}
        clip={{...view.props.clip,in:31,len:2,rate}} onPreviewReady={ready} onPreviewError={fail}/>));
    expect(frame.release).toHaveBeenCalledTimes(1);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(ready).not.toHaveBeenCalledWith(true);
});
test.each([4,5,6])('Both finishes a verified delayed sample of a %i-frame join on the first sample after a stall',async len=>{
    jest.useFakeTimers();
    const store=createFrameStore(60,true), view=preview(), ready=jest.fn(), fail=jest.fn();
    const player={...mockPlayer,currentTime:0,play:jest.fn(),pause:jest.fn()};
    mockQueue.push(player);
    try {
        await act(async()=>root.render(<EditorMediaPreview {...view.props} playing standby={false} frameStore={store}
            clip={{...view.props.clip,start:60,in:60,len}} onPreviewReady={ready} onPreviewError={fail}/>));
        await act(async()=>{mockFrame();await jest.advanceTimersByTimeAsync(16);});
        expect(player.play).toHaveBeenCalledTimes(1);
        const finish=jest.fn(()=>{
            expect(player).toMatchObject({muted:true,volume:0});
            return true;
        });
        store.comparison.finishedJoin=finish;
        const clock=jest.spyOn(performance,'now').mockReturnValue(performance.now()+200);
        player.currentTime=2.2;
        await act(async()=>jest.advanceTimersByTimeAsync(16));
        expect(player).toMatchObject({muted:true,volume:0});
        expect(ready).toHaveBeenLastCalledWith(false);
        expect(finish).toHaveBeenCalledWith(view.props.clip.id);
        expect(fail).not.toHaveBeenCalled();
        clock.mockRestore();
        expect(store.get()).toBe(60);
    } finally {mockQueue.length=0; jest.useRealTimers();}
});
